/**
 * Canonical grant shape produced by every adapter.
 * Field names map 1-to-1 to columns in the `grants` Supabase table.
 *
 * Adapters are responsible for mapping their source-specific field names
 * to this interface before returning records.
 */
export interface NormalizedGrant {
  /** UUID generated at insert time (randomUUID). */
  id: string;

  title: string;

  /** Agency / foundation name as plain text. funder_id FK is left null for ingested records. */
  funder: string;

  description: string;
  eligibility: string;

  /**
   * Close date as "YYYY-MM-DD" — matches the Postgres `date` column type.
   * Do NOT pass a full ISO timestamp string.
   */
  deadline: string | null;

  /** Minimum award floor in whole dollars, or null. */
  amount_min: number | null;

  /** Maximum award ceiling in whole dollars, or null. */
  amount_max: number | null;

  /** Human-readable category string derived from source codes. */
  category: string | null;

  /** Source identifier — must match a key in ingest/sources.ts. */
  source: string;

  /** Canonical public URL for the opportunity. Maps to source_url column. */
  source_url: string | null;

  /**
   * Stable URL slug for deep-linking. Generated once at insert, never updated.
   * Grants.gov:         {funder-slug}-{title-slug}-{opportunityId}
   * Simpler.Grants.gov: {funder-slug}-{title-slug}-{first8ofUUID}
   */
  slug: string;

  /** CFDA / Assistance Listing number (e.g. "93.867"). Federal grants only. */
  cfda_number: string | null;

  /**
   * ISO 3166-1 alpha-2 country code of the issuing entity.
   * Tracks grant origin AND serves as a coarse filter dimension.
   * All current federal adapters set this to 'US'. Future international
   * adapters (Canada, EU) will set their own codes.
   */
  country_code: string | null;

  /**
   * Two-letter US state code if this is a state-level grant (e.g. 'CA').
   * Null for federal grants. Populated by state-specific adapters (future).
   */
  state_code: string | null;

  /** Array of eligible US state codes; empty array means no state restriction. */
  eligible_states: string[];

  /** Array of eligible ISO country codes; empty array means no country restriction. */
  eligible_countries: string[];

  /** Always 'active' at ingestion time; nightly job transitions to 'expired'/'archived'. */
  grant_status: 'active';

  /** ISO 8601 timestamp of this ingestion run. Written to last_synced_at column. */
  last_synced_at: string;

  /** Date the opportunity was posted ("YYYY-MM-DD"). Used as daily delta-sync cursor. */
  posted_date?: string | null;

  /** Date the record will be fully archived by the source ("YYYY-MM-DD"). */
  archive_date?: string | null;

  /**
   * Primary funding instrument type.
   * e.g. 'grant' | 'cooperative_agreement' | 'procurement_contract' | 'other'
   * Allows filtering out procurement contracts, which are rarely relevant to nonprofits.
   */
  funding_type?: string | null;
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
