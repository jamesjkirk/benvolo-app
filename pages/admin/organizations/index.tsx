import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { toast } from 'sonner';
import type { OrganizationProfile, OrganizationMember } from '../../../types';
import { ORG_TYPE_OPTIONS, ORG_MEMBER_ROLES, baseInputStyles } from '../../../data/constants';
import Badge from '../../../components/ui/Badge';
import ScrollTable from '../../../components/ui/ScrollTable';
import ConfirmModal from '../../../components/ui/ConfirmModal';
import { PlusIcon, PencilIcon, TrashIcon, XIcon } from '../../../components/icons';

// Auth header helper — mirrors AdminUsers pattern.
// Org member mutations go through the Express admin API (service role) so they
// bypass RLS. A platform_admin may not be a member of every org, so the anon
// Supabase client would be blocked by org-scoped INSERT/UPDATE policies.
const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
  };
};

// ─── Types ────────────────────────────────────────────────────────────────────

interface OrgRow extends OrganizationProfile {
  id: string;
  name: string;
  _member_count?: number;
}

interface OrgFormData {
  name: string;
  mission_statement: string;
  activities: string;
  org_type: OrganizationProfile['org_type'];
  annual_income: string;
  emphasize_keywords: string;
  enable_federal_compliance: boolean;
  custom_ai_instructions: string;
}

const emptyForm = (): OrgFormData => ({
  name: '',
  mission_statement: '',
  activities: '',
  org_type: 'non-profit',
  annual_income: '',
  emphasize_keywords: '',
  enable_federal_compliance: false,
  custom_ai_instructions: '',
});

// ─── Slide-over panel for Org Detail ─────────────────────────────────────────

interface OrgDetailProps {
  org: OrgRow;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}

