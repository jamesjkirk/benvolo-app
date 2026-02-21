import React, { useState, useEffect } from 'react';
import type { OrganizationProfile, UserProfile, OrgMembership, OrgStats, GrantMatch, Grant, View } from '../types';
import { geminiService } from '../services/geminiService';
import { supabase } from '../lib/supabase';
import { mockGrants } from '../data/mockGrants';
import { BookmarkIcon } from './icons';
import GrantDraftingModal from './GrantDraftingModal';
import OrgCard from './OrgCard';

const ScoreBadge: React.FC<{ score: number }> = ({ score }) => {
  const color = score > 85 ? 'bg-green-100 text-green-800' : score > 60 ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800';
  return <span className={`px-2.5 py-1 text-xs font-semibold rounded-full ${color}`}>{score}% Match</span>;
};

interface DashboardProps {
  profile: OrganizationProfile | null;
  userProfile: UserProfile;
  userOrgs: OrgMembership[];
  activeOrgId: string | null;
  savedGrantIds: string[];
  savedCountByOrg: Record<string, number>;
  orgStatsMap: Record<string, OrgStats>;
  onToggleSave: (id: string) => void;
  onSetActiveOrg: (orgId: string | null) => void;
  setCurrentView: (view: View) => void;
}

const Dashboard: React.FC<DashboardProps> = ({
  profile,
  userProfile,
  userOrgs,
  activeOrgId,
  savedGrantIds,
  savedCountByOrg,
  orgStatsMap,
  onToggleSave,
  onSetActiveOrg,
  setCurrentView,
}) => {
  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState<GrantMatch[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [isDraftModalOpen, setIsDraftModalOpen] = useState(false);
  const [selectedGrantForDraft, setSelectedGrantForDraft] = useState<Grant | null>(null);

  // AI grant matching — runs against the current profile (primary org or active org)
  useEffect(() => {
    const fetchMatches = async () => {
      if (!profile?.name || !profile?.mission_statement || !profile?.id) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);

      try {
        const { data: cached } = await supabase
          .from('pipeline_entries')
          .select('grant_id, match_score, match_reasoning')
          .eq('organization_id', profile.id)
          .not('match_score', 'is', null);

        const cachedMap = new Map(
          (cached || []).map(c => [c.grant_id, { match_score: c.match_score, match_reasoning: c.match_reasoning }])
        );

        const cachedGrants: GrantMatch[] = [];
        const uncachedGrants: Grant[] = [];

        for (const grant of mockGrants) {
          const hit = cachedMap.get(grant.id);
          if (hit && hit.match_score !== null) {
            cachedGrants.push({ ...grant, match_score: hit.match_score, match_reasoning: hit.match_reasoning });
          } else {
            uncachedGrants.push(grant);
          }
        }

        let freshGrants: GrantMatch[] = [];
        if (uncachedGrants.length > 0) {
          freshGrants = await geminiService.findMatchingGrants(profile, uncachedGrants);

          if (freshGrants.length > 0) {
            await supabase
              .from('pipeline_entries')
              .upsert(
                freshGrants.map(g => ({
                  organization_id: profile.id,
                  grant_id: g.id,
                  match_score: g.match_score,
                  match_reasoning: g.match_reasoning,
                  status: 'matched',
                })),
                { onConflict: 'organization_id,grant_id' }
              );
          }
        }

        const all = [...cachedGrants, ...freshGrants];
        setMatches(all.sort((a, b) => b.match_score - a.match_score).slice(0, 5));
      } catch (err) {
        setError('Failed to fetch grant recommendations. Please try again later.');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    fetchMatches();
  // profile?.id ensures we re-run when switching orgs;
  // profile?.updated_at ensures we re-run after the profile is saved (invalidating cached scores).
  // Using the object reference directly would re-run on every App re-render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, profile?.updated_at]);

  const handleOpenDraftModal = (grant: Grant) => {
    setSelectedGrantForDraft(grant);
    setIsDraftModalOpen(true);
  };

  // Derive first name for greeting
  const firstName = userProfile.full_name?.split(' ')[0] || 'there';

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
                Finding the best grants for you...
              </div>
            )}
            {error && <p className="text-red-500 text-sm">{error}</p>}

            <div className="space-y-4">
              {matches.map(grant => {
                const isSaved = savedGrantIds.includes(grant.id);
                return (
                  <div key={grant.id} className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 hover:shadow-lg transition-shadow relative">
                    <div className="flex justify-between items-start pr-8">
                      <div>
                        <h3 className="text-base font-bold text-primary">{grant.title}</h3>
                        <p className="text-sm text-slate-500">{grant.funder}</p>
                      </div>
                      <ScoreBadge score={grant.match_score} />
                    </div>

                    {/* Bookmark disabled in cross-org view — saving requires an org context */}
                    <button
                      disabled
                      title="Select an organization to save grants"
                      className="absolute top-6 right-6 p-1 rounded-full text-slate-200 cursor-not-allowed"
                    >
                      <BookmarkIcon solid={isSaved} className="w-6 h-6" />
                    </button>

                    <p className="text-slate-600 mt-3 text-sm">{grant.match_reasoning}</p>

                    <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center text-sm gap-4">
                      <div className="flex space-x-4">
                        <p className="text-slate-600 font-medium">Amount: <span className="text-green-600 font-semibold">${grant.amount.toLocaleString()}</span></p>
                        <p className="text-slate-600 font-medium">Deadline: <span className="text-red-600 font-semibold">{new Date(grant.deadline).toLocaleDateString()}</span></p>
                      </div>
                      <button
                        onClick={() => handleOpenDraftModal(grant)}
                        className="w-full sm:w-auto px-4 py-2 bg-secondary text-white rounded-md hover:bg-opacity-90 transition-colors font-medium text-sm flex items-center justify-center"
                      >
                        <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path>
                        </svg>
                        Draft Response
                      </button>
                    </div>
                  </div>
                );
              })}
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
    view?: View;
    accentColor: string;
    bgColor: string;
  }

  const statCards: StatCardDef[] = orgStats ? [
    {
      label: 'Grants Matched',
      value: orgStats.matched,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      view: 'search',
      accentColor: 'text-blue-600',
      bgColor: 'bg-blue-50',
    },
    {
      label: 'Saved',
      value: orgStats.saved,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
        </svg>
      ),
      view: 'saved-grants',
      accentColor: 'text-primary',
      bgColor: 'bg-indigo-50',
    },
    {
      label: 'In Progress',
      value: orgStats.in_progress,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      view: 'saved-grants',
      accentColor: 'text-amber-600',
      bgColor: 'bg-amber-50',
    },
    {
      label: 'Submitted',
      value: orgStats.submitted,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      ),
      view: 'saved-grants',
      accentColor: 'text-violet-600',
      bgColor: 'bg-violet-50',
    },
    {
      label: 'Awarded',
      value: orgStats.awarded,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
        </svg>
      ),
      view: 'saved-grants',
      accentColor: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
    },
    {
      label: 'Team Members',
      value: orgStats.team_members,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
      view: 'org-team',
      accentColor: 'text-slate-700',
      bgColor: 'bg-slate-50',
    },
    {
      label: 'Active Projects',
      value: orgStats.active_projects,
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
        </svg>
      ),
      view: 'org-projects',
      accentColor: 'text-slate-700',
      bgColor: 'bg-slate-50',
    },
  ] : [];

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">{profile.name || 'Organization'}</h1>
        <p className="text-slate-500 mt-1">Here's your grant funding snapshot.</p>
      </header>

      {/* Stat cards — clickable, navigate to relevant section */}
      {statCards.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-8">
          {statCards.map(card => (
            <button
              key={card.label}
              onClick={() => card.view && setCurrentView(card.view)}
              disabled={!card.view}
              className={`${card.bgColor} rounded-xl p-4 flex flex-col items-center gap-1.5 text-center hover:opacity-80 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default`}
            >
              <span className={card.accentColor}>{card.icon}</span>
              <span className={`text-2xl font-bold ${card.accentColor}`}>{card.value}</span>
              <span className="text-xs text-slate-500 leading-tight">{card.label}</span>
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
          {loading && (
            <div className="flex items-center text-slate-600">
              <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              Finding the best grants for you...
            </div>
          )}
          {error && <p className="text-red-500">{error}</p>}
          {!loading && !error && matches.length === 0 && <p className="text-slate-600">No grant recommendations found at this time.</p>}

          <div className="space-y-4">
            {matches.map(grant => {
              const isSaved = savedGrantIds.includes(grant.id);
              return (
                <div key={grant.id} className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 hover:shadow-lg transition-shadow duration-300 relative group">
                  <div className="flex justify-between items-start pr-8">
                    <div>
                      <h3 className="text-lg font-bold text-primary">{grant.title}</h3>
                      <p className="text-sm text-slate-500">{grant.funder}</p>
                    </div>
                    <ScoreBadge score={grant.match_score} />
                  </div>

                  <button
                    onClick={() => onToggleSave(grant.id)}
                    className={`absolute top-6 right-6 p-1 rounded-full hover:bg-slate-100 transition-colors focus:outline-none ${isSaved ? 'text-primary' : 'text-slate-300 hover:text-primary'}`}
                    title={isSaved ? "Remove from Saved" : "Save Grant"}
                  >
                    <BookmarkIcon solid={isSaved} className="w-6 h-6" />
                  </button>

                  <p className="text-slate-700 mt-3 text-sm">{grant.match_reasoning}</p>

                  <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center text-sm gap-4">
                    <div className="flex space-x-4">
                      <p className="text-slate-600 font-medium">Amount: <span className="text-green-600 font-semibold">${grant.amount.toLocaleString()}</span></p>
                      <p className="text-slate-600 font-medium">Deadline: <span className="text-red-600 font-semibold">{new Date(grant.deadline).toLocaleDateString()}</span></p>
                    </div>
                    <button
                      onClick={() => handleOpenDraftModal(grant)}
                      className="w-full sm:w-auto px-4 py-2 bg-secondary text-white rounded-md hover:bg-opacity-90 transition-colors font-medium text-sm flex items-center justify-center"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path>
                      </svg>
                      Draft Response
                    </button>
                  </div>
                </div>
              );
            })}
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
