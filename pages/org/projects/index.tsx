import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { toast } from 'sonner';
import type { Project } from '../../../types';
import Badge from '../../../components/ui/Badge';
import ConfirmModal from '../../../components/ui/ConfirmModal';
import DataTable, { type TableColumn } from '../../../components/ui/DataTable';
import ProjectForm from './ProjectForm';
import { PlusIcon, PencilIcon, TrashIcon } from '../../../components/icons';
import { useOrgContext } from '../../../context/OrgContext';
import { useAppContext } from '../../../context/AppContext';

const statusVariant = (status: string) => {
  switch (status) {
    case 'active': return 'success' as const;
    case 'completed': return 'info' as const;
    case 'archived': return 'neutral' as const;
    default: return 'neutral' as const;
  }
};

const ProjectList: React.FC = () => {
  const { organizationProfile, orgMemberRole } = useOrgContext();
  const { session } = useAppContext();
  const organizationId = organizationProfile!.id!;
  const userRole = orgMemberRole;
  const userId = session?.user?.id ?? '';
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal state
  const [showForm, setShowForm] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | undefined>(undefined);
  const [archivingProject, setArchivingProject] = useState<Project | null>(null);

  const canEdit = userRole === 'admin' || userRole === 'editor';
  const canArchive = userRole === 'admin';

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      toast.error('Failed to load projects.');
    } else {
      setProjects(data ?? []);
    }
    setLoading(false);
  }, [organizationId]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const handleCreateOrEdit = async (data: Partial<Project>) => {
    if (editingProject) {
      // Update
      const { error } = await supabase
        .from('projects')
        .update({ ...data, updated_by: userId })
        .eq('id', editingProject.id);

      if (error) {
        toast.error('Failed to update project.');
        return;
      }
      toast.success('Project updated.');
    } else {
      // Create
      const { error } = await supabase
        .from('projects')
        .insert({ ...data, organization_id: organizationId });

      if (error) {
        toast.error('Failed to create project.');
        return;
      }
      toast.success('Project created!');
    }

    setShowForm(false);
    setEditingProject(undefined);
    fetchProjects();
  };

  const handleArchive = async () => {
    if (!archivingProject) return;
    const { error } = await supabase
      .from('projects')
      .update({ deleted_at: new Date().toISOString(), updated_by: userId })
      .eq('id', archivingProject.id);

    if (error) {
      toast.error('Failed to archive project.');
    } else {
      toast.success('Project archived.');
      fetchProjects();
    }
    setArchivingProject(null);
  };

  const openCreate = () => {
    setEditingProject(undefined);
    setShowForm(true);
  };

  const openEdit = (project: Project) => {
    setEditingProject(project);
    setShowForm(true);
  };

  const formatCurrency = (amount?: number) =>
    amount != null ? `$${amount.toLocaleString()}` : '\u2014';

  const formatDate = (dateStr?: string) =>
    dateStr ? new Date(dateStr).toLocaleDateString() : '\u2014';

  // Column definitions — depend on canEdit / canArchive from component scope
  const baseColumns: TableColumn<Project>[] = [
    {
      id: 'name',
      header: 'Name',
      cell: p => (
        <div>
          <div className="font-medium text-slate-900">{p.name}</div>
          {p.description && (
            <div className="text-xs text-slate-400 mt-0.5 line-clamp-1">{p.description}</div>
          )}
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: p => <Badge label={p.status} variant={statusVariant(p.status)} />,
      cellClassName: 'whitespace-nowrap',
    },
    {
      id: 'amount',
      header: 'Target',
      cell: p => <span className="text-slate-600">{formatCurrency(p.target_amount)}</span>,
      className: 'hidden md:table-cell',
      cellClassName: 'whitespace-nowrap',
    },
    {
      id: 'created',
      header: 'Created',
      cell: p => <span className="text-slate-500">{formatDate(p.created_at)}</span>,
      className: 'hidden sm:table-cell',
      cellClassName: 'whitespace-nowrap',
    },
  ];

  const editColumns: TableColumn<Project>[] = canEdit ? [
    {
      id: 'actions',
      header: '',
      align: 'right',
      cellClassName: 'whitespace-nowrap',
      cell: p => (
        <div className="flex items-center justify-end gap-1">
          <button
            onClick={() => openEdit(p)}
            className="p-1.5 rounded-md text-slate-400 hover:text-primary hover:bg-primary/10 transition-colors"
            title="Edit"
          >
            <PencilIcon className="w-4 h-4" />
          </button>
          {canArchive && (
            <button
              onClick={() => setArchivingProject(p)}
              className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"
              title="Archive"
            >
              <TrashIcon className="w-4 h-4" />
            </button>
          )}
        </div>
      ),
    },
  ] : [];

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Projects</h1>
          <p className="text-slate-600 mt-1">Manage your organization's projects and initiatives.</p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center px-4 py-2 text-sm font-medium text-white bg-primary rounded-lg hover:bg-primary-hover transition-colors shadow-sm"
          >
            <PlusIcon className="w-4 h-4 mr-1.5" />
            New Project
          </button>
        )}
      </header>

      <DataTable
        data={projects}
        columns={[...baseColumns, ...editColumns]}
        keyExtractor={p => p.id}
        loading={loading}
        loadingMessage="Loading projects…"
        emptyMessage="No projects yet"
        emptySubMessage="Create your first project to start finding grants."
      />

      {/* Create / Edit modal */}
      {showForm && (
        <ProjectForm
          project={editingProject}
          onSave={handleCreateOrEdit}
          onCancel={() => { setShowForm(false); setEditingProject(undefined); }}
        />
      )}

      {/* Archive confirmation */}
      {archivingProject && (
        <ConfirmModal
          title="Archive Project"
          message={`Are you sure you want to archive "${archivingProject.name}"? It will no longer appear in your active projects list.`}
          confirmLabel="Archive"
          confirmVariant="danger"
          onConfirm={handleArchive}
          onCancel={() => setArchivingProject(null)}
        />
      )}
    </div>
  );
};

export default ProjectList;
