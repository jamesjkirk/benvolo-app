import React from 'react';
import type { View } from '../types';
import { DashboardIcon, SearchIcon, BookmarkIcon, SettingsIcon, XIcon } from './icons';

interface SidebarProps {
  currentView: View;
  setCurrentView: (view: View) => void;
  isOpen: boolean;
  onClose: () => void;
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

const Sidebar: React.FC<SidebarProps> = ({ currentView, setCurrentView, isOpen, onClose }) => {

  const handleNavClick = (view: View) => {
    setCurrentView(view);
    onClose(); // Close sidebar on mobile after navigation
  }

  const navItems: { view: View; label: string; icon: React.ReactNode }[] = [
    { view: 'dashboard', label: 'Dashboard', icon: <DashboardIcon className="w-5 h-5" /> },
    { view: 'search', label: 'Search Grants', icon: <SearchIcon className="w-5 h-5" /> },
    { view: 'saved-grants', label: 'Saved Grants', icon: <BookmarkIcon className="w-5 h-5" /> },
    { view: 'settings', label: 'Organization Profile', icon: <SettingsIcon className="w-5 h-5" /> },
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
        <nav className="flex-1 p-4 space-y-1.5">
          {navItems.map(item => (
            <NavLink
              key={item.view}
              icon={item.icon}
              label={item.label}
              isActive={currentView === item.view}
              onClick={() => handleNavClick(item.view)}
            />
          ))}
        </nav>
      </aside>
    </>
  );
};

export default Sidebar;
