import React, { useEffect, useState } from 'react';
import type { Grant } from '../../types';
import { BookmarkIcon } from '../../components/icons';
import GrantCard from '../../components/GrantCard';
import { useOrgContext } from '../../context/OrgContext';
import { supabase } from '../../lib/supabase';

const SavedGrants: React.FC = () => {
  const { savedGrantIds, handleToggleSaveGrant: onToggleSave, activeOrgId } = useOrgContext();
  const [savedGrants, setSavedGrants] = useState<Grant[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  // grant_id → match_score for the active org; populated from pipeline_entries cache
  const [scoresMap, setScoresMap] = useState<Map<string, number>>(new Map());

  // Fetch real grant rows from Supabase by saved IDs
  useEffect(() => {
    if (savedGrantIds.length === 0) {
      setSavedGrants([]);
      return;
    }
    setLoadingSaved(true);
    supabase
      .from('grants')
      .select('id, slug, title, funder, description, deadline, amount_min, amount_max, category, funding_type, eligibility')
      .in('id', savedGrantIds)
      .then(({ data }) => {
        setSavedGrants(data ?? []);
        setLoadingSaved(false);
      });
  }, [savedGrantIds]);

  // ─── Load cached scores + subscribe to Realtime updates ───────────────────
  // Same pattern as Search.tsx and Dashboard so scores stay consistent across
  // all views without requiring a round-trip to the dashboard.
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
      .channel(`pipeline-saved-${activeOrgId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pipeline_entries', filter: `organization_id=eq.${activeOrgId}` }, handleScore)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pipeline_entries', filter: `organization_id=eq.${activeOrgId}` }, handleScore)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [activeOrgId]);

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Saved Grants</h1>
        <p className="text-slate-600 mt-1">Review and manage your shortlisted opportunities.</p>
      </header>

      {loadingSaved ? (
        <div className="flex items-center text-slate-500 text-sm py-10">
          <svg className="animate-spin mr-2 h-4 w-4 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          Loading saved grants...
        </div>
      ) : savedGrants.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-lg border border-slate-200">
          <BookmarkIcon className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-lg font-semibold text-slate-700">No Saved Grants Yet</h3>
          <p className="text-slate-500 mt-1 max-w-sm mx-auto">
            Browse the search page or dashboard to find grants and click the bookmark icon to save them here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {savedGrants.map(grant => {
            const score = scoresMap.get(grant.id);
            return (
              <GrantCard
                key={grant.id}
                grant={grant}
                isSaved={true}
                onToggleSave={() => onToggleSave(grant.id)}
                showCategory
                matchScore={score}
                matchPending={score === undefined && !!activeOrgId}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SavedGrants;
