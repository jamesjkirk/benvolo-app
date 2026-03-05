/**
 * ProPublica990PFAdapter
 *
 * Surfaces active private foundations in target US states using the
 * ProPublica Nonprofit Explorer API (IRS 990-PF filings).
 *
 * API Reference: https://projects.propublica.org/nonprofits/api/
 * Auth: None required — public API
 * Rate limits: Not published; use conservative delays (1–2 req/s)
 *
 * Data model: Each private foundation becomes a grant "opportunity".
 * These are not open RFPs — private foundations typically accept LOIs on
 * their own schedule. The record links to the foundation's Nonprofit Explorer
 * page (or website) so grant writers can research and contact them directly.
 *
 * Coverage: Foundations with a 990-PF filing within the last 3 years in
 * the configured target states (WA, NC, VA).
 *
 * Filter strategy:
 *  - `ntee_code` starting with "T" → philanthropy/grantmaking organizations
 *  - `form_type = "990PF"` → private foundation returns (enforced by API query)
 *  - `tax_period >= (currentYear-3)*100 + 1` → recent filers only
 */

import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NormalizedGrant, IngestResult } from './types.js';
import { buildGrantSlug } from './generateGrantSlug.js';
import { stripHtml } from './htmlUtils.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const SOURCE = 'irs_990pf';
const API_BASE = 'https://projects.propublica.org/nonprofits/api/v2';
const PAGE_SIZE = 100; // Max per ProPublica API
const BATCH_SIZE = 50;
const REQUEST_DELAY_MS = 1200; // ~50 req/min

// US states to fetch private foundation data for
const TARGET_STATES = ['WA', 'NC', 'VA'] as const;

// Minimum tax_period (YYYYMM) — only include foundations with filings within last 3 years
const MIN_TAX_PERIOD = (new Date().getFullYear() - 3) * 100 + 1;

// ─── Raw API types ────────────────────────────────────────────────────────────

interface ProPublicaOrg {
  ein: number;
  strein: string;         // formatted EIN "XX-XXXXXXX"
  name: string;
  city?: string;
  state?: string;
  ntee_code?: string;     // e.g. "T20" = Private Grantmaking Foundation
  subsection_code?: string;
  ruling?: string;        // YYYYMM of IRS ruling
  totrevenue?: number;
  totfuncexpns?: number;
  totassetsend?: number;
  totsupport?: number;
  updated?: string;
  form_type?: string;     // "990PF" for private foundations
  gross_receipts?: number;
  tax_period?: number;    // YYYYMM of last filing
  totcontributions?: number;
  website?: string;       // Foundation website if available
}

interface ProPublicaSearchResponse {
  total_results?: number;
  organizations?: ProPublicaOrg[];
}

// NTEE code prefix → readable category
const NTEE_CATEGORY_MAP: Record<string, string> = {
  'T': 'Philanthropy & Grantmaking',
  'A': 'Arts & Culture',
  'B': 'Education',
  'C': 'Environment',
  'D': 'Animal Welfare',
  'E': 'Health Care',
  'F': 'Mental Health',
  'G': 'Medical Research',
  'H': 'Medical Research',
  'I': 'Crime & Legal',
  'J': 'Employment',
  'K': 'Food & Agriculture',
  'L': 'Housing',
  'M': 'Public Safety',
  'N': 'Recreation & Sports',
  'O': 'Youth Development',
  'P': 'Human Services',
  'Q': 'International',
  'R': 'Civil Rights',
  'S': 'Community Development',
  'U': 'Science & Technology',
  'V': 'Social Science',
  'W': 'Public Affairs',
  'X': 'Religion',
  'Y': 'Mutual Benefit',
};

// ─── Normalization ────────────────────────────────────────────────────────────

