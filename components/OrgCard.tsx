import React from 'react';

const ArrowRightIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
  </svg>
);

const ORG_COLORS = [
  'bg-blue-500', 'bg-emerald-500', 'bg-violet-500',
  'bg-amber-500', 'bg-rose-500', 'bg-cyan-500',
];

export function getOrgColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return ORG_COLORS[Math.abs(hash) % ORG_COLORS.length];
}

export function getOrgInitials(name: string): string {
  return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

const ROLE_LABELS: Record<string, string> = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' };
const ROLE_COLORS: Record<string, string> = {
  admin: 'bg-violet-100 text-violet-700',
  editor: 'bg-blue-100 text-blue-700',
  viewer: 'bg-slate-100 text-slate-600',
};

export interface OrgCardProps {
  organizationId: string;
  name: string;
  role: 'admin' | 'editor' | 'viewer';
  savedGrantCount: number;
  onView: (organizationId: string) => void;
}

const OrgCard: React.FC<OrgCardProps> = ({ organizationId, name, role, savedGrantCount, onView }) => {
  const color = getOrgColor(name);
  const initials = getOrgInitials(name);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 hover:shadow-md transition-shadow flex flex-col gap-4">
      {/* Header: avatar + name + role */}
      <div className="flex items-center gap-3">
        <span className={`w-10 h-10 rounded-lg ${color} flex items-center justify-center text-white font-bold text-sm flex-shrink-0`}>
          {initials}
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 truncate">{name}</p>
          <span className={`inline-block text-xs font-medium px-2 py-0.5 rounded-full mt-0.5 ${ROLE_COLORS[role]}`}>
            {ROLE_LABELS[role]}
          </span>
        </div>
      </div>

      {/* Footer: saved grants count + view button */}
      <div className="flex items-center justify-between text-sm text-slate-500 border-t border-slate-100 pt-3">
        <span>
          {savedGrantCount === 1 ? '1 saved grant' : `${savedGrantCount} saved grants`}
        </span>
        <button
          onClick={() => onView(organizationId)}
          className="flex items-center gap-1 text-primary font-medium hover:underline"
        >
          View <ArrowRightIcon className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default OrgCard;
