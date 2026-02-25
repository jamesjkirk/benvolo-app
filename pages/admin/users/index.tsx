import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { toast } from 'sonner';
import type { UserProfile } from '../../../types';
import { baseInputStyles } from '../../../data/constants';
import Badge from '../../../components/ui/Badge';
import ScrollTable from '../../../components/ui/ScrollTable';
import ConfirmModal from '../../../components/ui/ConfirmModal';
import { XIcon, ShieldIcon, TrashIcon } from '../../../components/icons';
import { useAppContext } from '../../../context/AppContext';

// ─── Auth helper (mirrors geminiService pattern) ──────────────────────────────

const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
  };
};

// ─── Types ────────────────────────────────────────────────────────────────────

interface UserRow extends UserProfile {
  created_at?: string;
  deleted_at?: string | null;
  _orgs?: { organization_id: string; role: string; organizations: { name: string } }[];
}

// ─── User Detail Slide-over ───────────────────────────────────────────────────

interface UserDetailProps {
  user: UserRow;
  currentUserId: string;
  onClose: () => void;
  onUpdated: () => void;
}

const UserDetail: React.FC<UserDetailProps> = ({ user, currentUserId, onClose, onUpdated }) => {
  const [platformRole, setPlatformRole] = useState<'user' | 'platform_admin'>(user.platform_role);
  const [saving, setSaving] = useState(false);
  const [confirmPromote, setConfirmPromote] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Local copy of org memberships so we can update it optimistically without
  // closing and re-opening the slide-over.
  const [localOrgs, setLocalOrgs] = useState(user._orgs ?? []);

  // Add-to-org form state
  const [allOrgs, setAllOrgs] = useState<{ id: string; name: string }[]>([]);
  const [orgsLoading, setOrgsLoading] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [addOrgRole, setAddOrgRole] = useState<'admin' | 'editor' | 'viewer'>('viewer');
  const [addingToOrg, setAddingToOrg] = useState(false);

  const isSelf = user.id === currentUserId;

  // Fetch all platform orgs for the dropdown (platform_admin can read via RLS)
  useEffect(() => {
    const loadOrgs = async () => {
      setOrgsLoading(true);
      const { data } = await supabase
        .from('organizations')
        .select('id, name')
        .is('deleted_at', null)
        .order('name');
      setAllOrgs(data ?? []);
      setOrgsLoading(false);
    };
    loadOrgs();
  }, []);

  const handleAddToOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setAddingToOrg(true);
    try {
      const resp = await fetch(`/api/admin/users/${user.id}/orgs`, {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ organization_id: selectedOrgId, role: addOrgRole }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to add to organization.');
      }
      const orgName = allOrgs.find(o => o.id === selectedOrgId)?.name ?? 'organization';
      toast.success(`Added to ${orgName} as ${addOrgRole}.`);
      // Optimistic update — add to local list without closing the panel
      setLocalOrgs(prev => [
        ...prev,
        { organization_id: selectedOrgId, role: addOrgRole, organizations: { name: orgName } },
      ]);
      setSelectedOrgId('');
      onUpdated();
    } catch (e: any) {
      toast.error(e.message || 'Failed to add to organization.');
    } finally {
      setAddingToOrg(false);
    }
  };

  const handleRemoveFromOrg = async (orgId: string, orgName: string) => {
    try {
      const resp = await fetch(`/api/admin/users/${user.id}/orgs/${orgId}`, {
        method: 'DELETE',
        headers: await getAuthHeaders(),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to remove from organization.');
      }
      toast.success(`Removed from ${orgName}.`);
      setLocalOrgs(prev => prev.filter(m => m.organization_id !== orgId));
      onUpdated();
    } catch (e: any) {
      toast.error(e.message || 'Failed to remove from organization.');
    }
  };

  const handleRoleChange = async (newRole: 'user' | 'platform_admin') => {
    setSaving(true);
    try {
      const resp = await fetch(`/api/admin/users/${user.id}/role`, {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ platform_role: newRole }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update platform role.');
      }
      setPlatformRole(newRole);
      toast.success(
        `${user.full_name || user.email} is now a ${newRole === 'platform_admin' ? 'Platform Admin' : 'standard user'}.`
      );
      onUpdated();
    } catch (e: any) {
      toast.error(e.message || 'Failed to update platform role.');
    } finally {
      setSaving(false);
      setConfirmPromote(false);
    }
  };

  const handleSoftDelete = async () => {
    try {
      const resp = await fetch(`/api/admin/users/${user.id}/deactivate`, {
        method: 'PATCH',
        headers: await getAuthHeaders(),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to deactivate user.');
      }
      toast.success(`${user.full_name || user.email} deactivated.`);
      onUpdated();
      onClose();
    } catch (e: any) {
      toast.error(e.message || 'Failed to deactivate user.');
    } finally {
      setConfirmDelete(false);
    }
  };

  const formatDate = (d?: string) =>
    d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

  const roleVariant = (role: string) =>
    role === 'admin' ? 'info' as const : role === 'editor' ? 'success' as const : 'neutral' as const;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} />
      <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{user.full_name || 'Unnamed User'}</h2>
            <p className="text-sm text-slate-500">{user.email}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition-colors">
            <XIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-8">

          {/* ── Profile info ── */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wider">Profile</h3>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-slate-500 text-xs mb-0.5">Job Title</p>
                <p className="text-slate-800">{user.job_title || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500 text-xs mb-0.5">Joined</p>
                <p className="text-slate-800">{formatDate(user.created_at)}</p>
              </div>
            </div>
          </section>

          {/* ── Platform Role ── */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wider">Platform Role</h3>
            <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="flex items-center gap-2">
                <ShieldIcon className="w-5 h-5 text-violet-500" />
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    {platformRole === 'platform_admin' ? 'Platform Admin' : 'Standard User'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {platformRole === 'platform_admin'
                      ? 'Full access to admin panel and all org data'
                      : 'Normal org-scoped access only'}
                  </p>
                </div>
              </div>
              {!isSelf && (
                <button
                  disabled={saving}
                  onClick={() => {
                    if (platformRole === 'user') {
                      setConfirmPromote(true);
                    } else {
                      handleRoleChange('user');
                    }
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-50 ${
                    platformRole === 'platform_admin'
                      ? 'text-slate-600 border-slate-300 hover:bg-slate-100'
                      : 'text-violet-700 border-violet-300 hover:bg-violet-50'
                  }`}
                >
                  {platformRole === 'platform_admin' ? 'Revoke Admin' : 'Make Admin'}
                </button>
              )}
              {isSelf && (
                <span className="text-xs text-slate-400 italic">That's you</span>
              )}
            </div>
          </section>

          {/* ── Org Memberships ── */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wider">Organization Memberships</h3>
            {localOrgs.length === 0 ? (
              <p className="text-sm text-slate-400">Not a member of any organization.</p>
            ) : (
              <div className="space-y-2">
                {localOrgs.map(m => (
                  <div key={m.organization_id} className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded-md">
                    <div>
                      <p className="text-sm text-slate-800">{m.organizations?.name ?? m.organization_id}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge label={m.role} variant={roleVariant(m.role)} />
                      <button
                        onClick={() => handleRemoveFromOrg(m.organization_id, m.organizations?.name ?? 'org')}
                        className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="Remove from org"
                      >
                        <XIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ── Add to Organization ── */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wider">Add to Organization</h3>
            {orgsLoading ? (
              <p className="text-sm text-slate-400">Loading organizations…</p>
            ) : (
              <form onSubmit={handleAddToOrg} className="space-y-2">
                <select
                  value={selectedOrgId}
                  onChange={e => setSelectedOrgId(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-primary bg-white"
                >
                  <option value="">Select an organization…</option>
                  {allOrgs
                    .filter(o => !localOrgs.find(m => m.organization_id === o.id))
                    .map(o => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))
                  }
                </select>
                <div className="flex gap-2">
                  <select
                    value={addOrgRole}
                    onChange={e => setAddOrgRole(e.target.value as typeof addOrgRole)}
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-primary bg-white"
                  >
                    <option value="admin">Admin</option>
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    type="submit"
                    disabled={addingToOrg || !selectedOrgId}
                    className="px-4 py-2 text-sm font-medium text-white bg-primary rounded-md hover:bg-primary-hover transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {addingToOrg ? 'Adding…' : 'Add to Org'}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* ── Danger Zone ── */}
          {!isSelf && (
            <section className="border border-red-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-red-700 mb-1">Danger Zone</h3>
              <p className="text-xs text-slate-500 mb-3">Soft-deletes the user profile. Auth account remains; the user cannot log in to Benvolo.</p>
              <button
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-red-600 border border-red-300 rounded-md hover:bg-red-50 transition-colors"
              >
                <TrashIcon className="w-4 h-4" />
                Deactivate User
              </button>
            </section>
          )}
        </div>
      </div>

      {confirmPromote && (
        <ConfirmModal
          title="Grant Platform Admin Access"
          message={`This will give ${user.full_name || user.email} full access to the admin panel and all organization data on the platform. Are you sure?`}
          confirmLabel="Grant Admin Access"
          confirmVariant="primary"
          onConfirm={() => handleRoleChange('platform_admin')}
          onCancel={() => setConfirmPromote(false)}
        />
      )}

      {confirmDelete && (
        <ConfirmModal
          title="Deactivate User"
          message={`Deactivate ${user.full_name || user.email}? Their data is preserved but they'll lose access to Benvolo.`}
          confirmLabel="Deactivate"
          confirmVariant="danger"
          onConfirm={handleSoftDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
};

// ─── Main Page ────────────────────────────────────────────────────────────────

const AdminUsers: React.FC = () => {
  const { session } = useAppContext();
  const currentUserId = session?.user?.id ?? '';

  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'user' | 'platform_admin'>('all');
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/users', {
        headers: await getAuthHeaders(),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to load users.');
      }
      const data: UserRow[] = await resp.json();
      setUsers(data);
    } catch (e: any) {
      toast.error(e.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const filtered = users.filter(u => {
    const matchSearch = !search ||
      u.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      u.email?.toLowerCase().includes(search.toLowerCase());
    const matchRole = roleFilter === 'all' || u.platform_role === roleFilter;
    return matchSearch && matchRole;
  });

  const formatDate = (d?: string) =>
    d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Users</h1>
        <p className="text-sm text-slate-500 mt-0.5">{users.length} total users</p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search name or email…"
          className={`${baseInputStyles} flex-1`}
        />
        <select
          value={roleFilter}
          onChange={e => setRoleFilter(e.target.value as typeof roleFilter)}
          className={`${baseInputStyles} sm:w-48`}
        >
          <option value="all">All Roles</option>
          <option value="user">Standard Users</option>
          <option value="platform_admin">Platform Admins</option>
        </select>
      </div>

      {/* Table */}
      <ScrollTable>
        {loading ? (
          <div className="p-10 text-center text-slate-400">Loading users…</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-slate-400">No users found.</div>
        ) : (
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Name</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">Email</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Platform Role</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden md:table-cell">Orgs</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden lg:table-cell">Joined</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-slate-200">
              {filtered.map(user => (
                <tr
                  key={user.id}
                  className="hover:bg-slate-50 transition-colors cursor-pointer"
                  onClick={() => setSelectedUser(user)}
                >
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="text-sm font-medium text-slate-900">
                      {user.full_name || 'Unnamed'}
                      {user.id === currentUserId && (
                        <span className="ml-1.5 text-xs text-slate-400">(you)</span>
                      )}
                    </div>
                    {user.job_title && (
                      <div className="text-xs text-slate-500">{user.job_title}</div>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 hidden sm:table-cell">
                    {user.email}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {user.platform_role === 'platform_admin' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-violet-100 text-violet-700">
                        <ShieldIcon className="w-3 h-3" />
                        Admin
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">User</span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 hidden md:table-cell">
                    {user._orgs?.length ?? 0}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500 hidden lg:table-cell">
                    {formatDate(user.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ScrollTable>

      {/* User detail slide-over */}
      {selectedUser && (
        <UserDetail
          user={selectedUser}
          currentUserId={currentUserId}
          onClose={() => setSelectedUser(null)}
          onUpdated={() => {
            // Refresh the list in the background; keep the panel open so the
            // admin can see the updated state (e.g. new org membership, role change).
            fetchUsers();
          }}
        />
      )}
    </div>
  );
};

export default AdminUsers;