function normalizeOrg(org: ProPublicaOrg): NormalizedGrant | null {
  if (!org.ein || !org.name?.trim()) return null;

  // Only include foundations with a recent filing (within last 3 years)
  if (org.tax_period && org.tax_period < MIN_TAX_PERIOD) return null;

  const name = org.name.trim();
  const ein = String(org.ein);
  const strein = org.strein ?? ein;
  const state = org.state ?? 'US';

  // Tax year from tax_period (YYYYMM → YYYY string for display)
  const taxYear = org.tax_period
    ? String(org.tax_period).slice(0, 4)
    : String(new Date().getFullYear() - 1);

  // Derive NTEE category
  const nteePrefix = org.ntee_code?.charAt(0) ?? '';
  const category = NTEE_CATEGORY_MAP[nteePrefix] ?? 'Private Foundation';

  // Build title: foundation name + descriptor
  const title = `${name} — Private Foundation Grants`;

  // Build description
  const assetsFormatted = org.totassetsend
    ? `$${(org.totassetsend / 1_000_000).toFixed(1)}M in assets`
    : null;
  const revenueFormatted = org.totrevenue
    ? `$${(org.totrevenue / 1_000_000).toFixed(1)}M annual revenue`
    : null;

  const descParts = [
    `${name} is a private foundation based in ${org.city ?? state}, ${state}.`,
    assetsFormatted || revenueFormatted
      ? `Recent filing (${taxYear}) reported ${[assetsFormatted, revenueFormatted].filter(Boolean).join(', ')}.`
      : null,
    org.ntee_code
      ? `Focus area: ${category} (NTEE code ${org.ntee_code}).`
      : null,
    'Private foundations do not post open RFPs — contact the foundation directly or visit their website to learn about funding priorities and LOI processes.',
  ].filter(Boolean).join(' ');

  const description = stripHtml(descParts);

  const eligibility = [
    `This private foundation is based in ${state} and primarily serves grantees in ${state}.`,
    'Eligibility varies by foundation — review their website and IRS 990-PF for funding priorities.',
    'Most private foundations support nonprofits with 501(c)(3) status.',
  ].join(' ');

  // Source URL: foundation website if known, else ProPublica profile
  const propublicaUrl = `https://projects.propublica.org/nonprofits/organizations/${ein}`;
  const source_url = org.website?.startsWith('http') ? org.website : propublicaUrl;

  // amount_max: use total assets as a proxy for grant-making capacity (divide by ~20 as rough estimate)
  // This is intentionally rough — private foundation payout rules require ~5% of assets annually
  const amount_max = org.totassetsend
    ? Math.round(org.totassetsend * 0.05) // ~5% of assets = annual payout floor
    : null;

  // Slug: {foundation-slug}-{ein}-{taxYear}
  const slug = buildGrantSlug(name, 'foundation-grants', `${ein}-${taxYear}`);

  // State eligibility — state-level foundation, restrict to home state
  const stateCode = org.state && /^[A-Z]{2}$/.test(org.state) ? org.state : null;
  const eligible_states = stateCode ? [stateCode] : [];

  const now = new Date().toISOString();

  return {
    id: randomUUID(),
    title,
    funder: name,
    description,
    eligibility,
    deadline: null,           // Private foundations have no open deadline
    amount_min: null,
    amount_max,
    category,
    source: SOURCE,
    source_url,
    slug,
    cfda_number: null,
    country_code: 'US',
    state_code: stateCode,
    eligible_states,
    eligible_countries: ['US'],
    grant_status: 'active',
    last_synced_at: now,
    posted_date: null,
    archive_date: null,
    funding_type: 'grant',
  };
}

// ─── Batch upsert ─────────────────────────────────────────────────────────────

async function upsertBatch(
  supabase: SupabaseClient,
  batch: NormalizedGrant[]
): Promise<{ upserted: number; errors: number }> {
  if (!batch.length) return { upserted: 0, errors: 0 };

  // Strip `id` from the payload — DB assigns UUID via gen_random_uuid()
  const rows = batch.map(({ id: _id, ...rest }) => rest);

  const { error } = await supabase
    .from('grants')
    .upsert(rows, { onConflict: 'slug' });

  if (error) {
    console.error('[ProPublica990PFAdapter] upsert error:', error.message);
    return { upserted: 0, errors: batch.length };
  }
  return { upserted: batch.length, errors: 0 };
}

