/**
 * cleanHtmlDescriptions
 *
 * One-time / on-demand maintenance job that strips HTML tags from grant
 * descriptions already stored in the `grants` table.
 *
 * This handles records ingested before HTML stripping was added to the
 * adapters. Future ingestion runs apply stripHtml() at normalize time,
 * so this job only needs to be re-run after the initial clean.
 *
 * Run from the Admin › Ingestion page → "Clean HTML Descriptions".
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngestResult } from './types.js';
import { stripHtml } from './htmlUtils.js';

const SOURCE = 'clean_html';
const FETCH_BATCH  = 500;  // rows per SELECT
const UPDATE_BATCH = 100;  // rows per UPDATE

// ─── Main export ──────────────────────────────────────────────────────────────

export async function runCleanHtmlDescriptions(
  supabase: SupabaseClient,
  onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
): Promise<IngestResult> {
  const startedAt = Date.now();
  let totalProcessed = 0;
  let totalUpserted  = 0;
  let totalErrors    = 0;
  let offset = 0;

  console.log('[CleanHtml] Scanning grants table for HTML in descriptions...');

  while (true) {
    // Fetch a batch of grants that may contain HTML
    const { data, error } = await supabase
      .from('grants')
      .select('id, description')
      .like('description', '%<%')         // only rows with HTML tags
      .range(offset, offset + FETCH_BATCH - 1);

    if (error) {
      console.error('[CleanHtml] Fetch error:', error.message);
      totalErrors += FETCH_BATCH;
      break;
    }

    if (!data || data.length === 0) break;  // all done

    // Strip HTML from each row
    const dirty = data.filter(r => r.description?.includes('<'));
    totalProcessed += dirty.length;

    // Update in sub-batches
    for (let i = 0; i < dirty.length; i += UPDATE_BATCH) {
      const chunk = dirty.slice(i, i + UPDATE_BATCH);
      const updates = chunk.map(r => ({
        id: r.id,
        description: stripHtml(r.description),
      }));

      const { error: upErr } = await supabase
        .from('grants')
        .upsert(updates, { onConflict: 'id' });

      if (upErr) {
        console.error('[CleanHtml] Update error:', upErr.message);
        totalErrors += chunk.length;
      } else {
        totalUpserted += chunk.length;
      }

      onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });
    }

    if (data.length < FETCH_BATCH) break;  // last page
    offset += FETCH_BATCH;
  }

  const totalSkipped = totalProcessed - totalUpserted - totalErrors;
  console.log(
    `[CleanHtml] Done — cleaned=${totalUpserted} errors=${totalErrors} in ${Date.now() - startedAt}ms`
  );

  return {
    source: SOURCE,
    total_processed: totalProcessed,
    total_upserted:  totalUpserted,
    total_skipped:   totalSkipped < 0 ? 0 : totalSkipped,
    total_errors:    totalErrors,
    duration_ms:     Date.now() - startedAt,
    completed_at:    new Date().toISOString(),
  };
}
