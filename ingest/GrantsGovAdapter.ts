/**
 * GrantsGovAdapter
 *
 * Parses the Grants.gov bulk XML extract (GrantsDBExtract*.zip) using SAX streaming
 * so the ~500 MB uncompressed XML is never loaded into memory.
 *
 * XML structure (inside the ZIP):
 *   <Grants>
 *     <OpportunitySynopsisDetail_1_0>
 *       <OpportunityID>350085</OpportunityID>
 *       <OpportunityTitle>...</OpportunityTitle>
 *       <AgencyName>National Institutes of Health</AgencyName>
 *       <Description>...</Description>
 *       <CloseDate>07182023</CloseDate>       ← MMDDYYYY format
 *       <AwardCeiling>500000</AwardCeiling>
 *       <CFDANumbers>93.867</CFDANumbers>
 *       <EligibleApplicants>12</EligibleApplicants>
 *       <AdditionalInformationOnEligibility>...</AdditionalInformationOnEligibility>
 *       <CategoryOfFundingActivity>HL</CategoryOfFundingActivity>
 *       <Link><URI>https://www.grants.gov/...</URI></Link>
 *     </OpportunitySynopsisDetail_1_0>
 *     <OpportunityForecastDetail_1_0>...</OpportunityForecastDetail_1_0>
 *   </Grants>
 *
 * Download the latest ZIP from https://www.grants.gov/xml-extract.html
 * and place it in seed/ before running ingestion.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SaxesParser } from 'saxes';
import unzipper from 'unzipper';
import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NormalizedGrant, IngestResult } from './types.js';
import { generateGrantsGovSlug } from './generateGrantSlug.js';
import { stripHtml } from './htmlUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Constants ────────────────────────────────────────────────────────────────

const SOURCE = 'grants_gov';
const BATCH_SIZE = 200; // rows per Supabase upsert call

/** Root elements that each contain a single grant opportunity. */
const RECORD_ELEMENTS = new Set([
  'OpportunitySynopsisDetail_1_0',
  'OpportunityForecastDetail_1_0',
]);

// ─── Lookup tables ────────────────────────────────────────────────────────────

const CATEGORY_MAP: Record<string, string> = {
  AG: 'Agriculture',
  AR: 'Arts',
  BC: 'Business and Commerce',
  CD: 'Community Development',
  CP: 'Consumer Protection',
  DPR: 'Disaster Prevention and Relief',
  ED: 'Education',
  ELT: 'Employment, Labor and Training',
  EN: 'Energy',
  ENV: 'Environment',
  FN: 'Food and Nutrition',
  HL: 'Health',
  HO: 'Housing',
  HU: 'Humanities',
  IS: 'Income Security and Social Services',
  LJL: 'Law, Justice and Legal Services',
  NR: 'Natural Resources',
  RA: 'Recovery Act',
  RD: 'Regional Development',
  ST: 'Science and Technology and Other Research and Development',
  T: 'Transportation',
  ACA: 'Affordable Care Act',
  OZ: 'Opportunity Zones Assistance',
};

/**
 * Maps raw FundingInstrumentType codes from the XML to consistent string values
 * used across all sources. Keeps frontend filters (funding_type !== 'procurement_contract')
 * working regardless of source.
 */
const FUNDING_TYPE_MAP: Record<string, string> = {
  G:   'grant',
  CA:  'cooperative_agreement',
  PC:  'procurement_contract',
  O:   'other',
};

const ELIGIBILITY_MAP: Record<string, string> = {
  '00': 'State governments',
  '01': 'County governments',
  '02': 'City or township governments',
  '04': 'Special district governments',
  '05': 'Independent school districts',
  '06': 'Public housing authorities',
  '07': 'Native American tribal governments',
  '08': 'Public and State controlled institutions of higher education',
  '11': 'Private institutions of higher education',
  '12': 'Nonprofits with 501(c)(3) status',
  '13': 'Nonprofits without 501(c)(3) status',
  '20': 'Private sector',
  '21': 'Individuals',
  '22': 'For-profit organizations',
  '23': 'Small businesses',
  '25': 'Others',
  '99': 'Unrestricted',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Parse a Grants.gov date string (MMDDYYYY) to a plain "YYYY-MM-DD" date string.
 * Returns null on invalid/missing input.
 * Must return a date string (not a timestamp) to match the Postgres `date` column type.
 */
function parseGrantsGovDate(dateStr: string): string | null {
  if (!dateStr || dateStr.length < 8) return null;
  const mm = dateStr.slice(0, 2);
  const dd = dateStr.slice(2, 4);
  const yyyy = dateStr.slice(4, 8);
  const date = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);
  return isNaN(date.getTime()) ? null : `${yyyy}-${mm}-${dd}`;
}

/**
 * Map eligibility codes (space- or comma-separated) to a human-readable string.
 * Falls back to the raw value if a code is unknown.
 */
