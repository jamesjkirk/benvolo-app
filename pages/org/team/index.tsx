import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { toast } from 'sonner';
import type { OrganizationMember } from '../../../types';
import { ORG_MEMBER_ROLES, baseInputStyles } from '../../../data/constants';
import Badge from '../../../components/ui/Badge';
import ConfirmModal from '../../../components/ui/ConfirmModal';
import ScrollTable from '../../../components/ui/ScrollTable';
import { PlusIcon, TrashIcon } from '../../../components/icons';
import { useOrgContext } from '../../../context/OrgContext';
import { useAppContext } from '../../../context/AppContext';

const roleVariant = (role: string) => {
  switch (role) {
    case 'admin': return 'info' as const;
    case 'editor': return 'success' as const;
    case 'viewer': return 'neutral' as const;
    default: return 'neutral' as const;
  }
};

const TeamManagement: React.FC = () => {
  const { organizationProfile, orgMemberRole } = useOrgContext();
  const { session } = useAppContext();
  const organizationId = organizationProfile!.id!;
  const currentUserRole = orgMemberRole;
  const currentUserId = session?.user?.id ?? '';
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [removingMember, setRemovingMember] = useState<OrganizationMember | null>(null);

  // Add member form
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<'admin' | 'editor' | 'viewer'>('viewer');
  const [addLoading, setAddLoading] = useState(false);

  const isAdmin = currentUserRole === 'admin';

  const fetchMembers = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('organization_members')
      .select('*, profiles(full_name, email)')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });

    if (error) {
      toast.error('Failed to load team members.');
    } else {
      setMembers((data as OrganizationMember[]) ?? []);
    }
    setLoading(false);
  }, [organizationId]);

  useEffect(() => {
    fetchMembers();
  }, [fetchMembers]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addEmail.trim()) return;
    setAddLoading(true);

    try {
      // Look up user by email
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('email', addEmail.trim().toLowerCase())
        .is('deleted_at', null)
        .single();

      if (profileError || !profileData) {
        toast.error(`No account found for "${addEmail}". Ask them to sign up first, then add them here.`);
        setAddLoading(false);
        return;
      }

      // Check if already a member
      const existing = members.find(m => m.user_id === profileData.id);
      if (existing) {
        toast.error('This user is already a member of your organization.');
        setAddLoading(false);
        return;
      }

      // Insert into organization_members
      const { error: insertError } = await supabase
        .from('organization_members')
        .insert({
          organization_id: organizationId,
          user_id: profileData.id,
          role: addRole,
        });

      if (insertError) {
        toast.error('Failed to add team member.');
      } else {
        toast.success(`${profileData.full_name || profileData.email} added as ${addRole}.`);
        setAddEmail('');
        setAddRole('viewer');
        fetchMembers();
      }
    } catch {
      toast.error('An unexpected error occurred.');
    }
    setAddLoading(false);
  };

  const handleChangeRole = async (memberId: string, newRole: string) => {
    const { error } = await supabase
      .from('organization_members')
      .update({ role: newRole, updated_by: currentUserId })
      .eq('id', memberId);

    if (error) {
      toast.error('Failed to update role.');
    } else {
      toast.success('Role updated.');
      fetchMembers();
    }
  };

  const handleRemoveMember = async () => {
    if (!removingMember) return;
    const { error } = await supabase
      .from('organization_members')
      .update({ deleted_at: new Date().toISOString(), updated_by: currentUserId })
      .eq('id', removingMember.id);

    if (error) {
      toast.error('Failed to remove member.');
    } else {
      toast.success('Member removed from organization.');
      fetchMembers();
    }
    setRemovingMember(null);
  };

  const formatDate = (dateStr?: string) =>
    dateStr ? new Date(dateStr).toLocaleDateString() : '\u2014';

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-6">
        <h1 className="text-3xl font-bold text-slate-900">Team Members</h1>
        <p className="text-slate-600 mt-1">Manage who has access to your organization.</p>
      </header>

      {/* Add member section (admin only) */}
      {isAdmin && (
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-6 mb-6">
          <h2 className="text-sm font-semibold text-slate-800 mb-3 flex items-center">
            <PlusIcon className="w-4 h-4 mr-1.5" />
            Add Team Member
          </h2>
          <form onSubmit={handleAddMember} className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              required
              value={addEmail}
              onChange={e => setAddEmail(e.target.value)}
              placeholder="colleague@example.com"
              className={`${baseInputStyles} flex-1`}
            />
            <select
              value={addRole}
              onChange={e => setAddRole(e.target.value as typeof addRole)}
              className={`${baseInputStyles} w-full sm:w-36`}
            >
              {ORG_MEMBER_ROLES.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button
              type="submit"
              disabled={addLoading}
              className="px-5 py-2 text-sm font-medium text-white bg-primary rounded-md hover:bg-primary-hover transition-colors disabled:opacity-70 whitespace-nowrap"
            >
              {addLoading ? 'Adding...' : 'Add Member'}
            </button>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            The user must already have a Benvolo account. If they don't, ask them to sign up first.
          </p>
        </div>
      )}

      {/* Members table */}
      <ScrollTable>
        {loading ? (
          <div className="p-10 text-center text-slate-500">Loading team...</div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <p className="text-lg font-medium">No team members</p>
            <p className="mt-1 text-sm">Add your first team member above.</p>
          </div>
        ) : (
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Name</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Email</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Role</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">Joined</th>
                {isAdmin && (
                  <th className="px-6 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-slate-200">
              {members.map(member => {
                const isSelf = member.user_id === currentUserId;
                return (
                  <tr key={member.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-slate-900">
                        {member.profiles?.full_name || 'Unknown'}
                        {isSelf && <span className="ml-1.5 text-xs text-slate-400">(you)</span>}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600">
                      {member.profiles?.email || '\u2014'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {isAdmin && !isSelf ? (
                        <select
                          value={member.role}
                          onChange={e => handleChangeRole(member.id, e.target.value)}
                          className="text-sm border border-slate-300 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-primary"
                        >
                          {ORG_MEMBER_ROLES.map(({ value, label }) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                      ) : (
                        <Badge label={member.role} variant={roleVariant(member.role)} />
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500 hidden sm:table-cell">
                      {formatDate(member.created_at)}
                    </td>
                    {isAdmin && (
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        {!isSelf && (
                          <button
                            onClick={() => setRemovingMember(member)}
                            className="inline-flex items-center p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Remove member"
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </ScrollTable>

      {/* Remove confirmation */}
      {removingMember && (
        <ConfirmModal
          title="Remove Team Member"
          message={`Are you sure you want to remove ${removingMember.profiles?.full_name || removingMember.profiles?.email || 'this member'} from the organization? They will lose access to all org data.`}
          confirmLabel="Remove"
          confirmVariant="danger"
          onConfirm={handleRemoveMember}
          onCancel={() => setRemovingMember(null)}
        />
      )}
    </div>
  );
};

export default TeamManagement;
