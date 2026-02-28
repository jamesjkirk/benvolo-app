import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { mockGrants } from '../../data/mockGrants';
import { SearchIcon } from '../../components/icons';
import GrantCard from '../../components/GrantCard';
import { useOrgContext } from '../../context/OrgContext';
import { supabase } from '../../lib/supabase';

const Search: React.FC = () => {
  const { savedGrantIds, handleToggleSaveGrant: onToggleSave, activeOrgId } = useOrgContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchTerm = searchParams.get('q') ?? '';
  const category = searchParams.get('category') ?? 'all';

  // grant_id → match_score for the active org; populated from pipeline_entries cache
  const [scoresMap, setScoresMap] = useState<Map<string, number>>(new Map());

  const updateParams = (updates: Record<string, string>) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries(updates).forEach(([k, v]) => {
        if (v && v !== 'all') next.set(k, v);
        else next.delete(k);
      });
      return next;
    }, { replace: true });
  };

  // ─── Load cached scores + subscribe to Realtime updates ───────────────────
  // Mirrors the pattern in Dashboard so scores stay in sync with the background
  // matching job. When a new score arrives via Realtime the badge flips from
  // "Match Pending" → the actual percentage without a page refresh.
  useEffect(() => {
    if (!activeOrgId) {
      setScoresMap(new Map());
      return;
    }

    // Initial load: fetch all valid cached scores for this org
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

    // Live updates: apply each new score as it arrives from the background job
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

  const categories = ['all', ...Array.from(new Set(mockGrants.map(g => g.category)))];

  const filteredGrants = mockGrants.filter(grant => {
    // Exclude procurement contracts — government purchasing vehicles that
    // nonprofits/researchers cannot apply to. This filter is a no-op for
    // mockGrants (no funding_type field) but will work once we switch to
    // real Supabase data where funding_type is populated.
    if ((grant as any).funding_type === 'procurement_contract') return false;
    const matchesSearch = grant.title.toLowerCase().includes(searchTerm.toLowerCase()) || (grant.description ?? '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = category === 'all' || grant.category === category;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Search for Grants</h1>
        <p className="text-slate-600 mt-1">Explore thousands of funding opportunities.</p>
      </header>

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
              {categories.map(cat => <option key={cat} value={cat}>{cat === 'all' ? 'All Categories' : cat}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {filteredGrants.map(grant => {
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
        {filteredGrants.length === 0 && (
          <div className="text-center py-10 bg-white rounded-lg border border-slate-200">
            <h3 className="text-lg font-semibold text-slate-700">No Grants Found</h3>
            <p className="text-slate-500 mt-1">Try adjusting your search terms or category filter.</p>
          </div>
        )}
      </div>

    </div>
  );
};

export default Search;