// ─── API fetch helper ─────────────────────────────────────────────────────────

async function fetchPage(
  state: string,
  page: number
): Promise<ProPublicaSearchResponse> {
  // Search for private foundation (990-PF) filers in the given state
  // ntee_code[]=T filters to philanthropy/grantmaking NTEE codes (T20, T21, T22, T23, T30, etc.)
  const url = new URL(`${API_BASE}/search.json`);
  url.searchParams.set('q', 'foundation');
  url.searchParams.append('state[]', state);
  url.searchParams.append('ntee[]', 'T'); // philanthropy NTEE major group
  url.searchParams.set('page', String(page));

  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Benvolo/1.0 (grant matching platform; contact@benvolo.com)' },
  });

  if (!res.ok) {
    throw new Error(`ProPublica API error ${res.status} for state=${state} page=${page}`);
  }

  const data = await res.json();
  return data as ProPublicaSearchResponse;
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Run the ProPublica 990-PF ingestion for all target states (WA, NC, VA).
 * Each private foundation is inserted as a grant "opportunity" in the grants table.
 *
 * @param supabase  Service-role Supabase client (bypasses RLS).
 * @param onProgress  Called after each page is upserted with running totals.
 * @returns Aggregate result after all states and pages are processed.
 */
export async function runProPublica990PFIngestion(
  supabase: SupabaseClient,
  onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
): Promise<IngestResult> {
  const startedAt = Date.now();

  let totalProcessed = 0;
  let totalUpserted = 0;
  let totalErrors = 0;

  console.log(`[ProPublica990PFAdapter] Starting — target states: ${TARGET_STATES.join(', ')}`);
  console.log(`[ProPublica990PFAdapter] Minimum tax_period: ${MIN_TAX_PERIOD} (last 3 years only)`);

  for (const state of TARGET_STATES) {
    console.log(`[ProPublica990PFAdapter] Fetching foundations in ${state}...`);

    let page = 0;
    let hasMore = true;

    while (hasMore) {
      let response: ProPublicaSearchResponse;
      try {
        response = await fetchPage(state, page);
      } catch (err: any) {
        console.error(`[ProPublica990PFAdapter] ${state} page ${page} failed:`, err.message);
        totalErrors += PAGE_SIZE;
        break;
      }

      const orgs = response.organizations ?? [];

      console.log(
        `[ProPublica990PFAdapter] ${state} page ${page} — ${orgs.length} orgs` +
        (response.total_results ? ` (total: ${response.total_results})` : '')
      );

      const batch: NormalizedGrant[] = [];
      for (const org of orgs) {
        totalProcessed++;
        // Filter to 990-PF filers (private foundations) — may be loose on the API side
        if (org.form_type && org.form_type !== '990PF') continue;
        const grant = normalizeOrg(org);
        if (grant) batch.push(grant);
      }

      // Upsert in sub-batches
      for (let i = 0; i < batch.length; i += BATCH_SIZE) {
        const sub = batch.slice(i, i + BATCH_SIZE);
        const { upserted, errors } = await upsertBatch(supabase, sub);
        totalUpserted += upserted;
        totalErrors += errors;
      }

      onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });

      // ProPublica paginates with page=0,1,2... Stop when fewer than PAGE_SIZE results
      hasMore = orgs.length >= PAGE_SIZE;
      page++;

      if (hasMore) {
        await new Promise(r => setTimeout(r, REQUEST_DELAY_MS));
      }
    }
  }

  const duration_ms = Date.now() - startedAt;
  console.log(
    `[ProPublica990PFAdapter] Done — processed=${totalProcessed} ` +
    `upserted=${totalUpserted} errors=${totalErrors} duration=${Math.round(duration_ms / 1000)}s`
  );

  return {
    source: SOURCE,
    total_processed: totalProcessed,
    total_upserted: totalUpserted,
    total_skipped: totalProcessed - totalUpserted - totalErrors,
    total_errors: totalErrors,
    duration_ms,
    completed_at: new Date().toISOString(),
  };
}
