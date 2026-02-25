import React from 'react';
import Badge from '../../../components/ui/Badge';

const AdminGrants: React.FC = () => (
  <div>
    <div className="flex items-center space-x-3 mb-2">
      <h1 className="text-2xl font-bold text-slate-900">Grants</h1>
      <Badge label="Coming Soon" variant="info" />
    </div>
    <p className="text-slate-600 mb-8">
      Review, edit, and curate the grant database. Manage ingested grants, fix data quality issues, and soft-delete duplicates.
    </p>
    <div className="bg-slate-50 border border-dashed border-slate-300 rounded-lg p-12 text-center text-slate-400">
      <p className="text-lg font-medium">Grant management UI will go here</p>
      <p className="text-sm mt-1">Schema and RLS policies are ready. This page will be built in a future sprint.</p>
    </div>
  </div>
);

export default AdminGrants;
