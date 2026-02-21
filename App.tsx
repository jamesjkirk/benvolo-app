import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from './lib/supabase';
import { Session } from '@supabase/supabase-js';
import { Toaster, toast } from 'sonner';

// Import types
import type { OrganizationProfile, UserProfile, OrgMembership, OrgStats, View } from './types';

// Import components
import { Auth } from './components/Auth';
import Onboarding from './components/Onboarding';
import Dashboard from './components/Dashboard';
import Search from './components/Search';
import Settings from './components/Settings';
import SavedGrants from './components/SavedGrants';
import UserProfilePage from './components/UserProfile';
import Header from './components/Header';
import Sidebar from './components/Sidebar';

// Org admin components
import ProjectList from './components/org-admin/ProjectList';
import TeamManagement from './components/org-admin/TeamManagement';

// Platform admin components
import AdminLayout from './components/admin/AdminLayout';
import AdminOrganizations from './components/admin/AdminOrganizations';
import AdminUsers from './components/admin/AdminUsers';
import AdminGrants from './components/admin/AdminGrants';
import AdminFunders from './components/admin/AdminFunders';
import AdminCompliance from './components/admin/AdminCompliance';
import AdminIngestion from './components/admin/AdminIngestion';
import AdminAIConfig from './components/admin/AdminAIConfig';
import AdminAuditLog from './components/admin/AdminAuditLog';

