import React from 'react';
import type { View } from '../../types';
import { useAppContext } from '../../context/AppContext';

interface AdminLayoutProps {
  children: React.ReactNode;
}

const tabs: { view: View; label: string }[] = [
  { view: 'admin-organizations', label: 'Organizations' },
  { view: 'admin-users', label: 'Users' },
  { view: 'admin-grants', label: 'Grants' },
  { view: 'admin-funders', label: 'Funders' },
  { view: 'admin-compliance', label: 'Compliance' },
  { view: 'admin-ingestion', label: 'Ingestion' },
  { view: 'admin-ai-config', label: 'AI Config' },
  { view: 'admin-audit-log', label: 'Audit Log' },
];

const AdminLayout: React.FC<AdminLayoutProps> = ({ children }) => {
  const { currentView, setCurrentView } = useAppContext();
  return (
    <div className="min-h-full">
      {/* Colored top border */}
      <div className="h-1 bg-gradient-to-r from-violet-500 to-purple-600" />

      {/* Tab bar */}
      <div className="bg-white border-b border-slate-200 px-6 overflow-x-auto">
        <nav className="flex space-x-1 -mb-px" aria-label="Admin tabs">
          {tabs.map(tab => {
            const isActive = currentView === tab.view;
            return (
              <button
                key={tab.view}
                onClick={() => setCurrentView(tab.view)}
                className={`whitespace-nowrap px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
                  isActive
                    ? 'border-violet-600 text-violet-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Page content */}
      <div className="p-6 md:p-10">
        {children}
      </div>
    </div>
  );
};

export default AdminLayout;
