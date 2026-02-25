import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import type { OrgMembership } from '../types';
import { toast } from 'sonner';

// Chevron icon
const ChevronDownIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
  </svg>
);

// Checkmark icon
const CheckIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
  </svg>
);

// Grid icon for "All Organizations"
const GridIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round"
      d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"
    />
  </svg>
);

// Shield icon for Admin Panel
const ShieldIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round"
      d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
    />
  </svg>
);

// Plus icon for Create New Org
const PlusIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
  </svg>
);

// Generate a consistent color from org name for avatar
const ORG_COLORS = [
  'bg-blue-500', 'bg-emerald-500', 'bg-violet-500',
  'bg-amber-500', 'bg-rose-500', 'bg-cyan-500',
];

function getOrgColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return ORG_COLORS[Math.abs(hash) % ORG_COLORS.length];
}

function getOrgInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
};

interface OrgSwitcherProps {
  userOrgs: OrgMembership[];
  activeOrgId: string | null;
  onSelect: (orgId: string | null) => void;
  platformRole?: 'user' | 'platform_admin';
}

const OrgSwitcher: React.FC<OrgSwitcherProps> = ({
  userOrgs,
  activeOrgId,
  onSelect,
  platformRole,
}) => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeOrg = activeOrgId
    ? userOrgs.find(m => m.organization_id === activeOrgId)
    : null;

  const handleSelect = (orgId: string | null) => {
    onSelect(orgId);
    setIsOpen(false);
  };

  return (
    <div ref={ref} className="relative px-3 pt-3 pb-2">
      {/* Trigger button */}
      <button
        onClick={() => setIsOpen(prev => !prev)}
        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-slate-100 transition-colors group"
      >
        {activeOrg ? (
          <span className={`flex-shrink-0 w-7 h-7 rounded-md ${getOrgColor(activeOrg.organizations.name)} flex items-center justify-center text-white text-xs font-bold`}>
            {getOrgInitials(activeOrg.organizations.name)}
          </span>
        ) : (
          <span className="flex-shrink-0 w-7 h-7 rounded-md bg-slate-200 flex items-center justify-center">
            <GridIcon className="w-4 h-4 text-slate-500" />
          </span>
        )}
        <span className="flex-1 text-left text-sm font-semibold text-slate-800 truncate">
          {activeOrg ? activeOrg.organizations.name : 'All Organizations'}
        </span>
        <ChevronDownIcon className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Dropdown panel */}
      {isOpen && (
        <div className="absolute left-3 right-3 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
          {/* All Organizations option */}
          <button
            onClick={() => handleSelect(null)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-slate-50 transition-colors"
          >
            <span className="flex-shrink-0 w-7 h-7 rounded-md bg-slate-100 flex items-center justify-center">
              <GridIcon className="w-4 h-4 text-slate-500" />
            </span>
            <span className="flex-1 text-left text-sm font-medium text-slate-700">All Organizations</span>
            {!activeOrgId && <CheckIcon className="w-4 h-4 text-primary flex-shrink-0" />}
          </button>

          {userOrgs.length > 0 && <div className="h-px bg-slate-100 mx-2" />}

          {/* Org list */}
          {userOrgs.map(membership => {
            const { organization_id, role, organizations } = membership;
            const isActive = activeOrgId === organization_id;
            const color = getOrgColor(organizations.name);
            const initials = getOrgInitials(organizations.name);
            return (
              <button
                key={organization_id}
                onClick={() => handleSelect(organization_id)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-slate-50 transition-colors"
              >
                <span className={`flex-shrink-0 w-7 h-7 rounded-md ${color} flex items-center justify-center text-white text-xs font-bold`}>
                  {initials}
                </span>
                <span className="flex-1 text-left min-w-0">
                  <span className="block text-sm font-medium text-slate-800 truncate">{organizations.name}</span>
                  <span className="block text-xs text-slate-400">{ROLE_LABELS[role]}</span>
                </span>
                {isActive && <CheckIcon className="w-4 h-4 text-primary flex-shrink-0" />}
              </button>
            );
          })}

          <div className="h-px bg-slate-100 mx-2" />

          {/* Footer actions */}
          <div className="py-1">
            <button
              onClick={() => {
                setIsOpen(false);
                toast.info('Creating new organizations is coming soon.');
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 transition-colors text-slate-500"
            >
              <PlusIcon className="w-4 h-4 flex-shrink-0" />
              <span className="text-sm">Create New Organization</span>
            </button>

            {platformRole === 'platform_admin' && (
              <button
                onClick={() => {
                  setIsOpen(false);
                  navigate('/admin/organizations');
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 transition-colors text-violet-600"
              >
                <ShieldIcon className="w-4 h-4 flex-shrink-0" />
                <span className="text-sm font-medium">Admin Panel</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default OrgSwitcher;