export default function App() {
  // State management
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [organizationProfile, setOrganizationProfile] = useState<OrganizationProfile | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [savedGrantIds, setSavedGrantIds] = useState<string[]>([]);
  const [currentView, setCurrentView] = useState<View>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [orgMemberRole, setOrgMemberRole] = useState<'admin' | 'editor' | 'viewer' | null>(null);

  // Multi-org state
  const [userOrgs, setUserOrgs] = useState<OrgMembership[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  // Saved grant counts keyed by organization_id — used by OrgCard
  const [savedCountByOrg, setSavedCountByOrg] = useState<Record<string, number>>({});
  // Rich per-org stats for OrgCard display
  const [orgStatsMap, setOrgStatsMap] = useState<Record<string, OrgStats>>({});

  // Session handling effect
  useEffect(() => {
    let subscription: { unsubscribe: () => void } | null = null;

    const initialize = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) {
          console.error("getSession error:", error);
          setLoadingSession(false);
          return;
        }

        setSession(data.session);
        setLoadingSession(false);

        const { data: listenerData } = supabase.auth.onAuthStateChange(
          (_event, newSession) => {
            setSession(newSession);
          }
        );

        subscription = listenerData?.subscription ?? null;

      } catch (err) {
        console.error("Auth initialization threw:", err);
        setLoadingSession(false);
      }
    };

    initialize();

    return () => {
      subscription?.unsubscribe();
    };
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

  // Data fetching logic
  const fetchData = useCallback(async () => {
    if (!session) return;
    setLoadingData(true);
    try {
      // 1. User profile
      const { data: userProfileData, error: userProfileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single();

      if (userProfileError) throw userProfileError;
      setUserProfile(userProfileData);

      // 2. All org memberships for this user
      const { data: memberships, error: membershipsError } = await supabase
        .from('organization_members')
        .select('organization_id, role, organizations(id, name)')
        .eq('user_id', session.user.id);

      if (membershipsError) throw membershipsError;
      const orgs = (memberships ?? []) as unknown as OrgMembership[];
      setUserOrgs(orgs);

      // 3. Primary org profile (from profiles.organization_id — used for Settings, AI matching, etc.)
      const orgId = userProfileData?.organization_id;
      if (orgId) {
        const { data: orgProfileData, error: orgProfileError } = await supabase
          .from('organizations')
          .select('*')
          .eq('id', orgId)
          .single();

        if (orgProfileError) throw orgProfileError;
        setOrganizationProfile(orgProfileData);

        // 4. Org membership role for the primary org
        const { data: memberData } = await supabase
          .from('organization_members')
          .select('role')
          .eq('organization_id', orgId)
          .eq('user_id', session.user.id)
          .single();

        setOrgMemberRole(memberData?.role ?? null);
      } else {
        setOrganizationProfile(null);
        setOrgMemberRole(null);
      }

      // 5. Saved grants + org stats — cross-org on initial load (activeOrgId starts as null)
      const allOrgIds = (memberships ?? []).map((m: any) => m.organization_id);
      await Promise.all([
        fetchSavedGrants(allOrgIds),
        fetchOrgStats(allOrgIds),
      ]);

    } catch (error: any) {
      toast.error(error.message || 'Failed to load user data.');
    } finally {
      setLoadingData(false);
    }
  }, [session, fetchSavedGrants, fetchOrgStats]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handle org picker selection
  const handleSetActiveOrg = useCallback(async (orgId: string | null) => {
    setActiveOrgId(orgId);

    if (orgId === null) {
      // Return to cross-org view
      const allOrgIds = userOrgs.map(m => m.organization_id);
      await fetchSavedGrants(allOrgIds);
      toast.info('Viewing all organizations');
      setCurrentView('dashboard');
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
      setCurrentView('dashboard');
    }
  }, [userOrgs, organizationProfile?.id, fetchSavedGrants]);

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

  // Guard effect: correct unauthorized/impossible currentView state after render.
  // Moving these setCurrentView calls out of renderContent prevents state mutations
  // during render, which React warns about and can cause infinite render loops.
  const orgScopedViews: View[] = ['search', 'saved-grants', 'settings', 'org-projects', 'org-team'];
  useEffect(() => {
    if (!userProfile) return;
    if (currentView.startsWith('admin-') && userProfile.platform_role !== 'platform_admin') {
      setCurrentView('dashboard');
    }
  }, [currentView, userProfile]);

  useEffect(() => {
    if (!organizationProfile && orgScopedViews.includes(currentView)) {
      setCurrentView('dashboard');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentView, organizationProfile]);

  const renderContent = () => {
    if (!userProfile) return null;

    // On the render cycle where the guard effects above fire, fall back to
    // Dashboard while the state update propagates — avoids a null/blank frame.
    if (currentView.startsWith('admin-') && userProfile.platform_role !== 'platform_admin') {
      return null;
    }
    if (orgScopedViews.includes(currentView) && !organizationProfile) {
      return null;
    }

    switch (currentView) {
      // Core user views
      case 'dashboard':
        return (
          <Dashboard
            profile={organizationProfile}
            userProfile={userProfile}
            userOrgs={userOrgs}
            activeOrgId={activeOrgId}
            savedGrantIds={savedGrantIds}
            savedCountByOrg={savedCountByOrg}
            orgStatsMap={orgStatsMap}
            onToggleSave={handleToggleSaveGrant}
            onSetActiveOrg={handleSetActiveOrg}
            setCurrentView={setCurrentView}
          />
        );
      case 'search':
        return <Search profile={organizationProfile!} savedGrantIds={savedGrantIds} onToggleSave={handleToggleSaveGrant} />;
      case 'saved-grants':
        return <SavedGrants savedGrantIds={savedGrantIds} onToggleSave={handleToggleSaveGrant} />;
      case 'settings':
        return <Settings initialProfile={organizationProfile!} onSave={handleSaveProfile} />;
      case 'user-profile':
        return <UserProfilePage initialProfile={userProfile} onSave={handleSaveUserProfile} />;

      // Org admin views
      case 'org-projects':
        return <ProjectList organizationId={organizationProfile!.id!} userRole={orgMemberRole} userId={session?.user?.id ?? ''} />;
      case 'org-team':
        return <TeamManagement organizationId={organizationProfile!.id!} currentUserRole={orgMemberRole} currentUserId={session?.user?.id ?? ''} />;

      // Platform admin views (stubs wrapped in AdminLayout)
      case 'admin-organizations':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminOrganizations /></AdminLayout>;
      case 'admin-users':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminUsers currentUserId={session?.user?.id ?? ''} /></AdminLayout>;
      case 'admin-grants':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminGrants /></AdminLayout>;
      case 'admin-funders':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminFunders /></AdminLayout>;
      case 'admin-compliance':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminCompliance /></AdminLayout>;
      case 'admin-ingestion':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminIngestion /></AdminLayout>;
      case 'admin-ai-config':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminAIConfig currentUserId={session?.user?.id ?? ''} /></AdminLayout>;
      case 'admin-audit-log':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminAuditLog /></AdminLayout>;

      default:
        return (
          <Dashboard
            profile={organizationProfile}
            userProfile={userProfile}
            userOrgs={userOrgs}
            activeOrgId={activeOrgId}
            savedGrantIds={savedGrantIds}
            savedCountByOrg={savedCountByOrg}
            orgStatsMap={orgStatsMap}
            onToggleSave={handleToggleSaveGrant}
            onSetActiveOrg={handleSetActiveOrg}
            setCurrentView={setCurrentView}
          />
        );
    }
  };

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

  if (session && !organizationProfile) {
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

  return (
    <>
      <Toaster richColors position="top-right" duration={5000} />
      <div className="h-screen flex flex-col bg-background">
        <Header
          profile={organizationProfile!}
          userProfile={userProfile}
          setCurrentView={setCurrentView}
          onMenuToggle={() => setIsSidebarOpen(!isSidebarOpen)}
          platformRole={userProfile.platform_role}
        />
        <div className="flex-1 flex overflow-hidden">
          <Sidebar
            currentView={currentView}
            setCurrentView={setCurrentView}
            isOpen={isSidebarOpen}
            onClose={() => setIsSidebarOpen(false)}
            platformRole={userProfile.platform_role}
            orgMemberRole={orgMemberRole}
            userOrgs={userOrgs}
            activeOrgId={activeOrgId}
            onSetActiveOrg={handleSetActiveOrg}
          />
          <main className="flex-1 overflow-y-auto">
            {renderContent()}
          </main>
        </div>
      </div>
    </>
  );
}
