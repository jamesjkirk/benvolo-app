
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

  // Geographic filtering — used as a hard pre-filter before AI matching calls.
  // state_code: two-letter US state abbreviation (e.g. 'CA', 'ME').
  //   When null, geographic state filtering is bypassed and the Dashboard shows a
  //   "Add your state in Settings to filter grants by location" banner.
  // country_code: ISO 3166-1 alpha-2 (e.g. 'US'). Defaults to 'US' in the DB.
  state_code?: string;
  country_code?: string;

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
// Funders
// ============================================================

export interface Funder {
  id: string;
  name: string;
  website?: string | null;
  contact_email?: string | null;
  funder_type?: 'federal' | 'state' | 'private_foundation' | 'corporate' | 'community_foundation' | 'other';
  /** IRS Employer Identification Number — canonical identifier for US nonprofits */
  ein?: string | null;
  /** Total annual grant dollars; used to rank the master grantmaker list */
  annual_giving_usd?: number | null;
  has_grant_database?: boolean;
  grant_database_url?: string | null;
  funder_source?: string | null;
  last_synced_at?: string | null;
  // Audit
  created_at?: string;
  updated_at?: string | null;
  deleted_at?: string | null;
}

// ============================================================
// Grants
// ============================================================

/**
 * Allowed values for grants.source. Maintained here (not as a DB CHECK constraint)
 * so adding a new adapter never requires a schema migration.
 */
export type GrantSource =
  | 'grants_gov'         // Grants.gov REST delta or XML seed
  | 'simpler_grants_gov' // Simpler.Grants.gov API
  | 'ca_state'           // California data.ca.gov CKAN API
  | 'ny_state'           // New York Socrata portal
  | 'nc_state'           // North Carolina (future — no API identified yet)
  | 'va_state'           // Virginia DHCD (future — no API identified yet)
  | 'wa_state'           // Washington Socrata portal (future — needs dataset research)
  | 'tx_state'           // Texas Socrata portal
  | 'ford_foundation'    // Ford Foundation grant-api JSON
  | 'gates_foundation'   // Gates Foundation CSV bulk download
  | 'irs_990pf'          // IRS Form 990-PF XML / GivingTuesday API
  | 'manual'             // Manually entered via admin panel
  | 'other';             // Other scraped/imported sources

export interface Grant {
  id: string;
  /**
   * URL-safe identifier for deep-linking. Format: {funder-slug}-{title-slug}-{id-suffix}
   * Generated once at insert, never updated — shared links remain stable even if title changes.
   * Sprint 5: will be a UNIQUE NOT NULL column in the grants DB table.
   */
  slug?: string;
  title: string;
  description?: string | null;

  // Funder — funder_id is the DB FK; `funder` (string) is the name populated via JOIN
  funder_id?: string | null;
  funder?: string;

  // Amount — DB stores min/max separately. `amount` is a legacy alias used by mockGrants
  // and some display helpers; prefer amount_min/amount_max for new code.
  amount?: number;
  amount_min?: number | null;
  amount_max?: number | null;

  deadline?: string | null;
  category?: string;
  eligibility?: string | null;

  // Ingestion provenance
  source?: GrantSource | string;
  source_url?: string | null;
  external_id?: string | null;
  grant_status?: 'active' | 'expired' | 'archived';
  last_synced_at?: string | null;

  // Federal-specific
  /** CFDA / Assistance Listings Number. Federal grants only (format: ##.###); null for all other sources. */
  cfda_number?: string | null;
  /** Date the opportunity was posted by the source. Used as delta-sync cursor for Grants.gov daily sync. */
  posted_date?: string | null;
  /** Date the source fully archives the record. Distinct from deadline:
   *  deadline passing → grant_status='expired'; archive_date passing → grant_status='archived'. */
  archive_date?: string | null;
  /** Funding instrument type. Allows filtering out procurement_contract records.
   *  Values: 'grant' | 'cooperative_agreement' | 'procurement_contract' | 'other' */
  funding_type?: 'grant' | 'cooperative_agreement' | 'procurement_contract' | 'other' | null;

  // Geographic eligibility — used as a hard pre-filter before AI matching calls.
  // NULL means no restriction (not US-only — adapters set this explicitly per source).
  eligible_states?: string[] | null;
  eligible_countries?: string[] | null;

  // Audit
  created_at?: string;
  updated_at?: string | null;
  deleted_at?: string | null;
}

export interface GrantMatch extends Grant {
  match_score: number;
  match_reasoning: string;
}

// ============================================================
// Ingestion
// ============================================================

export interface IngestionLog {
  id: string;
  source: string;
  started_at: string;
  completed_at?: string | null;
  status: 'running' | 'completed' | 'failed';
  grants_added: number;
  grants_updated: number;
  grants_skipped: number;
  funders_added: number;
  error_message?: string | null;
  triggered_by: 'manual' | 'scheduled' | 'admin_ui';
}

// ============================================================
// Views / Routing
// ============================================================

/**
 * @deprecated — navigation is now handled by React Router URL paths.
 * This type is kept temporarily so TypeScript doesn't break any files that
 * haven't been updated yet. Remove once no references remain.
 */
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