function mapEligibility(codes: string, additional: string): string {
  if (!codes && !additional) return 'See opportunity for eligibility details.';

  const parts: string[] = [];

  if (codes) {
    const mapped = codes
      .split(/[\s,]+/)
      .map(c => ELIGIBILITY_MAP[c.trim()] ?? c.trim())
      .filter(Boolean);
    if (mapped.length) parts.push(mapped.join(', '));
  }

  if (additional && additional.trim()) {
    parts.push(additional.trim());
  }

  return parts.join('. ') || 'See opportunity for eligibility details.';
}

/** Locate the newest GrantsDBExtract*.zip in the seed/ directory. */
function findZipPath(): string | null {
  const seedDir = path.resolve(__dirname, '..', 'seed');
  if (!fs.existsSync(seedDir)) return null;

  const zips = fs
    .readdirSync(seedDir)
    .filter(f => /^GrantsDBExtract.*\.zip$/i.test(f))
    .sort()
    .reverse(); // newest first (by filename date)

  return zips.length ? path.join(seedDir, zips[0]) : null;
}

// ─── Raw record type (what the SAX parser accumulates) ────────────────────────

interface RawRecord {
  OpportunityID: string;
  OpportunityTitle: string;
  OpportunityStatus: string;   // 'Posted' | 'Closed' | 'Archived' | 'Forecasted'
  AgencyName: string;
  Description: string;
  PostDate: string;
  CloseDate: string;
  ArchiveDate: string;
  AwardCeiling: string;
  AwardFloor: string;
  CFDANumbers: string;
  EligibleApplicants: string;
  AdditionalInformationOnEligibility: string;
  CategoryOfFundingActivity: string;
  FundingInstrumentType: string;
  URI: string;
}

// ─── Normalization ────────────────────────────────────────────────────────────

function normalizeRecord(raw: Partial<RawRecord>): NormalizedGrant | null {
  const id = raw.OpportunityID?.trim();
  const title = raw.OpportunityTitle?.trim();
  const funder = raw.AgencyName?.trim();

  // Skip records with no usable title or ID
  if (!id || !title) return null;

  // Only ingest actively posted opportunities — skip Closed, Archived, Forecasted, etc.
  const status = raw.OpportunityStatus?.trim();
  if (status && status !== 'Posted') return null;

  // Normalize funding type; skip procurement contracts (government purchasing vehicles,
  // not grants nonprofits can apply to — mirrors the filter in server.ts and the frontend)
  const fundingType = FUNDING_TYPE_MAP[raw.FundingInstrumentType?.trim() ?? '']
    ?? raw.FundingInstrumentType?.trim()
    ?? null;
  if (fundingType === 'procurement_contract') return null;

  const slug = generateGrantsGovSlug(funder ?? 'federal-grant', title, id);
  const deadline = parseGrantsGovDate(raw.CloseDate ?? '');
  const ceiling = parseInt(raw.AwardCeiling ?? '', 10);
  const floor   = parseInt(raw.AwardFloor  ?? '', 10);
  const category = raw.CategoryOfFundingActivity
    ? (CATEGORY_MAP[raw.CategoryOfFundingActivity.trim()] ?? raw.CategoryOfFundingActivity.trim())
    : null;

  const eligibility = mapEligibility(
    raw.EligibleApplicants ?? '',
    raw.AdditionalInformationOnEligibility ?? ''
  );

  const source_url = raw.URI?.trim() ||
    `https://www.grants.gov/web/grants/view-opportunity.html?oppId=${id}`;

  const now = new Date().toISOString();

  return {
    id: randomUUID(),
    title,
    funder: funder ?? 'Federal Grant',
    description: stripHtml(raw.Description?.trim() || 'See opportunity for full description.'),
    eligibility,
    deadline,
    amount_min: isNaN(floor)    || floor    === 0 ? null : floor,
    amount_max: isNaN(ceiling)  || ceiling  === 0 ? null : ceiling,
    category,
    source: SOURCE,
    source_url,
    slug,
    cfda_number: raw.CFDANumbers?.trim() || null,
    state_code: null,
    country_code: 'US',
    eligible_states: [],
    eligible_countries: ['US'],
    grant_status: 'active',
    last_synced_at: now,
    posted_date:  parseGrantsGovDate(raw.PostDate    ?? ''),
    archive_date: parseGrantsGovDate(raw.ArchiveDate ?? ''),
    funding_type: fundingType,
  };
}

// ─── Batch upsert ─────────────────────────────────────────────────────────────

