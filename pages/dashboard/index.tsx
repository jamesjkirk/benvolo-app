import React, { useState, useEffect, useRef } from 'react';
import type { GrantMatch, Grant } from '../../types';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import GrantDraftingModal from '../../components/GrantDraftingModal';
import GrantCard from '../../components/GrantCard';
import OrgCard from '../../components/OrgCard';
import { useAppContext } from '../../context/AppContext';
import { useOrgContext } from '../../context/OrgContext';

const Dashboard: React.FC = () => {
  const { userProfile } = useAppContext();
  const navigate = useNavigate();
  const { organizationProfile: profile, activeOrgId, userOrgs, savedGrantIds, savedCountByOrg, orgStatsMap, handleToggleSaveGrant: onToggleSave, handleSetActiveOrg: onSetActiveOrg } = useOrgContext();
  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState<GrantMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  // { scored, total } while a background job is running; null when complete or idle.
  const [jobStatus, setJobStatus] = useState<{ scored: number; total: number } | null>(null);

  const [isDraftModalOpen, setIsDraftModalOpen] = useState(false);
  const [selectedGrantForDraft, setSelectedGrantForDraft] = useState<Grant | null>(null);

  // ─── Background grant matching with Supabase Realtime ───────────────────────
  // Flow:
  //   1. Load valid cached scores from pipeline_entries immediately → display top 5.
  //   2. Count un-scored grants. If none, we're done (instant load).
  //   3. Subscribe to Realtime on pipeline_entries for this org.
  //   4. POST /api/match-grants/start — returns immediately; server scores in background.
  //   5. Each DB write triggers a Realtime event → update matches list + progress banner.
  //   6. When all grants are scored, the banner disappears.
  //
  // Dependencies: profile.id (org switch) and profile.updated_at (profile saved).
  // On profile save, cached entries are cleared server-side so stale scores are re-run.
  useEffect(() => {
    if (!profile?.name || !profile?.mission_statement || !profile?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setJobStatus(null);
    setMatches([]);

    let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;

    const initialize = async () => {
      // 1. Load valid cached scores from pipeline_entries
      const { data: cached, error: cacheError } = await supabase
        .from('pipeline_entries')
        .select('grant_id, match_score, match_reasoning')
        .eq('organization_id', profile.id)
        .not('match_score', 'is', null);

      if (cacheError) throw cacheError;

      const cachedMap = new Map(
        (cached || [])
          .filter(c => c.match_reasoning !== 'AI analysis unavailable.')
          .map(c => [c.grant_id, c])
      );

      // 2. Fetch real grant details for already-scored entries from Supabase
      if (cachedMap.size > 0) {
        const { data: grantRows } = await supabase
          .from('grants')
          .select('id, slug, title, funder, description, deadline, amount_min, amount_max, category, funding_type, eligibility')
          .in('id', Array.from(cachedMap.keys()))
          .eq('grant_status', 'active')
          .neq('funding_type', 'procurement_contract');

        const initialMatches: GrantMatch[] = (grantRows ?? [])
          .map(g => {
            const hit = cachedMap.get(g.id)!;
            return { ...g, match_score: hit.match_score, match_reasoning: hit.match_reasoning };
          })
          .sort((a, b) => b.match_score - a.match_score);

        setMatches(initialMatches.slice(0, 5));
      }

      setLoading(false);

      // 3. Show progress banner — server will score up to 100 new candidates
      // (total estimate: cached + 100 new)
      setJobStatus({ scored: cachedMap.size, total: cachedMap.size + 100 });

      // 4. Subscribe to Realtime BEFORE triggering the job so we don't miss early results
      const handleNewScore = async (payload: any) => {
        const row = payload.new;
        if (!row?.grant_id || row.match_score === null || row.match_score === undefined) return;
        if (row.match_reasoning === 'AI analysis unavailable.') return;

        // Fetch real grant details for this newly-scored grant from Supabase
        const { data: grantData } = await supabase
          .from('grants')
          .select('id, slug, title, funder, description, deadline, amount_min, amount_max, category, funding_type, eligibility')
          .eq('id', row.grant_id)
          .single();

        if (!grantData) return;

        const newMatch: GrantMatch = {
          ...grantData,
          match_score: row.match_score,
          match_reasoning: row.match_reasoning ?? '',
        };

        // Merge into top-5 list, re-sorting on every new score
        setMatches(prev => {
          const without = prev.filter(m => m.id !== grantData.id);
          return [...without, newMatch]
            .sort((a, b) => b.match_score - a.match_score)
            .slice(0, 5);
        });

        setJobStatus(prev => {
          if (!prev) return null;
          const newScored = prev.scored + 1;
          return newScored >= prev.total ? null : { ...prev, scored: newScored };
        });
      };

      realtimeChannel = supabase
        .channel(`pipeline-matches-${profile.id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'pipeline_entries',
          filter: `organization_id=eq.${profile.id}`,
        }, handleNewScore)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'pipeline_entries',
          filter: `organization_id=eq.${profile.id}`,
        }, handleNewScore)
        .subscribe();

      // 5. Trigger background job — fire-and-forget, returns immediately.
      // Server now fetches grant candidates from DB (no grants array in body).
      const { data: { session } } = await supabase.auth.getSession();
      await fetch('/api/match-grants/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ profile }),
      });
    };

    initialize().catch(err => {
      console.error('Dashboard matching error:', err);
      setError('Failed to load grant recommendations. Please try again.');
      setLoading(false);
    });

    // Cleanup: unsubscribe when org changes or component unmounts
    return () => {
      if (realtimeChannel) supabase.removeChannel(realtimeChannel);
    };
  // profile.id: re-run when switching orgs
  // profile.updated_at: re-run after profile is saved (clears stale cached scores)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, profile?.updated_at]);

  const handleOpenDraftModal = (grant: Grant) => {
    setSelectedGrantForDraft(grant);
    setIsDraftModalOpen(true);
  };

  // Derive first name for greeting
  const firstName = userProfile?.full_name?.split(' ')[0] || 'there';

  // ─── Cross-org view (activeOrgId === null) ───────────────────────────────
  if (activeOrgId === null) {
    return (
      <div className="p-6 md:p-10 min-h-full">
        {/* Header */}
        <header className="mb-8">
          <h1 className="text-3xl font-bold text-slate-900">Welcome back, {firstName}!</h1>
          <p className="text-slate-500 mt-1">Here's an overview across all your organizations.</p>
        </header>

        {/* Org cards */}
        {userOrgs.length === 0 ? (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6 text-blue-800">
            <p className="font-semibold">No organizations yet</p>
            <p className="text-sm mt-1">Use the org picker above to create or join an organization.</p>
          </div>
        ) : (
          <>
            <h2 className="text-lg font-semibold text-slate-700 mb-3">Your Organizations</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-10">
              {userOrgs.map(membership => (
                <OrgCard
                  key={membership.organization_id}
                  organizationId={membership.organization_id}
                  name={membership.organizations.name}
                  role={membership.role}
                  savedGrantCount={savedCountByOrg[membership.organization_id] ?? 0}
                  onView={onSetActiveOrg}
                />
              ))}
            </div>
          </>
        )}

        {/* Grant recommendations — uses primary org profile */}
        {profile?.name && profile?.mission_statement && (
          <div>
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-lg font-semibold text-slate-700">Top Grant Recommendations</h2>
              {profile.name && (
                <span className="text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                  for {profile.name}
                </span>
              )}
            </div>

            {loading && (
              <div className="flex items-center text-slate-500 text-sm">
                <svg className="animate-spin mr-2 h-4 w-4 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Loading your grant recommendations...
              </div>
            )}
            {!loading && jobStatus && (
              <div className="mb-4 flex items-center gap-3 text-sm bg-blue-50 border border-blue-100 rounded-lg px-4 py-3">
                <svg className="animate-spin h-4 w-4 text-primary flex-shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                <div className="flex-1 min-w-0">
                  <span className="font-medium text-slate-700">Scoring your grants in the background</span>
                  <span className="text-slate-400 ml-2">{jobStatus.scored} of {jobStatus.total} complete</span>
                </div>
                <div className="w-28 h-1.5 bg-blue-200 rounded-full overflow-hidden flex-shrink-0">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-500"
                    style={{ width: `${Math.round((jobStatus.scored / jobStatus.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}
            {error && <p className="text-red-500 text-sm">{error}</p>}

            <div className="space-y-4">
              {matches.map(grant => (
                <GrantCard
                  key={grant.id}
                  grant={grant}
                  isSaved={savedGrantIds.includes(grant.id)}
                  // No onToggleSave — bookmark disabled in cross-org view; saving requires an org context
                  onDraft={handleOpenDraftModal}
                  matchScore={grant.match_score}
                  matchReasoning={grant.match_reasoning}
                />
              ))}
            </div>

            {/* Prompt to drill into org to save */}
            {matches.length > 0 && (
              <p className="mt-4 text-xs text-slate-400 text-center">
                Select an organization from the picker to save grants to a specific pipeline.
              </p>
            )}
          </div>
        )}

        {selectedGrantForDraft && profile && (
          <GrantDraftingModal
            isOpen={isDraftModalOpen}
            onClose={() => setIsDraftModalOpen(false)}
            grant={selectedGrantForDraft}
            profile={profile}
          />
        )}
      </div>
    );
  }

  // ─── Org-scoped view (activeOrgId is set) ────────────────────────────────
  if (!profile) {
    return (
      <div className="p-6 md:p-10">
        <p className="text-slate-500">Loading organization profile...</p>
      </div>
    );
  }

  // Stat cards for the org-scoped dashboard
  const orgStats = activeOrgId ? orgStatsMap[activeOrgId] : undefined;

  interface StatCardDef {
    label: string;
    value: number;
    icon: React.ReactNode;
    path?: string;
    /** true = dark teal fill (hero card); false = white card */
    hero?: boolean;
  }

  const statCards: StatCardDef[] = orgStats ? [
    {
      label: 'Grants Matched',
      value: orgStats.matched,
      hero: true,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      path: '/search',
    },
    {
      label: 'Saved',
      value: orgStats.saved,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
        </svg>
      ),
      path: '/saved',
    },
    {
      label: 'In Progress',
      value: orgStats.in_progress,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      path: '/saved',
    },
    {
      label: 'Submitted',
      value: orgStats.submitted,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      ),
      path: '/saved',
    },
    {
      label: 'Awarded',
      value: orgStats.awarded,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
        </svg>
      ),
      path: '/saved',
    },
    {
      label: 'Team Members',
      value: orgStats.team_members,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
      path: '/org/team',
    },
    {
      label: 'Active Projects',
      value: orgStats.active_projects,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
        </svg>
      ),
      path: '/org/projects',
    },
  ] : [];

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">{profile.name || 'Organization'}</h1>
        <p className="text-slate-500 mt-1">Here's your grant funding snapshot.</p>
      </header>

      {/* Stat cards — single scrollable row, black/white/teal brand palette */}
      {statCards.length > 0 && (
        <div className="flex gap-3 mb-8 overflow-x-auto pb-1">
          {statCards.map(card => (
            <button
              key={card.label}
              onClick={() => card.path && navigate(card.path)}
              disabled={!card.path}
              className={[
                'flex-1 min-w-[100px] rounded-xl p-4 flex flex-col items-center gap-1.5 text-center',
                'transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default',
                card.hero
                  ? 'bg-primary hover:bg-primary-hover text-white'
                  : 'bg-white border border-slate-200 hover:border-secondary hover:bg-slate-50 text-slate-900',
              ].join(' ')}
            >
              <span className={card.hero ? 'text-accent' : 'text-secondary'}>
                {card.icon}
              </span>
              <span className="text-2xl font-bold">{card.value}</span>
              <span className={`text-xs leading-tight ${card.hero ? 'text-accent/80' : 'text-slate-500'}`}>
                {card.label}
              </span>
            </button>
          ))}
        </div>
      )}

      {!profile.name || !profile.mission_statement ? (
        <div className="bg-blue-100 border-l-4 border-secondary text-blue-800 p-4 rounded-md" role="alert">
          <p className="font-bold">Complete Your Profile</p>
          <p>Please fill out your Organization Profile to start receiving AI-powered grant recommendations.</p>
        </div>
      ) : (
        <div>
          <h2 className="text-2xl font-semibold text-slate-800 mb-4">Top Grant Recommendations</h2>

          {/* Initial load spinner — only shown before any cached results arrive */}
          {loading && (
            <div className="flex items-center text-slate-600">
              <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              Loading your grant recommendations...
            </div>
          )}

          {/* Background job progress banner — shown while scoring is in progress */}
          {!loading && jobStatus && (
            <div className="mb-4 flex items-center gap-3 text-sm bg-blue-50 border border-blue-100 rounded-lg px-4 py-3">
              <svg className="animate-spin h-4 w-4 text-primary flex-shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <div className="flex-1 min-w-0">
                <span className="font-medium text-slate-700">Scoring your grants in the background</span>
                <span className="text-slate-400 ml-2">{jobStatus.scored} of {jobStatus.total} complete</span>
              </div>
              <div className="w-28 h-1.5 bg-blue-200 rounded-full overflow-hidden flex-shrink-0">
                <div
                  className="h-full bg-primary rounded-full transition-all duration-500"
                  style={{ width: `${Math.round((jobStatus.scored / jobStatus.total) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-red-500">{error}</p>}
          {!loading && !error && matches.length === 0 && !jobStatus && (
            <p className="text-slate-600">No grant recommendations found at this time.</p>
          )}

          <div className="space-y-4">
            {matches.map(grant => (
              <GrantCard
                key={grant.id}
                grant={grant}
                isSaved={savedGrantIds.includes(grant.id)}
                onToggleSave={() => onToggleSave(grant.id)}
                onDraft={handleOpenDraftModal}
                matchScore={grant.match_score}
                matchReasoning={grant.match_reasoning}
              />
            ))}
          </div>
        </div>
      )}

      {selectedGrantForDraft && (
        <GrantDraftingModal
          isOpen={isDraftModalOpen}
          onClose={() => setIsDraftModalOpen(false)}
          grant={selectedGrantForDraft}
          profile={profile}
        />
      )}
    </div>
  );
};

export default Dashboard;
