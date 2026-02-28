/**
 * SimplerGrantsGovAdapter
 *
 * Ingests opportunities from the Simpler.Grants.gov REST API.
 * API reference: https://api.simpler.grants.gov/docs
 *
 * Key facts:
 *  - ~1,594 opportunities as of Feb 2026 (growing — the platform is still being populated)
 *  - Rate limit: 60 req/min, 10K req/day
 *  - API key required (self-service via Login.gov at simpler.grants.gov/developer)
 *  - Set SIMPLER_GRANTS_GOV_API_KEY in .env
 *
 * Pagination: POST body includes { pagination: { page_offset, page_size } }
 * Response shape (inferred from docs; adjust field names if the API changes):
 *   { data: Opportunity[], pagination_info: { total_records, total_pages, page_offset } }
 */

import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NormalizedGrant, IngestResult } from './types.js';
import { generateSimplerGovSlug } from './generateGrantSlug.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const SOURCE = 'simpler_grants_gov';
const API_BASE = 'https://api.simpler.grants.gov/v1';
const PAGE_SIZE = 100;
const BATCH_SIZE = 100;
const RATE_LIMIT_DELAY_MS = 1100; // ~55 req/min — comfortably under 60/min limit

// ─── Raw API types (best-effort from published docs) ─────────────────────────

interface ApiOpportunity {
  opportunity_id: string;
  opportunity_title?: string;
  opportunity_number?: string;
  agency?: string;
  agency_name?: string;
  category?: string;
  summary?: {
    short_description?: string;
    description?: string;
    applicant_eligibility_description?: string;
    close_date?: string;           // ISO date string or null
    award_ceiling?: number | null;
    award_floor?: number | null;
    cfda_numbers?: string[];
    agency_name?: string;
    applicant_types?: string[];
    funding_categories?: string[];
    is_forecast?: boolean;
    post_date?: string;
  };
  opportunity_status?: string;
  created_at?: string;
  updated_at?: string;
}

interface ApiResponse {
  data: ApiOpportunity[];
  pagination_info: {
    total_records: number;
    total_pages: number;
    page_offset: number;
    page_size: number;
  };
}

// ─── Normalization ────────────────────────────────────────────────────────────

function normalizeOpportunity(opp: ApiOpportunity): NormalizedGrant | null {
  const id = opp.opportunity_id?.trim();
  const title = (opp.opportunity_title ?? opp.summary?.description ?? '').trim();
  const funder = (
    opp.agency_name ??
    opp.summary?.agency_name ??
    opp.agency ??
    'Federal Grant'
  ).trim();

  if (!id || !title) return null;

  const slug = generateSimplerGovSlug(funder, title, id);

  const description = (
    opp.summary?.short_description ??
    opp.summary?.description ??
    'See opportunity for full description.'
  ).trim();

  const eligibility = (
    opp.summary?.applicant_eligibility_description ??
    (opp.summary?.applicant_types?.join(', ')) ??
    'See opportunity for eligibility details.'
  ).trim();

  // close_date from simpler.grants.gov appears to be ISO 8601 or YYYY-MM-DD
  let deadline: string | null = null;
  if (opp.summary?.close_date) {
    const d = new Date(opp.summary.close_date);
    deadline = isNaN(d.getTime()) ? null : d.toISOString();
  }

  const amount = opp.summary?.award_ceiling ?? null;

  // Category: use first funding category or the top-level category field
  const categoryRaw =
    opp.summary?.funding_categories?.[0] ?? opp.category ?? null;

  const url = `https://simpler.grants.gov/opportunities/${id}`;

  const cfda_number =
    opp.summary?.cfda_numbers?.[0] ?? null;

  return {
    id: randomUUID(),
    title,
    funder,
    description,
    eligibility,
    deadline,
    amount,
    category: categoryRaw,
    source: SOURCE,
    url,
    slug,
    cfda_number,
    state_code: null,
    country_code: 'US',
    eligible_states: [],
    eligible_countries: ['US'],
  };
}

// ─── Batch upsert ─────────────────────────────────────────────────────────────

async function upsertBatch(
  supabase: SupabaseClient,
  batch: NormalizedGrant[]
): Promise<{ upserted: number; errors: number }> {
  if (!batch.length) return { upserted: 0, errors: 0 };

  const { error } = await supabase
    .from('grants')
    .upsert(batch, { onConflict: 'slug' });

  if (error) {
    console.error('[SimplerGrantsGovAdapter] upsert error:', error.message);
    return { upserted: 0, errors: batch.length };
  }
  return { upserted: batch.length, errors: 0 };
}

// ─── API fetch helper ─────────────────────────────────────────────────────────

async function fetchPage(
  apiKey: string,
  pageOffset: number
): Promise<ApiResponse> {
  const res = await fetch(`${API_BASE}/opportunities/search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Auth-Token': apiKey,
    },
    body: JSON.stringify({
      pagination: {
        page_offset: pageOffset,
        page_size: PAGE_SIZE,
        sort_order: 'descending',
        order_by: 'post_date',
      },
      filters: {},
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Simpler.Grants.gov API error ${res.status}: ${text.slice(0, 200)}`
    );
  }

  return res.json() as Promise<ApiResponse>;
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Run the Simpler.Grants.gov ingestion by paginating through the REST API.
 *
 * @param supabase  Service-role Supabase client (bypasses RLS).
 * @param onProgress  Called after each page is upserted with running totals.
 * @returns Aggregate result after all pages are processed.
 */
export async function runSimplerGrantsGovIngestion(
  supabase: SupabaseClient,
  onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
): Promise<IngestResult> {
  const startedAt = Date.now();

  const apiKey = process.env.SIMPLER_GRANTS_GOV_API_KEY;
  if (!apiKey) {
    throw new Error(
      'SIMPLER_GRANTS_GOV_API_KEY is not set. ' +
      'Get your free key at https://simpler.grants.gov/developer'
    );
  }

  let totalProcessed = 0;
  let totalUpserted = 0;
  let totalErrors = 0;
  let pageOffset = 0;
  let totalPages = 1; // will be updated after first page

  console.log('[SimplerGrantsGovAdapter] Starting pagination...');

  while (pageOffset < totalPages) {
    let page: ApiResponse;
    try {
      page = await fetchPage(apiKey, pageOffset);
    } catch (err: any) {
      console.error(`[SimplerGrantsGovAdapter] Page ${pageOffset} fetch failed:`, err.message);
      totalErrors += PAGE_SIZE;
      break;
    }

    totalPages = page.pagination_info.total_pages;
    const opportunities = page.data ?? [];

    console.log(
      `[SimplerGrantsGovAdapter] Page ${pageOffset + 1}/${totalPages} — ${opportunities.length} records`
    );

    const batch: NormalizedGrant[] = [];
    for (const opp of opportunities) {
      totalProcessed++;
      const grant = normalizeOpportunity(opp);
      if (grant) batch.push(grant);
    }

    if (batch.length) {
      const { upserted, errors } = await upsertBatch(supabase, batch);
      totalUpserted += upserted;
      totalErrors += errors;
    }

    onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });

    pageOffset++;

    // Rate-limit delay between pages (skip after last page)
    if (pageOffset < totalPages) {
      await new Promise(r => setTimeout(r, RATE_LIMIT_DELAY_MS));
    }
  }

  return {
    source: SOURCE,
    total_processed: totalProcessed,
    total_upserted: totalUpserted,
    total_skipped: totalProcessed - totalUpserted - totalErrors,
    total_errors: totalErrors,
    duration_ms: Date.now() - startedAt,
    completed_at: new Date().toISOString(),
  };
}
