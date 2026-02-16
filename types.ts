
export interface OrganizationProfile {
  id?: string;
  name?: string;
  mission_statement?: string;
  activities?: string;
  org_type?: 'non-profit' | 'small-business' | 'research-institution' | 'other';
  annual_income?: number;
  emphasize_keywords?: string;

  // Compliance & Guardrails
  enable_federal_compliance?: boolean;
  custom_avoid_keywords?: string[];

  // Legacy field
  avoid_keywords?: string;
}

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: string;
  organization_id?: string;
}

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  target_amount?: number;
  status: 'active' | 'archived' | 'completed';
}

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

export type View = 'dashboard' | 'search' | 'saved-grants' | 'settings' | 'user-profile';
