import React, { useState } from 'react';
import type { Project } from '../../../types';
import { PROJECT_STATUS_OPTIONS, baseInputStyles } from '../../../data/constants';
import FormRow from '../../../components/ui/FormRow';
import { XIcon } from '../../../components/icons';

interface ProjectFormProps {
  project?: Project;          // undefined = create, defined = edit
  onSave: (data: Partial<Project>) => Promise<void>;
  onCancel: () => void;
}

const ProjectForm: React.FC<ProjectFormProps> = ({ project, onSave, onCancel }) => {
  const isEdit = Boolean(project);
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [targetAmount, setTargetAmount] = useState<string>(
    project?.target_amount != null ? String(project.target_amount) : ''
  );
  const [status, setStatus] = useState(project?.status ?? 'active');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        target_amount: targetAmount ? Number(targetAmount) : undefined,
        status: status as Project['status'],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/40" onClick={onCancel} />

      {/* Modal */}
      <div className="relative bg-white rounded-lg shadow-xl max-w-lg w-full mx-4 p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-900">
            {isEdit ? 'Edit Project' : 'Create Project'}
          </h3>
          <button onClick={onCancel} className="p-1 rounded-md hover:bg-slate-100">
            <XIcon className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormRow label="Project Name" required>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              className={baseInputStyles}
              placeholder="e.g. 2025 Community Garden"
            />
          </FormRow>

          <FormRow label="Description" required>
            <textarea
              required
              rows={3}
              value={description}
              onChange={e => setDescription(e.target.value)}
              className={baseInputStyles}
              placeholder="Describe what this project/initiative does..."
            />
          </FormRow>

          <div className="grid grid-cols-2 gap-4">
            <FormRow label="Target Amount (USD)">
              <input
                type="number"
                value={targetAmount}
                onChange={e => setTargetAmount(e.target.value)}
                className={baseInputStyles}
                placeholder="e.g. 50000"
                min={0}
              />
            </FormRow>

            <FormRow label="Status">
              <select
                value={status}
                onChange={e => setStatus(e.target.value as Project['status'])}
                className={`${baseInputStyles} appearance-none`}
              >
                {PROJECT_STATUS_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </FormRow>
          </div>

          <div className="pt-2 flex justify-end space-x-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-primary rounded-md hover:bg-primary-hover transition-colors disabled:opacity-70"
            >
              {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProjectForm;
