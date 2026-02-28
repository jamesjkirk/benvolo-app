/**
 * Adapter registry.
 *
 * Maps source keys used in the API route (/api/admin/ingest/:source)
 * to their runner functions and human-readable metadata.
 *
 * Add new adapters here as they are built.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngestResult } from './types.js';
import { runGrantsGovIngestion } from './GrantsGovAdapter.js';
import { runSimplerGrantsGovIngestion } from './SimplerGrantsGovAdapter.js';

export interface AdapterMeta {
  key: string;
  label: string;
  description: string;
  run: (
    supabase: SupabaseClient,
    onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
  ) => Promise<IngestResult>;
}

export const ADAPTERS: Record<string, AdapterMeta> = {
  grants_gov: {
    key: 'grants_gov',
    label: 'Grants.gov (XML extract)',
    description:
      'Parses the bulk XML extract from grants.gov/xml-extract.html. ' +
      'Requires GrantsDBExtract*.zip in seed/. ~50K+ opportunities.',
    run: runGrantsGovIngestion,
  },
  simpler_grants_gov: {
    key: 'simpler_grants_gov',
    label: 'Simpler.Grants.gov (REST API)',
    description:
      'Fetches opportunities from the Simpler.Grants.gov REST API. ' +
      'Requires SIMPLER_GRANTS_GOV_API_KEY in .env. ~1,500+ opportunities.',
    run: runSimplerGrantsGovIngestion,
  },
};

export const ADAPTER_KEYS = Object.keys(ADAPTERS) as (keyof typeof ADAPTERS)[];
