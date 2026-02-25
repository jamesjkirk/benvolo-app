import React from 'react';
import Badge from '../../../components/ui/Badge';

const AdminAuditLog: React.FC = () => (
  <div>
    <div className="flex items-center space-x-3 mb-2">
      <h1 className="text-2xl font-bold text-slate-900">Audit Log</h1>
      <Badge label="Coming Soon" variant="info" />
    </div>
    <p className="text-slate-600 mb-8">
      View a timeline of all platform changes. Track who updated what and when using per-table <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">updated_at</code> / <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">updated_by</code> audit columns.
    </p>
    <div className="bg-slate-50 border border-dashed border-slate-300 rounded-lg p-12 text-center text-slate-400">
      <p className="text-lg font-medium">Audit log viewer will go here</p>
      <p className="text-sm mt-1">Audit columns are tracked per-table. A cross-table audit view will be built in a future sprint.</p>
    </div>
  </div>
);

export default AdminAuditLog;
