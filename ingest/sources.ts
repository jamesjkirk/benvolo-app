/**
 * Adapter registry.
 *
 * Maps source keys used in the API route (/api/admin/ingest/:source)
 * to their runner functions and human-readable metadata.
 *
 * type 'source'      — ingests data from an external grant source
 * type 'maintenance' — post-processing jobs (clean, embed, etc.)
 *
 * Add new adapters here as they are built.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngestResult } from './types.js';
import { runGrantsGovIngestion } from './GrantsGovAdapter.js';
import { runSimplerGrantsGovIngestion } from './SimplerGrantsGovAdapter.js';
import { runProPublica990PFIngestion } from './ProPublica990PFAdapter.js';
import { runCleanHtmlDescriptions } from './cleanHtmlDescriptions.js';
import { runGenerateEmbeddings } from './generateEmbeddings.js';

export interface AdapterMeta {
  key: string;
  label: string;
  description: string;
  /** 'source' = ingest from external data; 'maintenance' = post-processing */
  type: 'source' | 'maintenance';
  run: (
    supabase: SupabaseClient,
    onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
  ) => Promise<IngestResult>;
}

export const ADAPTERS: Record<string, AdapterMeta> = {
  // ── Data sources ────────────────────────────────────────────────────────────
  grants_gov: {
    key: 'grants_gov',
    label: 'Grants.gov (XML extract)',
    description:
      'Parses the bulk XML extract from grants.gov/xml-extract.html. ' +
      'Requires GrantsDBExtract*.zip in seed/. ~50K+ opportunities.',
    type: 'source',
    run: runGrantsGovIngestion,
  },
  simpler_grants_gov: {
    key: 'simpler_grants_gov',
    label: 'Simpler.Grants.gov (REST API)',
    description:
      'Fetches open opportunities from the Simpler.Grants.gov REST API. ' +
      'Requires SIMPLER_GRANTS_GOV_API_KEY in .env. ~1,500 open opportunities.',
    type: 'source',
    run: runSimplerGrantsGovIngestion,
  },
  irs_990pf: {
    key: 'irs_990pf',
    label: 'Private Foundations (ProPublica 990-PF)',
    description:
      'Surfaces active private foundations in WA, NC, and VA using ' +
      'ProPublica Nonprofit Explorer 990-PF data. No API key required. ' +
      'Each foundation is shown as a funding opportunity with a link to contact them directly.',
    type: 'source',
    run: runProPublica990PFIngestion,
  },

  // ── Maintenance ─────────────────────────────────────────────────────────────
  clean_html: {
    key: 'clean_html',
    label: 'Clean HTML Descriptions',
    description:
      'Strips HTML tags and entities from grant descriptions already in the DB. ' +
      'Run once after initial ingestion, then before generating embeddings.',
    type: 'maintenance',
    run: runCleanHtmlDescriptions,
  },
  generate_embeddings: {
    key: 'generate_embeddings',
    label: 'Generate Embeddings',
    description:
      'Generates Gemini gemini-embedding-001 vectors (768d) for all grants ' +
      'without an embedding. Required for AI semantic matching. ' +
      'Run after ingestion and HTML cleaning.',
    type: 'maintenance',
    run: runGenerateEmbeddings,
  },
};

export const ADAPTER_KEYS = Object.keys(ADAPTERS) as (keyof typeof ADAPTERS)[];
