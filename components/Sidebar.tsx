import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  DashboardIcon, SearchIcon, BookmarkIcon, SettingsIcon, XIcon,
  FolderIcon, UsersIcon, OfficeBuildingIcon, ShieldIcon,
  DatabaseIcon, ClipboardListIcon,
} from './icons';
import OrgSwitcher from './OrgSwitcher';
import { useAppContext } from '../context/AppContext';
import { useOrgContext } from '../context/OrgContext';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const SidebarNavLink: React.FC<{
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
}> = ({ icon, label, isActive, onClick }) => {
  return (
    <button
      onClick={onClick}
      className={`flex items-center w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
        isActive
          ? 'bg-primary/10 text-primary'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      {icon}
      <span className="ml-3">{label}</span>
    </button>
  );
};

const SectionLabel: React.FC<{ label: string }> = ({ label }) => (
  <div className="pt-5 pb-1.5 px-3">
    <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</p>
  </div>
);

const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { userProfile } = useAppContext();
  const { userOrgs, activeOrgId, orgMemberRole, handleSetActiveOrg: onSetActiveOrg } = useOrgContext();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const platformRole = userProfile?.platform_role ?? 'user';

  const handleNavClick = (path: string) => {
    navigate(path);
    onClose(); // Close sidebar on mobile after navigation
  };

  const isActive = (path: string) =>
    pathname === path || pathname.startsWith(path + '/');

  // Only show org-scoped nav when drilled into an org
  const isOrgScoped = activeOrgId !== null;

  // --- Org-scoped core nav items (only visible when drilled into an org) ---
  const orgScopedItems: { path: string; label: string; icon: React.ReactNode }[] = [
    { path: '/search', label: 'Search Grants', icon: <SearchIcon className="w-5 h-5" /> },
    { path: '/saved', label: 'Saved Grants', icon: <BookmarkIcon className="w-5 h-5" /> },
    { path: '/settings', label: 'Organization Profile', icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  // --- Org management items (admin + editor, org-scoped only) ---
  const showOrgManagement = isOrgScoped && (orgMemberRole === 'admin' || orgMemberRole === 'editor');
  const orgItems: { path: string; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { path: '/org/projects', label: 'Projects', icon: <FolderIcon className="w-5 h-5" /> },
    { path: '/org/team', label: 'Team Members', icon: <UsersIcon className="w-5 h-5" />, adminOnly: true },
  ];

  // --- Platform admin items (always visible regardless of org context) ---
  const showAdminPanel = platformRole === 'platform_admin';
  const adminItems: { path: string; label: string; icon: React.ReactNode }[] = [
    { path: '/admin/organizations', label: 'Organizations', icon: <OfficeBuildingIcon className="w-5 h-5" /> },
    { path: '/admin/users', label: 'Users', icon: <UsersIcon className="w-5 h-5" /> },
    { path: '/admin/grants', label: 'Grants', icon: <SearchIcon className="w-5 h-5" /> },
    { path: '/admin/funders', label: 'Funders', icon: <OfficeBuildingIcon className="w-5 h-5" /> },
    { path: '/admin/compliance', label: 'Compliance', icon: <ShieldIcon className="w-5 h-5" /> },
    { path: '/admin/ingestion', label: 'Ingestion', icon: <DatabaseIcon className="w-5 h-5" /> },
    { path: '/admin/audit-log', label: 'Audit Log', icon: <ClipboardListIcon className="w-5 h-5" /> },
  ];

  return (
    <>
      {/* Mobile Overlay */}
      <div
        className={`fixed inset-0 bg-black bg-opacity-30 z-30 md:hidden transition-opacity ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      ></div>

      {/* Sidebar */}
      <aside className={`
        fixed md:relative md:translate-x-0
        inset-y-0 left-0 z-40
        w-64 bg-white border-r border-slate-200
        flex-shrink-0 flex flex-col
        transition-transform duration-300 ease-in-out
        ${isOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        {/* Mobile close button */}
        <div className="flex items-center justify-between p-4 border-b border-slate-200 md:hidden">
          <h2 className="font-semibold text-primary">Menu</h2>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-slate-100">
            <XIcon className="w-6 h-6 text-slate-500"/>
          </button>
        </div>

        {/* Org Switcher — always at top of sidebar */}
        <OrgSwitcher
          userOrgs={userOrgs}
          activeOrgId={activeOrgId}
          onSelect={(orgId) => {
            onSetActiveOrg(orgId);
            onClose();
          }}
          platformRole={platformRole}
        />

        <div className="h-px bg-slate-100 mx-3" />

        <nav className="flex-1 p-4 space-y-0.5 overflow-y-auto">
          {/* Dashboard — always visible */}
          <SidebarNavLink
            icon={<DashboardIcon className="w-5 h-5" />}
            label="Dashboard"
            isActive={isActive('/dashboard')}
            onClick={() => handleNavClick('/dashboard')}
          />

          {/* Org-scoped items — only visible when drilled into an org */}
          {isOrgScoped && (
            <>
              {orgScopedItems.map(item => (
                <SidebarNavLink
                  key={item.path}
                  icon={item.icon}
                  label={item.label}
                  isActive={isActive(item.path)}
                  onClick={() => handleNavClick(item.path)}
                />
              ))}
            </>
          )}

          {/* Org Management */}
          {showOrgManagement && (
            <>
              <SectionLabel label="Org Management" />
              {orgItems
                .filter(item => !item.adminOnly || orgMemberRole === 'admin')
                .map(item => (
                  <SidebarNavLink
                    key={item.path}
                    icon={item.icon}
                    label={item.label}
                    isActive={isActive(item.path)}
                    onClick={() => handleNavClick(item.path)}
                  />
                ))}
            </>
          )}

          {/* Platform Admin */}
          {showAdminPanel && (
            <>
              <SectionLabel label="Admin Panel" />
              {adminItems.map(item => (
                <SidebarNavLink
                  key={item.path}
                  icon={item.icon}
                  label={item.label}
                  isActive={isActive(item.path)}
                  onClick={() => handleNavClick(item.path)}
                />
              ))}
            </>
          )}
        </nav>
      </aside>
    </>
  );
};

export default Sidebar;
