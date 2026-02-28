import React, { useState, useEffect, useCallback } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { supabase } from './lib/supabase';
import { Session } from '@supabase/supabase-js';
import { Toaster, toast } from 'sonner';

// Import types
import type { OrganizationProfile, UserProfile, OrgMembership, OrgStats } from './types';

// Contexts
import { AppContext, useAppContext } from './context/AppContext';
import { OrgContext, useOrgContext } from './context/OrgContext';

// Layout / shared components (stay in components/)
import { Auth } from './components/Auth';
import Onboarding from './components/Onboarding';
import Header from './components/Header';
import Sidebar from './components/Sidebar';

// Route-level page components (from pages/)
import Dashboard from './pages/dashboard';
import Search from './pages/search';
import SavedGrants from './pages/saved-grants';
import Settings from './pages/settings';
import UserProfilePage from './pages/user-profile';
import GrantDetailPanel from './pages/grants/GrantDetailPanel';

// Org admin pages
import ProjectList from './pages/org/projects';
import TeamManagement from './pages/org/team';

// Platform admin pages
import AdminLayout from './pages/admin/layout';
import AdminOrganizations from './pages/admin/organizations';
import AdminUsers from './pages/admin/users';
import AdminGrants from './pages/admin/grants';
import AdminFunders from './pages/admin/funders';
import AdminCompliance from './pages/admin/compliance';
import AdminIngestion from './pages/admin/ingestion';
import AdminAIConfig from './pages/admin/ai-config';
import AdminAuditLog from './pages/admin/audit-log';

// ---------------------------------------------------------------------------
// Route guards — defined at module level so they are stable components.
// They are always rendered inside AppContext.Provider + OrgContext.Provider.
// ---------------------------------------------------------------------------

const RequireOrg: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { organizationProfile } = useOrgContext();
  if (!organizationProfile) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};

const RequirePlatformAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { userProfile } = useAppContext();
  if (userProfile?.platform_role !== 'platform_admin') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const backgroundLocation = (location.state as { backgroundLocation?: typeof location })?.backgroundLocation;

  // State management
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingData, setLoadingData] = useState(false);

  // Ref so fetchData can read the current activeOrgId without it becoming a
  // dependency (which would cause fetchData to re-run on every org switch).
  const activeOrgIdRef = React.useRef<string | null>(null);

  // Ref so fetchData can read the current session without depending on the
  // session object itself. Supabase fires TOKEN_REFRESHED with a new session
  // object on every JWT refresh — if 'session' were in fetchData's dep array,
  // this would trigger a full data re-fetch (and the loading spinner) every
  // ~50 minutes or whenever the user returns to a backgrounded tab.
  const sessionRef = React.useRef<Session | null>(null);
  const [organizationProfile, setOrganizationProfile] = useState<OrganizationProfile | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [savedGrantIds, setSavedGrantIds] = useState<string[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [orgMemberRole, setOrgMemberRole] = useState<'admin' | 'editor' | 'viewer' | null>(null);

  // Multi-org state
  const [userOrgs, setUserOrgs] = useState<OrgMembership[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  // Keep ref in sync so fetchData can read the current value without a dep
  React.useEffect(() => { activeOrgIdRef.current = activeOrgId; }, [activeOrgId]);
  // Saved grant counts keyed by organization_id — used by OrgCard
  const [savedCountByOrg, setSavedCountByOrg] = useState<Record<string, number>>({});
  // Rich per-org stats for OrgCard display
  const [orgStatsMap, setOrgStatsMap] = useState<Record<string, OrgStats>>({});

  // Session handling effect
  useEffect(() => {
    // Rely entirely on onAuthStateChange for session init.
    //
    // The INITIAL_SESSION event fires exactly once, AFTER Supabase has finished
    // processing the URL hash (e.g. #access_token from Google OAuth redirect)
    // and loading any stored session. This means by the time INITIAL_SESSION
    // fires, `session` already reflects the OAuth result — no race condition.
    //
    // Subsequent events (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED) keep the
    // session state up to date for the rest of the app lifecycle.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, newSession) => {
        // Always keep the ref current so fetchData can read it without
        // the session object being in its dependency array.
        sessionRef.current = newSession;
        setSession(newSession);
        if (event === 'INITIAL_SESSION') {
          // Auth init complete — either a real session (OAuth redirect / stored)
          // or null (not logged in). Either way, stop showing the loading screen.
          setLoadingSession(false);
        }
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  // Helper: fetch saved grant IDs (and per-org counts) for given org IDs
  const fetchSavedGrants = useCallback(async (orgIds: string[]) => {
    if (orgIds.length === 0) {
      setSavedGrantIds([]);
      setSavedCountByOrg({});
      return;
    }
    const { data, error } = await supabase
      .from('pipeline_entries')
      .select('grant_id, organization_id')
      .in('organization_id', orgIds)
      .eq('status', 'saved');
    if (error) {
      console.error('fetchSavedGrants error:', error);
      toast.error('Failed to load saved grants.');
      return;
    }
    if (data) {
      setSavedGrantIds(data.map(item => item.grant_id));
      // Build per-org count map for OrgCard
      const counts: Record<string, number> = {};
      for (const item of data) {
        counts[item.organization_id] = (counts[item.organization_id] ?? 0) + 1;
      }
      setSavedCountByOrg(counts);
    }
  }, []);

  // Helper: fetch rich stats for all user orgs (pipeline counts, team, projects)
  const fetchOrgStats = useCallback(async (orgIds: string[]) => {
    if (orgIds.length === 0) { setOrgStatsMap({}); return; }

    // Pipeline status counts across all orgs in one query
    const { data: pipelineData, error: pipelineError } = await supabase
      .from('pipeline_entries')
      .select('organization_id, status, match_score')
      .in('organization_id', orgIds)
      .is('deleted_at', null);
    if (pipelineError) console.error('fetchOrgStats pipeline error:', pipelineError);

    // Team member counts per org
    const { data: teamData, error: teamError } = await supabase
      .from('organization_members')
      .select('organization_id')
      .in('organization_id', orgIds)
      .is('deleted_at', null);
    if (teamError) console.error('fetchOrgStats team error:', teamError);

    // Active project counts per org
    const { data: projectData, error: projectError } = await supabase
      .from('projects')
      .select('organization_id')
      .in('organization_id', orgIds)
      .eq('status', 'active')
      .is('deleted_at', null);
    if (projectError) console.error('fetchOrgStats project error:', projectError);

    // Build stats map
    const stats: Record<string, OrgStats> = {};
    for (const orgId of orgIds) {
      const entries = (pipelineData ?? []).filter(r => r.organization_id === orgId);
      stats[orgId] = {
        matched: entries.filter(r => r.match_score !== null).length,
        saved: entries.filter(r => r.status === 'saved').length,
        in_progress: entries.filter(r => r.status === 'in_progress').length,
        submitted: entries.filter(r => r.status === 'submitted').length,
        awarded: entries.filter(r => r.status === 'awarded').length,
        team_members: (teamData ?? []).filter(r => r.organization_id === orgId).length,
        active_projects: (projectData ?? []).filter(r => r.organization_id === orgId).length,
      };
    }
    setOrgStatsMap(stats);
  }, []);

  // Data fetching logic — Option A multi-org model.
  // Active org is derived entirely from organization_members, never from
  // profiles.organization_id (which is legacy and no longer written to).
  //
  // NOTE: session is intentionally NOT in the dependency array. We read it via
  // sessionRef so that TOKEN_REFRESHED events (which produce a new session
  // object but the same user) don't invalidate this callback and re-trigger
  // the loading spinner. fetchData only needs to re-run when the user ID
  // actually changes — that's handled by the useEffect below.
  const fetchData = useCallback(async () => {
    const sess = sessionRef.current;
    if (!sess) return;
    setLoadingData(true);
    try {
      // 1 + 2 in parallel: user profile and org memberships are independent
      const [
        { data: userProfileData, error: userProfileError },
        { data: memberships, error: membershipsError },
      ] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', sess.user.id).single(),
        supabase.from('organization_members')
          .select('organization_id, role, organizations(id, name)')
          .eq('user_id', sess.user.id)
          .is('deleted_at', null),
      ]);

      if (userProfileError) throw userProfileError;
      if (membershipsError) throw membershipsError;
      setUserProfile(userProfileData);
      const orgs = (memberships ?? []) as unknown as OrgMembership[];
      setUserOrgs(orgs);

      // 3. Resolve which org to show as active.
      //    Priority: existing activeOrgId (if still a valid membership)
      //              → auto-select if user has exactly one org (common case)
      //              → null (multi-org / "All Organizations" view)
      const currentActiveOrgId = activeOrgIdRef.current;
      const stillValid = currentActiveOrgId && orgs.some(m => m.organization_id === currentActiveOrgId);
      const orgId = stillValid
        ? currentActiveOrgId
        : orgs.length === 1
          ? orgs[0].organization_id
          : null;

      // Persist any auto-selection back to state (won't cause fetchData to re-run
      // because activeOrgId is not in the dependency array).
      if (orgId !== currentActiveOrgId) {
        setActiveOrgId(orgId);
        activeOrgIdRef.current = orgId;
      }

      // 4. Load the full org profile + the user's role in that org
      if (orgId) {
        const [
          { data: orgProfileData, error: orgProfileError },
          { data: memberData },
        ] = await Promise.all([
          supabase.from('organizations').select('*').eq('id', orgId).single(),
          supabase.from('organization_members')
            .select('role')
            .eq('organization_id', orgId)
            .eq('user_id', sess.user.id)
            .single(),
        ]);

        if (orgProfileError) throw orgProfileError;
        setOrganizationProfile(orgProfileData);
        setOrgMemberRole(memberData?.role ?? null);
      } else {
        setOrganizationProfile(null);
        setOrgMemberRole(null);
      }

      // 5. Saved grants + org stats
      const allOrgIds = orgs.map(m => m.organization_id);
      await Promise.all([
        fetchSavedGrants(orgId ? [orgId] : allOrgIds),
        fetchOrgStats(allOrgIds),
      ]);

    } catch (error: any) {
      toast.error(error.message || 'Failed to load user data.');
    } finally {
      setLoadingData(false);
    }
  }, [fetchSavedGrants, fetchOrgStats]); // 'session' deliberately excluded — see comment above

  // Trigger a data re-fetch only when the signed-in user actually changes
  // (session?.user?.id), not on every token refresh. React bails out of the
  // setState for TOKEN_REFRESHED because the user ID hasn't changed, so this
  // effect never fires spuriously.
  const sessionUserId = session?.user?.id ?? null;
  useEffect(() => {
    fetchData();
  }, [fetchData, sessionUserId]);

  // After login, redirect to any deep-link path the user had originally visited.
  // The path is saved to sessionStorage in the !session early return below.
  useEffect(() => {
    if (!sessionUserId) return;
    const intended = sessionStorage.getItem('auth_redirect_path');
    if (intended && intended !== '/') {
      sessionStorage.removeItem('auth_redirect_path');
      navigate(intended, { replace: true });
    }
  }, [sessionUserId, navigate]);

  // Handle org picker selection
  const handleSetActiveOrg = useCallback(async (orgId: string | null) => {
    setActiveOrgId(orgId);

    if (orgId === null) {
      // Return to cross-org view
      const allOrgIds = userOrgs.map(m => m.organization_id);
      await fetchSavedGrants(allOrgIds);
      toast.info('Viewing all organizations');
      navigate('/dashboard');
    } else {
      // Drill into specific org
      const membership = userOrgs.find(m => m.organization_id === orgId);
      if (membership) {
        setOrgMemberRole(membership.role);
      }
      // Load the full org profile if switching to a different org
      if (orgId !== organizationProfile?.id) {
        const { data: orgData } = await supabase
          .from('organizations')
          .select('*')
          .eq('id', orgId)
          .single();
        if (orgData) setOrganizationProfile(orgData);
      }
      await fetchSavedGrants([orgId]);
      const orgName = userOrgs.find(m => m.organization_id === orgId)?.organizations?.name ?? 'Organization';
      toast.success(`Viewing ${orgName}`);
      navigate('/dashboard');
    }
  }, [userOrgs, organizationProfile?.id, fetchSavedGrants, navigate]);

  const handleSaveProfile = async (profile: OrganizationProfile) => {
    if (!organizationProfile?.id) return;
    const loadingToast = toast.loading("Saving profile...");
    const { error } = await supabase
      .from('organizations')
      .update(profile)
      .eq('id', organizationProfile.id);

    toast.dismiss(loadingToast);
    if (error) {
      toast.error(error.message);
    } else {
      setOrganizationProfile(profile);
      toast.success("Profile saved successfully!");

      // Invalidate cached match scores (profile changed = scores may be stale)
      await supabase
        .from('pipeline_entries')
        .update({ match_score: null, match_reasoning: null })
        .eq('organization_id', organizationProfile.id);
    }
  };

  const handleSaveUserProfile = async (profile: UserProfile) => {
    if (!userProfile?.id) return;
    const loadingToast = toast.loading("Saving user details...");
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: profile.full_name, email: profile.email })
      .eq('id', userProfile.id);

    toast.dismiss(loadingToast);
    if (error) {
      toast.error(error.message);
    } else {
      setUserProfile(profile);
      toast.success("User profile updated!");
    }
  };

  const handleToggleSaveGrant = async (grantId: string) => {
    // Saving is always org-scoped — require an active org
    const targetOrgId = activeOrgId ?? organizationProfile?.id;
    if (!targetOrgId) {
      toast.error("Select an organization before saving grants.");
      return;
    }

    const isSaved = savedGrantIds.includes(grantId);

    if (isSaved) {
      setSavedGrantIds(prev => prev.filter(id => id !== grantId));
      const { error } = await supabase
        .from('pipeline_entries')
        .delete()
        .eq('organization_id', targetOrgId)
        .eq('grant_id', grantId);

      if (error) {
        toast.error("Failed to unsave grant.");
        setSavedGrantIds(prev => [...prev, grantId]);
      } else {
        toast.success("Grant removed from saved list.");
      }
    } else {
      setSavedGrantIds(prev => [...prev, grantId]);
      // Upsert so that grants already in pipeline_entries as 'matched' (AI-scored cache)
      // get their status promoted to 'saved' rather than throwing a 409 conflict.
      const { error } = await supabase
        .from('pipeline_entries')
        .upsert(
          { organization_id: targetOrgId, grant_id: grantId, status: 'saved' },
          { onConflict: 'organization_id,grant_id' }
        );

      if (error) {
        toast.error("Failed to save grant.");
        setSavedGrantIds(prev => prev.filter(id => id !== grantId));
      } else {
        toast.success("Grant saved!");
      }
    }
  };

  // ---------------------------------------------------------------------------
  // Pre-provider early returns (auth / loading / onboarding)
  // These render BEFORE the context providers, so they don't need contexts.
  // ---------------------------------------------------------------------------

  if (loadingSession) {
    return (
      <div className="h-screen w-full flex items-center justify-center text-slate-500">
        <div className="text-center">
          <svg className="animate-spin h-8 w-8 text-primary mx-auto mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          Initializing Application...
        </div>
      </div>
    );
  }

  if (!session) {
    // Save the intended deep-link path so we can redirect back after login
    if (location.pathname && location.pathname !== '/') {
      sessionStorage.setItem('auth_redirect_path', location.pathname);
    }
    return (
      <>
        <Toaster richColors position="top-right" duration={5000} />
        <Auth />
      </>
    );
  }

  if (loadingData) {
    return (
      <div className="h-screen w-full flex items-center justify-center text-slate-500">
        <div className="text-center">
          <svg className="animate-spin h-8 w-8 text-primary mx-auto mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          Loading your workspace...
        </div>
      </div>
    );
  }

  // No org memberships after data load = brand new user who hasn't onboarded yet.
  // NOTE: we check userOrgs.length (from organization_members), NOT organizationProfile,
  // because organizationProfile is null for any user who hasn't selected an active org
  // (e.g. multi-org users on the "All Organizations" view) — checking !organizationProfile
  // would incorrectly send them to onboarding.
  if (!userOrgs.length) {
    return (
      <>
        <Toaster richColors position="top-right" duration={5000} />
        <Onboarding userId={session.user.id} onComplete={fetchData} />
      </>
    );
  }

  if (!userProfile) {
    return (
      <div className="h-screen w-full flex items-center justify-center text-slate-500">
        Something went wrong while loading your profile. Please refresh.
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Context values
  // ---------------------------------------------------------------------------

  const appContextValue = {
    session,
    userProfile,
    handleSaveUserProfile,
    isSidebarOpen,
    setIsSidebarOpen,
    loadingData,
    fetchData,
  };

  const orgContextValue = {
    organizationProfile,
    activeOrgId,
    userOrgs,
    orgMemberRole,
    savedGrantIds,
    savedCountByOrg,
    orgStatsMap,
    handleSetActiveOrg,
    handleToggleSaveGrant,
    handleSaveProfile,
  };

  // ---------------------------------------------------------------------------
  // Main layout + routes
  // ---------------------------------------------------------------------------

  return (
    <AppContext.Provider value={appContextValue}>
      <OrgContext.Provider value={orgContextValue}>
        <Toaster richColors position="top-right" duration={5000} />
        <div className="h-screen flex flex-col bg-background">
          <Header onMenuToggle={() => setIsSidebarOpen(!isSidebarOpen)} />
          <div className="flex-1 flex overflow-hidden">
            <Sidebar
              isOpen={isSidebarOpen}
              onClose={() => setIsSidebarOpen(false)}
            />
            <main className="flex-1 overflow-y-auto">
              {/* Primary routes — background location keeps list page rendered when panel is open */}
              <Routes location={backgroundLocation || location}>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/profile" element={<UserProfilePage />} />

                {/* Org-scoped routes — redirect to /dashboard if no active org */}
                <Route path="/search" element={<RequireOrg><Search /></RequireOrg>} />
                <Route path="/saved" element={<RequireOrg><SavedGrants /></RequireOrg>} />
                <Route path="/settings" element={<RequireOrg><Settings /></RequireOrg>} />
                <Route path="/org/projects" element={<RequireOrg><ProjectList /></RequireOrg>} />
                <Route path="/org/team" element={<RequireOrg><TeamManagement /></RequireOrg>} />

                {/* Platform admin — nested layout route */}
                <Route path="/admin" element={<RequirePlatformAdmin><AdminLayout /></RequirePlatformAdmin>}>
                  <Route index element={<Navigate to="/admin/organizations" replace />} />
                  <Route path="organizations" element={<AdminOrganizations />} />
                  <Route path="users" element={<AdminUsers />} />
                  <Route path="grants" element={<AdminGrants />} />
                  <Route path="funders" element={<AdminFunders />} />
                  <Route path="compliance" element={<AdminCompliance />} />
                  <Route path="ingestion" element={<AdminIngestion />} />
                  <Route path="ai-config" element={<AdminAIConfig />} />
                  <Route path="audit-log" element={<AdminAuditLog />} />
                </Route>

                {/* Grant detail — standalone deep-link mode (no backgroundLocation) */}
                <Route path="/grants/:slug" element={<GrantDetailPanel />} />

                {/* Catch-all → dashboard */}
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>

              {/* Grant detail panel — overlay mode (navigated from a list page) */}
              {backgroundLocation && (
                <Routes>
                  <Route path="/grants/:slug" element={<GrantDetailPanel />} />
                </Routes>
              )}
            </main>
          </div>
        </div>
      </OrgContext.Provider>
    </AppContext.Provider>
  );
}
