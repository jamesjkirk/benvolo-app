import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';

const tabs = [
  { path: '/admin/organizations', label: 'Organizations' },
  { path: '/admin/users', label: 'Users' },
  { path: '/admin/grants', label: 'Grants' },
  { path: '/admin/funders', label: 'Funders' },
  { path: '/admin/compliance', label: 'Compliance' },
  { path: '/admin/ingestion', label: 'Ingestion' },
  { path: '/admin/ai-config', label: 'AI Config' },
  { path: '/admin/audit-log', label: 'Audit Log' },
];

const AdminLayout: React.FC = () => {
  return (
    <div className="min-h-full">
      {/* Colored top border */}
      <div className="h-1 bg-gradient-to-r from-violet-500 to-purple-600" />

      {/* Tab bar */}
      <div className="bg-white border-b border-slate-200 px-6 overflow-x-auto">
        <nav className="flex space-x-1 -mb-px" aria-label="Admin tabs">
          {tabs.map(tab => (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={({ isActive }) =>
                `whitespace-nowrap px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
                  isActive
                    ? 'border-violet-600 text-violet-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Page content — renders the matched child route */}
      <div className="p-6 md:p-10">
        <Outlet />
      </div>
    </div>
  );
};

export default AdminLayout;