const OrgDetail: React.FC<OrgDetailProps> = ({ org, onClose, onSaved, onDeleted }) => {
  const [form, setForm] = useState<OrgFormData>({
    name: org.name ?? '',
    mission_statement: org.mission_statement ?? '',
    activities: org.activities ?? '',
    org_type: org.org_type ?? 'non-profit',
    annual_income: org.annual_income != null ? String(org.annual_income) : '',
    emphasize_keywords: Array.isArray(org.emphasize_keywords) ? org.emphasize_keywords.join(', ') : (org.emphasize_keywords ?? ''),
    enable_federal_compliance: org.enable_federal_compliance ?? false,
    custom_ai_instructions: (org as any).custom_ai_instructions ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Members sub-section
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<'admin' | 'editor' | 'viewer'>('viewer');
  const [addingMember, setAddingMember] = useState(false);

  const fetchMembers = useCallback(async () => {
    setMembersLoading(true);
    const { data, error } = await supabase
      .from('organization_members')
      .select('*, profiles(full_name, email)')
      .eq('organization_id', org.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });
    if (!error) setMembers((data as OrganizationMember[]) ?? []);
    setMembersLoading(false);
  }, [org.id]);

  useEffect(() => { fetchMembers(); }, [fetchMembers]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const { error } = await supabase
      .from('organizations')
      .update({
        name: form.name,
        mission_statement: form.mission_statement,
        activities: form.activities,
        org_type: form.org_type,
        annual_income: form.annual_income ? Number(form.annual_income) : null,
        emphasize_keywords: form.emphasize_keywords.split(',').map(k => k.trim()).filter(Boolean),
        enable_federal_compliance: form.enable_federal_compliance,
        custom_ai_instructions: form.custom_ai_instructions,
        updated_at: new Date().toISOString(),
      })
      .eq('id', org.id);
    if (error) {
      toast.error('Failed to save organization.');
    } else {
      toast.success('Organization saved.');
      onSaved();
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    const { error } = await supabase
      .from('organizations')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', org.id);
    if (error) {
      toast.error('Failed to archive organization.');
    } else {
      toast.success('Organization archived.');
      onDeleted();
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addEmail.trim()) return;
    setAddingMember(true);
    try {
      // Look up user by email first (read is allowed via RLS)
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('email', addEmail.trim().toLowerCase())
        .is('deleted_at', null)
        .single();
      if (profileError || !profile) {
        toast.error(`No account found for "${addEmail}".`);
        return;
      }
      if (members.find(m => m.user_id === profile.id)) {
        toast.error('This user is already a member.');
        return;
      }
      // Insert via admin API (service role) — bypasses RLS which would block
      // a platform_admin who isn't already a member of this org.
      const resp = await fetch(`/api/admin/users/${profile.id}/orgs`, {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ organization_id: org.id, role: addRole }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to add member.');
      }
      toast.success(`${profile.full_name || profile.email} added.`);
      setAddEmail('');
      fetchMembers();
    } catch (err: any) {
      toast.error(err.message || 'Failed to add member.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    // Find the user_id for this member row so we can call the admin API
    const member = members.find(m => m.id === memberId);
    if (!member) return;
    try {
      const resp = await fetch(`/api/admin/users/${member.user_id}/orgs/${org.id}`, {
        method: 'DELETE',
        headers: await getAuthHeaders(),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to remove member.');
      }
      toast.success('Member removed.');
      fetchMembers();
    } catch (err: any) {
      toast.error(err.message || 'Failed to remove member.');
    }
  };

  const handleChangeRole = async (memberId: string, newRole: string) => {
    const { error } = await supabase
      .from('organization_members')
      .update({ role: newRole })
      .eq('id', memberId);
    if (error) {
      toast.error('Failed to update role.');
    } else {
      fetchMembers();
    }
  };

  const set = (field: keyof OrgFormData) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [field]: e.target.value }));

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} />

      {/* Panel */}
      <div className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <h2 className="text-lg font-semibold text-slate-900 truncate">{org.name}</h2>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition-colors">
            <XIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8">

          {/* ── Org Profile Form ── */}
          <section>
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wider mb-4">Profile</h3>
            <form id="org-form" onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Name *</label>
                <input required value={form.name} onChange={set('name')} className={baseInputStyles} />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Org Type</label>
                <select value={form.org_type} onChange={set('org_type')} className={baseInputStyles}>
                  {ORG_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Mission Statement</label>
                <textarea rows={3} value={form.mission_statement} onChange={set('mission_statement')} className={baseInputStyles} />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Activities</label>
                <textarea rows={3} value={form.activities} onChange={set('activities')} className={baseInputStyles} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Annual Income ($)</label>
                  <input type="number" value={form.annual_income} onChange={set('annual_income')} className={baseInputStyles} placeholder="500000" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Emphasize Keywords</label>
                  <input value={form.emphasize_keywords} onChange={set('emphasize_keywords')} className={baseInputStyles} placeholder="education, rural, youth" />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="fed-compliance"
                  checked={form.enable_federal_compliance}
                  onChange={e => setForm(f => ({ ...f, enable_federal_compliance: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
                />
                <label htmlFor="fed-compliance" className="text-sm text-slate-700">Enable federal compliance guardrails</label>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Custom AI Instructions
                  <span className="ml-2 text-xs font-normal text-slate-500">Appended to platform prompts for this org</span>
                </label>
                <textarea
                  rows={3}
                  value={form.custom_ai_instructions}
                  onChange={set('custom_ai_instructions')}
                  className={baseInputStyles}
                  placeholder="e.g. Always emphasize our rural service area. We never apply for grants over $500k."
                />
              </div>
            </form>
          </section>

          {/* ── Members ── */}
          <section>
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wider mb-4">Members</h3>
            <form onSubmit={handleAddMember} className="space-y-2 mb-1">
              <input
                type="email"
                required
                value={addEmail}
                onChange={e => setAddEmail(e.target.value)}
                placeholder="colleague@example.com"
                className={`${baseInputStyles} w-full`}
              />
              <div className="flex gap-2">
                <select value={addRole} onChange={e => setAddRole(e.target.value as typeof addRole)} className={`${baseInputStyles} flex-1`}>
                  {ORG_MEMBER_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                <button
                  type="submit"
                  disabled={addingMember}
                  className="px-4 py-2 text-sm font-medium text-white bg-primary rounded-md hover:bg-primary-hover transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {addingMember ? 'Adding…' : 'Add Member'}
                </button>
              </div>
            </form>
            <p className="text-xs text-slate-500 mb-4">The user must already have a Benvolo account.</p>

            {membersLoading ? (
              <p className="text-sm text-slate-400">Loading members…</p>
            ) : members.length === 0 ? (
              <p className="text-sm text-slate-400">No members yet.</p>
            ) : (
              <div className="space-y-2">
                {members.map(m => (
                  <div key={m.id} className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-md border border-slate-200">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{m.profiles?.full_name || '—'}</p>
                      <p className="text-xs text-slate-500">{m.profiles?.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={m.role}
                        onChange={e => handleChangeRole(m.id, e.target.value)}
                        className="text-xs border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        {ORG_MEMBER_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                      </select>
                      <button
                        onClick={() => handleRemoveMember(m.id)}
                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                        title="Remove member"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ── Danger zone ── */}
          <section className="border border-red-200 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-red-700 mb-1">Danger Zone</h3>
            <p className="text-xs text-slate-500 mb-3">Archiving soft-deletes the org. It won't appear for users but data is preserved.</p>
            <button
              onClick={() => setConfirmDelete(true)}
              className="px-3 py-1.5 text-sm font-medium text-red-600 border border-red-300 rounded-md hover:bg-red-50 transition-colors"
            >
              Archive Organization
            </button>
          </section>
        </div>

        {/* Sticky footer */}
        <div className="border-t border-slate-200 px-6 py-4 bg-white flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors">
            Cancel
          </button>
          <button
            form="org-form"
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-primary rounded-md hover:bg-primary-hover transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>

      {confirmDelete && (
        <ConfirmModal
          title="Archive Organization"
          message={`Archive "${org.name}"? Users won't lose data but will lose access. This can be reversed in the DB.`}
          confirmLabel="Archive"
          confirmVariant="danger"
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
};

// ─── New Org Modal ─────────────────────────────────────────────────────────────

interface NewOrgModalProps {
  onClose: () => void;
  onCreated: () => void;
}

const NewOrgModal: React.FC<NewOrgModalProps> = ({ onClose, onCreated }) => {
  const [form, setForm] = useState<OrgFormData>(emptyForm());
  const [saving, setSaving] = useState(false);

  const set = (field: keyof OrgFormData) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const { error } = await supabase.from('organizations').insert({
      name: form.name,
      mission_statement: form.mission_statement,
      activities: form.activities,
      org_type: form.org_type,
      annual_income: form.annual_income ? Number(form.annual_income) : null,
      emphasize_keywords: form.emphasize_keywords.split(',').map(k => k.trim()).filter(Boolean),
      enable_federal_compliance: form.enable_federal_compliance,
      custom_ai_instructions: form.custom_ai_instructions,
    });
    if (error) {
      toast.error('Failed to create organization.');
    } else {
      toast.success(`"${form.name}" created.`);
      onCreated();
    }
    setSaving(false);
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="fixed inset-0 bg-black/40" onClick={onClose} />
        <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4 flex flex-col max-h-[90vh]">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h2 className="text-lg font-semibold text-slate-900">New Organization</h2>
            <button onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors">
              <XIcon className="w-5 h-5" />
            </button>
          </div>
          <form id="new-org-form" onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Name *</label>
              <input required value={form.name} onChange={set('name')} className={baseInputStyles} placeholder="Acme Foundation" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Org Type</label>
              <select value={form.org_type} onChange={set('org_type')} className={baseInputStyles}>
                {ORG_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Mission Statement</label>
              <textarea rows={3} value={form.mission_statement} onChange={set('mission_statement')} className={baseInputStyles} placeholder="We exist to…" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Activities</label>
              <textarea rows={2} value={form.activities} onChange={set('activities')} className={baseInputStyles} placeholder="We run programs that…" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Annual Income ($)</label>
                <input type="number" value={form.annual_income} onChange={set('annual_income')} className={baseInputStyles} placeholder="500000" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Emphasize Keywords</label>
                <input value={form.emphasize_keywords} onChange={set('emphasize_keywords')} className={baseInputStyles} placeholder="education, youth" />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="new-fed-compliance"
                checked={form.enable_federal_compliance}
                onChange={e => setForm(f => ({ ...f, enable_federal_compliance: e.target.checked }))}
                className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <label htmlFor="new-fed-compliance" className="text-sm text-slate-700">Enable federal compliance guardrails</label>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Custom AI Instructions</label>
              <textarea rows={2} value={form.custom_ai_instructions} onChange={set('custom_ai_instructions')} className={baseInputStyles} placeholder="e.g. We never apply for grants over $500k." />
            </div>
          </form>
          <div className="border-t border-slate-200 px-6 py-4 flex justify-end gap-3">
            <button onClick={onClose} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors">
              Cancel
            </button>
            <button
              form="new-org-form"
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-primary rounded-md hover:bg-primary-hover transition-colors disabled:opacity-60"
            >
              {saving ? 'Creating…' : 'Create Organization'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

// ─── Main Page ────────────────────────────────────────────────────────────────

const AdminOrganizations: React.FC = () => {
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selectedOrg, setSelectedOrg] = useState<OrgRow | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);

  const fetchOrgs = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('organizations')
      .select('*, organization_members(id)')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      toast.error('Failed to load organizations.');
    } else {
      const rows = (data ?? []).map((o: any) => ({
        ...o,
        _member_count: Array.isArray(o.organization_members)
          ? o.organization_members.length
          : 0,
      }));
      setOrgs(rows);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchOrgs(); }, [fetchOrgs]);

  const filtered = orgs.filter(o => {
    const matchSearch = !search ||
      o.name?.toLowerCase().includes(search.toLowerCase()) ||
      o.mission_statement?.toLowerCase().includes(search.toLowerCase());
    const matchType = typeFilter === 'all' || o.org_type === typeFilter;
    return matchSearch && matchType;
  });

  const orgTypeLabel = (type?: string) =>
    ORG_TYPE_OPTIONS.find(o => o.value === type)?.label ?? type ?? '—';

  const formatDate = (d?: string) =>
    d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Organizations</h1>
          <p className="text-sm text-slate-500 mt-0.5">{orgs.length} total on platform</p>
        </div>
        <button
          onClick={() => setShowNewModal(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-primary rounded-lg hover:bg-primary-hover transition-colors shadow-sm"
        >
          <PlusIcon className="w-4 h-4" />
          New Organization
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search name or mission…"
          className={`${baseInputStyles} flex-1`}
        />
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className={`${baseInputStyles} sm:w-56`}>
          <option value="all">All Types</option>
          {ORG_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {/* Table */}
      <ScrollTable>
        {loading ? (
          <div className="p-10 text-center text-slate-400">Loading organizations…</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-slate-400">No organizations found.</div>
        ) : (
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Name</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden md:table-cell">Type</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">Members</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden lg:table-cell">Created</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-slate-200">
              {filtered.map(org => (
                <tr
                  key={org.id}
                  className="hover:bg-slate-50 transition-colors cursor-pointer"
                  onClick={() => setSelectedOrg(org)}
                >
                  <td className="px-6 py-4">
                    <div className="text-sm font-medium text-slate-900">{org.name}</div>
                    {org.mission_statement && (
                      <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">{org.mission_statement}</div>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 hidden md:table-cell">
                    {orgTypeLabel(org.org_type)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 hidden sm:table-cell">
                    {org._member_count}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500 hidden lg:table-cell">
                    {formatDate(org.created_at)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right">
                    <button
                      onClick={e => { e.stopPropagation(); setSelectedOrg(org); }}
                      className="inline-flex items-center p-1.5 rounded-md text-slate-500 hover:text-primary hover:bg-primary/10 transition-colors"
                      title="Edit"
                    >
                      <PencilIcon className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ScrollTable>

      {/* Detail slide-over */}
      {selectedOrg && (
        <OrgDetail
          org={selectedOrg}
          onClose={() => setSelectedOrg(null)}
          onSaved={() => { fetchOrgs(); setSelectedOrg(null); }}
          onDeleted={() => { fetchOrgs(); setSelectedOrg(null); }}
        />
      )}

      {/* New org modal */}
      {showNewModal && (
        <NewOrgModal
          onClose={() => setShowNewModal(false)}
          onCreated={() => { fetchOrgs(); setShowNewModal(false); }}
        />
      )}
    </div>
  );
};

export default AdminOrganizations;
