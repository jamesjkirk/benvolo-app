import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from './lib/supabase';
import { Session } from '@supabase/supabase-js';
import { Toaster, toast } from 'sonner';

// Import types
import type { OrganizationProfile, UserProfile, View } from './types';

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

  // Data fetching logic
  const fetchData = useCallback(async () => {
    if (!session) return;
    setLoadingData(true);
    try {
      const { data: userProfileData, error: userProfileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single();

      if (userProfileError) throw userProfileError;
      setUserProfile(userProfileData);

      const orgId = userProfileData?.organization_id;
      if (orgId) {
        const { data: orgProfileData, error: orgProfileError } = await supabase
          .from('organizations')
          .select('*')
          .eq('id', orgId)
          .single();

        if (orgProfileError) throw orgProfileError;
        setOrganizationProfile(orgProfileData);

        const { data: savedGrantsData, error: savedGrantsError } = await supabase
          .from('pipeline_entries')
          .select('grant_id')
          .eq('organization_id', orgId)
          .eq('status', 'saved');

        if (savedGrantsError) throw savedGrantsError;
        setSavedGrantIds(savedGrantsData.map(item => item.grant_id));

        // Fetch current user's org membership role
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
    } catch (error: any) {
      toast.error(error.message || 'Failed to load user data.');
    } finally {
      setLoadingData(false);
    }
  }, [session]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
    if (!organizationProfile?.id) return;

    const isSaved = savedGrantIds.includes(grantId);

    if (isSaved) {
      setSavedGrantIds(prev => prev.filter(id => id !== grantId));
      const { error } = await supabase
        .from('pipeline_entries')
        .delete()
        .eq('organization_id', organizationProfile.id)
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
          { organization_id: organizationProfile.id, grant_id: grantId, status: 'saved' },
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

  const renderContent = () => {
    if (!organizationProfile || !userProfile) {
        return null;
    }

    // Guard: platform admin views require platform_admin role
    const isAdminView = currentView.startsWith('admin-');
    if (isAdminView && userProfile.platform_role !== 'platform_admin') {
      setCurrentView('dashboard');
      return null;
    }

    switch (currentView) {
      // Core user views
      case 'dashboard':
        return <Dashboard profile={organizationProfile} savedGrantIds={savedGrantIds} onToggleSave={handleToggleSaveGrant} />;
      case 'search':
        return <Search profile={organizationProfile} savedGrantIds={savedGrantIds} onToggleSave={handleToggleSaveGrant} />;
      case 'saved-grants':
        return <SavedGrants savedGrantIds={savedGrantIds} onToggleSave={handleToggleSaveGrant} />;
      case 'settings':
        return <Settings initialProfile={organizationProfile} onSave={handleSaveProfile} />;
      case 'user-profile':
        return <UserProfilePage initialProfile={userProfile} onSave={handleSaveUserProfile} />;

      // Org admin views
      case 'org-projects':
        return <ProjectList organizationId={organizationProfile.id!} userRole={orgMemberRole} userId={session?.user?.id ?? ''} />;
      case 'org-team':
        return <TeamManagement organizationId={organizationProfile.id!} currentUserRole={orgMemberRole} currentUserId={session?.user?.id ?? ''} />;

      // Platform admin views (stubs wrapped in AdminLayout)
      case 'admin-organizations':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminOrganizations /></AdminLayout>;
      case 'admin-users':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminUsers /></AdminLayout>;
      case 'admin-grants':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminGrants /></AdminLayout>;
      case 'admin-funders':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminFunders /></AdminLayout>;
      case 'admin-compliance':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminCompliance /></AdminLayout>;
      case 'admin-ingestion':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminIngestion /></AdminLayout>;
      case 'admin-audit-log':
        return <AdminLayout currentView={currentView} setCurrentView={setCurrentView}><AdminAuditLog /></AdminLayout>;

      default:
        return <Dashboard profile={organizationProfile} savedGrantIds={savedGrantIds} onToggleSave={handleToggleSaveGrant} />;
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

  if (!organizationProfile || !userProfile) {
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
          profile={organizationProfile}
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
          />
          <main className="flex-1 overflow-y-auto">
            {renderContent()}
          </main>
        </div>
      </div>
    </>
  );
}
