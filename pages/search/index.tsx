import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Grant } from '../../types';
import { SearchIcon } from '../../components/icons';
import GrantCard from '../../components/GrantCard';
import { useOrgContext } from '../../context/OrgContext';
import { supabase } from '../../lib/supabase';

const PAGE_SIZE = 20;

const Search: React.FC = () => {
  const { savedGrantIds, handleToggleSaveGrant: onToggleSave, activeOrgId } = useOrgContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const searchTerm = searchParams.get('q') ?? '';
  const category = searchParams.get('category') ?? 'all';
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));

  // Real grant data from Supabase
  const [grants, setGrants] = useState<Grant[]>([]);
  const [loadingGrants, setLoadingGrants] = useState(true);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);

  // grant_id → match_score for the active org; populated from pipeline_entries cache
  const [scoresMap, setScoresMap] = useState<Map<string, number>>(new Map());

  const updateParams = (updates: Record<string, string | number>) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries(updates).forEach(([k, v]) => {
        const str = String(v);
        if (str && str !== 'all' && str !== '1') next.set(k, str);
        else next.delete(k);
      });
      return next;
    }, { replace: true });
  };

  // ─── Load available categories (once on mount) ─────────────────────────────
  useEffect(() => {
    supabase
      .from('grants')
      .select('category')
      .not('category', 'is', null)
      .eq('grant_status', 'active')
      .neq('funding_type', 'procurement_contract')
      .limit(5000)
      .then(({ data }) => {
        if (!data) return;
        const countMap = new Map<string, number>();
        data.forEach(row => {
          if (row.category) countMap.set(row.category, (countMap.get(row.category) ?? 0) + 1);
        });
        // Only show categories with at least 10 grants
        const cats = Array.from(countMap.entries())
          .filter(([, count]) => count >= 10)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([cat]) => cat);
        setAvailableCategories(cats);
      });
  }, []);

  // ─── Fetch grants from Supabase ────────────────────────────────────────────
  const fetchGrants = useCallback(async () => {
    setLoadingGrants(true);
    setGrantError(null);

    const today = new Date().toISOString().slice(0, 10);
    const from = (page - 1) * PAGE_SIZE;

    try {
      let query = supabase
        .from('grants')
        .select(
          'id, slug, title, funder, description, deadline, amount_min, amount_max, category, funding_type, eligibility',
          { count: 'exact' }
        )
        .eq('grant_status', 'active')
        .neq('funding_type', 'procurement_contract')
        .or(`deadline.gte.${today},deadline.is.null`)
        .range(from, from + PAGE_SIZE - 1)
        .order('posted_date', { ascending: false, nullsFirst: false });

      if (searchTerm.trim()) {
        // Try full-text search via tsvector (GIN index). If search_vector is unpopulated
        // on existing rows this will return empty results — the ilike fallback below handles that.
        const { data: ftData, count: ftCount, error: ftError } = await (query as any)
          .textSearch('search_vector', searchTerm, { type: 'websearch', config: 'english' });

        if (!ftError && (ftData?.length ?? 0) > 0) {
          setGrants(ftData ?? []);
          setTotalCount(ftCount ?? 0);
          setLoadingGrants(false);
          return;
        }

        // Fallback: ilike on title + description
        query = supabase
          .from('grants')
          .select(
            'id, slug, title, funder, description, deadline, amount_min, amount_max, category, funding_type, eligibility',
            { count: 'exact' }
          )
          .eq('grant_status', 'active')
          .neq('funding_type', 'procurement_contract')
          .or(`deadline.gte.${today},deadline.is.null`)
          .or(`title.ilike.%${searchTerm}%,description.ilike.%${searchTerm}%`)
          .range(from, from + PAGE_SIZE - 1)
          .order('posted_date', { ascending: false, nullsFirst: false });
      }

      if (category !== 'all') {
        query = (query as any).eq('category', category);
      }

      const { data, error, count } = await query;

      if (error) throw error;
      setGrants(data ?? []);
      setTotalCount(count ?? 0);
    } catch (err: any) {
      console.error('[Search] Failed to fetch grants:', err.message);
      setGrantError('Failed to load grants. Please try again.');
    } finally {
      setLoadingGrants(false);
    }
  }, [searchTerm, category, page]);

  useEffect(() => {
    fetchGrants();
  }, [fetchGrants]);

  // Reset to page 1 when search term or category changes
  useEffect(() => {
    if (page !== 1) updateParams({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, category]);

  // ─── Load cached scores + subscribe to Realtime updates ───────────────────
  useEffect(() => {
    if (!activeOrgId) {
      setScoresMap(new Map());
      return;
    }

    supabase
      .from('pipeline_entries')
      .select('grant_id, match_score, match_reasoning')
      .eq('organization_id', activeOrgId)
      .not('match_score', 'is', null)
      .then(({ data }) => {
        if (data) {
          const map = new Map(
            data
              .filter(r => r.match_reasoning !== 'AI analysis unavailable.')
              .map(r => [r.grant_id, r.match_score as number])
          );
          setScoresMap(map);
        }
      });

    const handleScore = (payload: any) => {
      const row = payload.new;
      if (!row?.grant_id || row.match_score === null || row.match_reasoning === 'AI analysis unavailable.') return;
      setScoresMap(prev => new Map(prev).set(row.grant_id, row.match_score));
    };

    const channel = supabase
      .channel(`pipeline-search-${activeOrgId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pipeline_entries', filter: `organization_id=eq.${activeOrgId}` }, handleScore)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pipeline_entries', filter: `organization_id=eq.${activeOrgId}` }, handleScore)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [activeOrgId]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Search for Grants</h1>
        <p className="text-slate-600 mt-1">Explore thousands of funding opportunities.</p>
      </header>

      {/* Search + filter controls */}
      <div className="bg-white p-4 rounded-lg shadow-sm border border-slate-200 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 relative">
            <input
              type="text"
              placeholder="Search by keyword, title..."
              value={searchTerm}
              onChange={(e) => updateParams({ q: e.target.value })}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md focus:ring-2 focus:ring-secondary focus:border-secondary transition placeholder-slate-500"
              aria-label="Search grants"
            />
            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          </div>
          <div>
            <select
              value={category}
              onChange={(e) => updateParams({ category: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md focus:ring-2 focus:ring-secondary focus:border-secondary transition appearance-none"
              aria-label="Filter by category"
              style={{ backgroundImage: `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e")`, backgroundPosition: 'right 0.5rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.5em 1.5em', paddingRight: '2.5rem' }}
            >
              <option value="all">All Categories</option>
              {availableCategories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Results count */}
      {!loadingGrants && !grantError && (
        <p className="text-sm text-slate-500 mb-4">
          {totalCount.toLocaleString()} grant{totalCount !== 1 ? 's' : ''} found
          {searchTerm && <> for "<span className="font-medium text-slate-700">{searchTerm}</span>"</>}
        </p>
      )}

      {/* Loading state */}
      {loadingGrants && (
        <div className="flex items-center text-slate-500 text-sm py-10">
          <svg className="animate-spin mr-2 h-4 w-4 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          Loading grants...
        </div>
      )}

      {/* Error state */}
      {grantError && (
        <div className="text-center py-10 bg-red-50 rounded-lg border border-red-200">
          <p className="text-red-600 font-medium">{grantError}</p>
          <button onClick={fetchGrants} className="mt-2 text-sm text-red-500 underline">Try again</button>
        </div>
      )}

      {/* Grant cards */}
      {!loadingGrants && !grantError && (
        <>
          <div className="space-y-4">
            {grants.map(grant => {
              const score = scoresMap.get(grant.id);
              return (
                <GrantCard
                  key={grant.id}
                  grant={grant}
                  isSaved={savedGrantIds.includes(grant.id)}
                  onToggleSave={() => onToggleSave(grant.id)}
                  showCategory
                  matchScore={score}
                  matchPending={score === undefined && !!activeOrgId}
                />
              );
            })}
            {grants.length === 0 && (
              <div className="text-center py-10 bg-white rounded-lg border border-slate-200">
                <h3 className="text-lg font-semibold text-slate-700">No Grants Found</h3>
                <p className="text-slate-500 mt-1">Try adjusting your search terms or category filter.</p>
              </div>
            )}
          </div>

          {/* Pagination controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-8 pt-4 border-t border-slate-200">
              <button
                disabled={page <= 1}
                onClick={() => updateParams({ page: page - 1 })}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                ← Previous
              </button>
              <span className="text-sm text-slate-500">
                Page <span className="font-semibold text-slate-700">{page}</span> of{' '}
                <span className="font-semibold text-slate-700">{totalPages.toLocaleString()}</span>
                <span className="hidden sm:inline ml-1">({totalCount.toLocaleString()} grants)</span>
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => updateParams({ page: page + 1 })}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Next →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Search;
