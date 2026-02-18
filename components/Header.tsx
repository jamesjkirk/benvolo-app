import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import type { OrganizationProfile, UserProfile } from '../types';
import type { View } from '../types';
import { BenvoloLogo, SettingsIcon, ChevronDownIcon, MenuIcon, UserIcon, ShieldIcon } from './icons';

interface HeaderProps {
  profile: OrganizationProfile;
  userProfile?: UserProfile;
  setCurrentView: (view: View) => void;
  onMenuToggle: () => void;
  platformRole?: 'user' | 'platform_admin';
}

const Header: React.FC<HeaderProps> = ({ profile, userProfile, setCurrentView, onMenuToggle, platformRole }) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleNavClick = (view: View) => {
    setCurrentView(view);
    setDropdownOpen(false);
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setDropdownOpen(false);
  };

  const displayName = userProfile?.full_name || userProfile?.email || 'My Profile';
  const isPlatformAdmin = platformRole === 'platform_admin';

  return (
    <header className="bg-white border-b border-slate-200 shadow-sm z-30 relative">
      <div className="w-full mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Left side */}
          <div className="flex items-center">
            <button
              className="mr-4 md:hidden p-1 rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-100 focus:outline-none"
              onClick={onMenuToggle}
              aria-label="Open menu"
            >
              <MenuIcon className="h-6 w-6" />
            </button>
            <BenvoloLogo className="h-8 w-auto" />
            <h1 className="ml-2 text-xl font-bold text-primary">Benvolo</h1>
          </div>

          {/* Right side */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen(prev => !prev)}
              className="flex items-center space-x-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-full py-1 pl-1 pr-3 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-primary/50"
              aria-haspopup="true"
              aria-expanded={dropdownOpen}
            >
              <div className="bg-slate-200 rounded-full p-1.5">
                <UserIcon className="w-4 h-4 text-slate-600" />
              </div>
              <span className="text-sm font-medium text-slate-700 max-w-[150px] truncate">{displayName}</span>
              {isPlatformAdmin && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-violet-100 text-violet-700">
                  Admin
                </span>
              )}
              <ChevronDownIcon className={`w-4 h-4 text-slate-500 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {dropdownOpen && (
              <div
                className="origin-top-right absolute right-0 mt-2 w-56 rounded-md shadow-lg bg-white ring-1 ring-black ring-opacity-5 focus:outline-none z-10"
                role="menu"
                aria-orientation="vertical"
              >
                <div className="py-1" role="none">
                  <div className="px-4 py-3 border-b border-slate-100">
                    <p className="text-xs text-slate-500">Signed in as</p>
                    <p className="text-sm font-semibold text-slate-900 truncate">{userProfile?.email || 'user@example.com'}</p>
                  </div>
                  <button
                    onClick={() => handleNavClick('user-profile')}
                    className="w-full text-left flex items-center px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 transition-colors"
                    role="menuitem"
                  >
                    <UserIcon className="w-4 h-4 mr-3 text-slate-400" />
                    User Profile
                  </button>
                  <button
                    onClick={() => handleNavClick('settings')}
                    className="w-full text-left flex items-center px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 transition-colors"
                    role="menuitem"
                  >
                    <SettingsIcon className="w-4 h-4 mr-3 text-slate-400" />
                    Organization Profile
                  </button>

                  {/* Platform admin link */}
                  {isPlatformAdmin && (
                    <button
                      onClick={() => handleNavClick('admin-organizations')}
                      className="w-full text-left flex items-center px-4 py-2 text-sm text-violet-700 hover:bg-violet-50 transition-colors"
                      role="menuitem"
                    >
                      <ShieldIcon className="w-4 h-4 mr-3 text-violet-500" />
                      Admin Panel
                    </button>
                  )}

                  <div className="border-t border-slate-100 my-1"></div>
                  <button
                    onClick={handleSignOut}
                    className="w-full text-left flex items-center px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                    role="menuitem"
                  >
                    <svg className="w-4 h-4 mr-3 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"></path></svg>
                    Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
