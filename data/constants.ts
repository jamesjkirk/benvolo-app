// ============================================================
// Shared Constants
// ============================================================
// Single source of truth for dropdown options and shared styles.
// Keep in sync with CHECK constraints in supabase/schema.sql.

export const ORG_TYPE_OPTIONS = [
  { value: 'non-profit',           label: 'Non-Profit (501c3 / 501c4)' },
  { value: 'social-enterprise',    label: 'Social Enterprise / B-Corp' },
  { value: 'small-business',       label: 'Small Business' },
  { value: 'tech-startup',         label: 'Tech Startup (SBIR/STTR eligible)' },
  { value: 'biotech-life-sciences',label: 'Biotech / Life Sciences' },
  { value: 'research-institution', label: 'Research Institution / University' },
  { value: 'government-entity',    label: 'Government / Tribal Entity' },
  { value: 'other',                label: 'Other' },
] as const;

export const ORG_SIZE_OPTIONS = [
  { value: '1',      label: 'Just me' },
  { value: '2-10',   label: '2\u201310' },
  { value: '11-50',  label: '11\u201350' },
  { value: '51-200', label: '51\u2013200' },
  { value: '201+',   label: '201+' },
] as const;

export const ORG_MEMBER_ROLES = [
  { value: 'admin',  label: 'Admin',  description: 'Full access: manage team, projects, and org settings' },
  { value: 'editor', label: 'Editor', description: 'Can create and edit projects and grants' },
  { value: 'viewer', label: 'Viewer', description: 'Read-only access to org data' },
] as const;

export const PROJECT_STATUS_OPTIONS = [
  { value: 'active',    label: 'Active' },
  { value: 'archived',  label: 'Archived' },
  { value: 'completed', label: 'Completed' },
] as const;

// Shared Tailwind class string for form inputs — used by Settings, UserProfile, and all CRUD forms.
export const baseInputStyles =
  'block w-full px-3 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-secondary focus:border-secondary transition';
