
// ============================================================
// Organization
// ============================================================

export interface OrganizationProfile {
  id?: string;
  name?: string;
  mission_statement?: string;
  activities?: string;
  org_type?:
    | 'non-profit'
    | 'social-enterprise'
    | 'small-business'
    | 'tech-startup'
    | 'biotech-life-sciences'
    | 'research-institution'
    | 'government-entity'
    | 'other';
  annual_income?: number;
  emphasize_keywords?: string[];   // text[] in Postgres

  // AI
  custom_ai_instructions?: string;

  // Compliance & Guardrails
  enable_federal_compliance?: boolean;
  custom_avoid_keywords?: string[];

  // Legacy field
  avoid_keywords?: string;

  // Audit / soft-delete
  created_at?: string;
  updated_at?: string;
  updated_by?: string;
  deleted_at?: string | null;
}

// ============================================================
// User / Profile
// ============================================================

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  job_title?: string;
  org_size?: string;
  /** @deprecated — use organization_members.role instead */
  role: string;
  organization_id?: string;
  platform_role: 'user' | 'platform_admin';
}

// ============================================================
// Org Membership (user's membership across all orgs — for multi-org support)
// ============================================================

export interface OrgMembership {
  organization_id: string;
  role: 'admin' | 'editor' | 'viewer';
  organizations: {
    id: string;
    name: string;
  };
}

// ============================================================
// Org Stats (per-org summary metrics for OrgCard)
// ============================================================

export interface OrgStats {
  matched: number;       // pipeline_entries with match_score IS NOT NULL
  saved: number;         // status = 'saved'
  in_progress: number;   // status = 'in_progress'
  submitted: number;     // status = 'submitted'
  awarded: number;       // status = 'awarded'
  team_members: number;  // organization_members count
  active_projects: number; // projects with status = 'active'
}

// ============================================================
// Organization Members
// ============================================================

export interface OrganizationMember {
  id: string;
  organization_id: string;
  user_id: string;
  role: 'admin' | 'editor' | 'viewer';
  created_at?: string;
  deleted_at?: string | null;
  // Joined fields from profiles (populated via .select('*, profiles(full_name, email)'))
  profiles?: {
    full_name: string;
    email: string;
  };
}

// ============================================================
// Projects
// ============================================================

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  target_amount?: number;
  status: 'active' | 'archived' | 'completed';
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
}

// ============================================================
// Grants & Funders
// ============================================================

export interface Grant {
  id: string;
  title: string;
  funder: string;
  description: string;
  amount: number;
  deadline: string;
  category: string;
  eligibility: string;
  source: string;
  source_url: string;
}

export interface GrantMatch extends Grant {
  match_score: number;
  match_reasoning: string;
}

// ============================================================
// Views / Routing
// ============================================================

export type View =
  // Core user views
  | 'dashboard'
  | 'search'
  | 'saved-grants'
  | 'settings'
  | 'user-profile'
  // Org admin views
  | 'org-projects'
  | 'org-team'
  // Platform admin views
  | 'admin-organizations'
  | 'admin-users'
  | 'admin-grants'
  | 'admin-funders'
  | 'admin-compliance'
  | 'admin-ingestion'
  | 'admin-ai-config'
  | 'admin-audit-log';