async function upsertBatch(
  supabase: SupabaseClient,
  batch: NormalizedGrant[]
): Promise<{ upserted: number; errors: number }> {
  if (!batch.length) return { upserted: 0, errors: 0 };

  // Strip `id` from the payload so the DB default (gen_random_uuid()) assigns UUIDs
  // for new rows. On slug conflict the DO UPDATE SET won't touch `id`, keeping
  // existing grant UUIDs stable across re-ingest runs.
  const rows = batch.map(({ id: _id, ...rest }) => rest);

  const { error } = await supabase
    .from('grants')
    .upsert(rows, { onConflict: 'slug' });

  if (error) {
    console.error('[GrantsGovAdapter] upsert error:', error.message);
    return { upserted: 0, errors: batch.length };
  }
  return { upserted: batch.length, errors: 0 };
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Run the Grants.gov ingestion from the local ZIP file.
 *
 * @param supabase  Service-role Supabase client (bypasses RLS).
 * @param onProgress  Called every BATCH_SIZE records with running totals.
 * @returns Aggregate result after all records are processed.
 */
export async function runGrantsGovIngestion(
  supabase: SupabaseClient,
  onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
): Promise<IngestResult> {
  const startedAt = Date.now();

  const zipPath = findZipPath();
  if (!zipPath) {
    throw new Error(
      'No GrantsDBExtract*.zip found in seed/. ' +
      'Download the latest extract from https://www.grants.gov/xml-extract.html'
    );
  }

  // Open the ZIP central directory first (fast seek — doesn't read the whole file).
  // Then stream the XML entry directly. This avoids the backpressure issue with
  // unzipper.Parse() where the ParseStream's readable side can stall if nothing
  // consumes it, preventing the 'entry' event from ever firing.
  const zipDir = await unzipper.Open.file(zipPath);
  const xmlEntry = zipDir.files.find((f: any) => (f.path as string).endsWith('.xml'));

  if (!xmlEntry) {
    throw new Error(`No .xml file found inside ${path.basename(zipPath)}`);
  }

  const xmlSizeMB = ((xmlEntry as any).uncompressedSize / 1024 / 1024).toFixed(1);
  console.log(`[GrantsGovAdapter] XML entry: ${xmlEntry.path} (${xmlSizeMB} MB uncompressed)`);

  let totalProcessed = 0;
  let totalUpserted = 0;
  let totalErrors = 0;

  await new Promise<void>((resolve, reject) => {
    const batch: NormalizedGrant[] = [];
    let pendingFlush: Promise<void> = Promise.resolve();

    // SAX parser state.
    // xmlns: false — disables namespace processing so element names are reported
    // as plain local names (e.g. "OpportunitySynopsisDetail_1_0") rather than
    // Clark-notation namespace-qualified names. The Grants.gov XML declares a
    // default namespace on <Grants> which would otherwise break RECORD_ELEMENTS matching.
    const parser = new SaxesParser({ xmlns: false });
    let currentTag = '';
    let inRecord = false;
    let current: Partial<RawRecord> = {};

    // Flush current batch to Supabase, waiting for any previous flush to finish
    const flush = async (force = false) => {
      if (!force && batch.length < BATCH_SIZE) return;
      if (!batch.length) return;
      const toFlush = batch.splice(0, batch.length);
      pendingFlush = pendingFlush.then(async () => {
        const { upserted, errors } = await upsertBatch(supabase, toFlush);
        totalUpserted += upserted;
        totalErrors += errors;
        onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });
      });
    };

    parser.on('opentag', (node) => {
      currentTag = node.name;
      if (RECORD_ELEMENTS.has(node.name)) {
        inRecord = true;
        current = {};
      }
    });

    parser.on('text', (text) => {
      if (!inRecord) return;
      const t = text.trim();
      if (!t) return;
      // Append in case text is emitted in multiple chunks for the same element
      (current as any)[currentTag] = ((current as any)[currentTag] ?? '') + t;
    });

    parser.on('closetag', (node) => {
      const name = typeof node === 'string' ? node : (node as any).name;
      if (RECORD_ELEMENTS.has(name)) {
        inRecord = false;
        totalProcessed++;
        if (totalProcessed % 5000 === 0) {
          console.log(`[GrantsGovAdapter] Parsed ${totalProcessed} records (upserted=${totalUpserted})...`);
        }
        const grant = normalizeRecord(current);
        if (grant) {
          batch.push(grant);
          if (batch.length >= BATCH_SIZE) flush();
        }
        current = {};
      }
    });

    parser.on('error', (err) => {
      console.error('[GrantsGovAdapter] SAX error:', err);
      // Non-fatal: continue parsing
    });

    // Stream the XML entry directly from the ZIP central directory entry
    const xmlStream = (xmlEntry as any).stream();
    xmlStream.on('data', (chunk: Buffer) => parser.write(chunk.toString('utf8')));
    xmlStream.on('end', async () => {
      try {
        parser.close();
        await flush(true);    // flush final partial batch
        await pendingFlush;   // wait for all in-flight upserts
        resolve();
      } catch (err) {
        reject(err);
      }
    });
    xmlStream.on('error', reject);
  });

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
