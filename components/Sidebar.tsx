import React from 'react';
import type { View } from '../types';
import {
  DashboardIcon, SearchIcon, BookmarkIcon, SettingsIcon, XIcon,
  FolderIcon, UsersIcon, OfficeBuildingIcon, ShieldIcon,
  DatabaseIcon, ClipboardListIcon,
} from './icons';

interface SidebarProps {
  currentView: View;
  setCurrentView: (view: View) => void;
  isOpen: boolean;
  onClose: () => void;
  platformRole?: 'user' | 'platform_admin';
  orgMemberRole?: 'admin' | 'editor' | 'viewer' | null;
}

const NavLink: React.FC<{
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

const Sidebar: React.FC<SidebarProps> = ({
  currentView, setCurrentView, isOpen, onClose,
  platformRole = 'user', orgMemberRole,
}) => {

  const handleNavClick = (view: View) => {
    setCurrentView(view);
    onClose(); // Close sidebar on mobile after navigation
  };

  // --- Core nav items (always visible) ---
  const coreItems: { view: View; label: string; icon: React.ReactNode }[] = [
    { view: 'dashboard', label: 'Dashboard', icon: <DashboardIcon className="w-5 h-5" /> },
    { view: 'search', label: 'Search Grants', icon: <SearchIcon className="w-5 h-5" /> },
    { view: 'saved-grants', label: 'Saved Grants', icon: <BookmarkIcon className="w-5 h-5" /> },
    { view: 'settings', label: 'Organization Profile', icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  // --- Org management items (admin + editor) ---
  const showOrgManagement = orgMemberRole === 'admin' || orgMemberRole === 'editor';
  const orgItems: { view: View; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { view: 'org-projects', label: 'Projects', icon: <FolderIcon className="w-5 h-5" /> },
    { view: 'org-team', label: 'Team Members', icon: <UsersIcon className="w-5 h-5" />, adminOnly: true },
  ];

  // --- Platform admin items ---
  const showAdminPanel = platformRole === 'platform_admin';
  const adminItems: { view: View; label: string; icon: React.ReactNode }[] = [
    { view: 'admin-organizations', label: 'Organizations', icon: <OfficeBuildingIcon className="w-5 h-5" /> },
    { view: 'admin-users', label: 'Users', icon: <UsersIcon className="w-5 h-5" /> },
    { view: 'admin-grants', label: 'Grants', icon: <SearchIcon className="w-5 h-5" /> },
    { view: 'admin-funders', label: 'Funders', icon: <OfficeBuildingIcon className="w-5 h-5" /> },
    { view: 'admin-compliance', label: 'Compliance', icon: <ShieldIcon className="w-5 h-5" /> },
    { view: 'admin-ingestion', label: 'Ingestion', icon: <DatabaseIcon className="w-5 h-5" /> },
    { view: 'admin-audit-log', label: 'Audit Log', icon: <ClipboardListIcon className="w-5 h-5" /> },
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
        <div className="flex items-center justify-between p-4 border-b border-slate-200 md:hidden">
          <h2 className="font-semibold text-primary">Menu</h2>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-slate-100">
            <XIcon className="w-6 h-6 text-slate-500"/>
          </button>
        </div>
        <nav className="flex-1 p-4 space-y-0.5 overflow-y-auto">
          {/* Core */}
          {coreItems.map(item => (
            <NavLink
              key={item.view}
              icon={item.icon}
              label={item.label}
              isActive={currentView === item.view}
              onClick={() => handleNavClick(item.view)}
            />
          ))}

          {/* Org Management */}
          {showOrgManagement && (
            <>
              <SectionLabel label="Org Management" />
              {orgItems
                .filter(item => !item.adminOnly || orgMemberRole === 'admin')
                .map(item => (
                  <NavLink
                    key={item.view}
                    icon={item.icon}
                    label={item.label}
                    isActive={currentView === item.view}
                    onClick={() => handleNavClick(item.view)}
                  />
                ))}
            </>
          )}

          {/* Platform Admin */}
          {showAdminPanel && (
            <>
              <SectionLabel label="Admin Panel" />
              {adminItems.map(item => (
                <NavLink
                  key={item.view}
                  icon={item.icon}
                  label={item.label}
                  isActive={currentView === item.view}
                  onClick={() => handleNavClick(item.view)}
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
