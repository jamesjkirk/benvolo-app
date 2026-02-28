/**
 * Canonical grant shape produced by every adapter.
 * This is what gets written to the `grants` Supabase table.
 *
 * Adapters are responsible for mapping their source-specific field names
 * to this interface before returning records.
 */
export interface NormalizedGrant {
  /** UUID generated at insert time (randomUUID). */
  id: string;

  title: string;
  funder: string;
  description: string;
  eligibility: string;

  /** ISO 8601 timestamp or null if no close date provided. */
  deadline: string | null;

  /** Award ceiling in whole dollars, or null if unavailable. */
  amount: number | null;

  /** Human-readable category string derived from source codes. */
  category: string | null;

  /** Source identifier: 'grants_gov' | 'simpler_grants_gov' */
  source: string;

  /** Canonical public URL for the opportunity. */
  url: string | null;

  /**
   * Stable URL slug for deep-linking.
   * Grants.gov:         {funder-slug}-{title-slug}-{opportunityId}
   * Simpler.Grants.gov: {funder-slug}-{title-slug}-{first8ofUUID}
   */
  slug: string;

  /** CFDA / Assistance Listing number (e.g. "93.867"). */
  cfda_number: string | null;

  /** Two-letter US state code if the grant is state-specific, else null. */
  state_code: string | null;

  /** ISO 3166-1 alpha-2 country code (default 'US'). */
  country_code: string | null;

  /** Array of eligible US state codes; empty means all states eligible. */
  eligible_states: string[];

  /** Array of eligible country codes; empty means no country restriction. */
  eligible_countries: string[];
}

/** Progress reported by an adapter during a run. */
export interface IngestProgress {
  source: string;
  processed: number;
  upserted: number;
  skipped: number;
  errors: number;
  message?: string;
}

/** Final result returned by an adapter after a completed run. */
export interface IngestResult {
  source: string;
  total_processed: number;
  total_upserted: number;
  total_skipped: number;
  total_errors: number;
  duration_ms: number;
  completed_at: string;
}
