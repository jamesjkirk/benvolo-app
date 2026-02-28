/**
 * generateEmbeddings
 *
 * Generates Gemini vector embeddings (`text-embedding-004`, 768 dimensions)
 * for all grants in the `grants` table that don't yet have one.
 *
 * Uses the Google AI REST API directly (bypassing the @google/genai SDK which
 * routes to batchEmbedContents — not supported for text-embedding-004).
 *
 * text-embedding-004 only supports the single `embedContent` endpoint.
 * We run EMBED_BATCH calls in parallel per round so throughput is still good
 * (~50 concurrent calls finish in ~1–2s, well within the free-tier rate limit
 * of 1,500 requests/minute for embedding models).
 *
 * Embedding text format:
 *   Title: {title}
 *   Funder: {funder}
 *   Category: {category}
 *   Description: {description (truncated to 3000 chars)}
 *   Eligibility: {eligibility (truncated to 500 chars)}
 *
 * Run from Admin › Ingestion → "Generate Embeddings" after ingestion completes
 * and after HTML has been cleaned.
 *
 * Prerequisite: GEMINI_API_KEY must be set in .env.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngestResult } from './types.js';

const SOURCE        = 'generate_embeddings';
const MODEL         = 'text-embedding-004';
const EMBED_BATCH   = 50;   // parallel embedContent calls per round
const FETCH_BATCH   = 500;  // rows per Supabase SELECT
const ROUND_DELAY_MS = 200; // brief pause between parallel rounds

// ─── Text builder ─────────────────────────────────────────────────────────────

function buildEmbedText(grant: {
  title: string;
  funder: string | null;
  category: string | null;
  description: string;
  eligibility: string;
}): string {
  return [
    `Title: ${grant.title}`,
    `Funder: ${grant.funder ?? 'Unknown'}`,
    `Category: ${grant.category ?? 'General'}`,
    `Description: ${(grant.description ?? '').slice(0, 3000)}`,
    `Eligibility: ${(grant.eligibility ?? '').slice(0, 500)}`,
  ].join('\n');
}

// ─── Single embedContent REST call ────────────────────────────────────────────
// text-embedding-004 supports embedContent (single text) but NOT batchEmbedContents.
// Running them in parallel via Promise.all gives equivalent throughput.

async function embedOne(text: string, apiKey: string): Promise<number[]> {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${MODEL}`,
      content: { parts: [{ text }] },
      taskType: 'SEMANTIC_SIMILARITY',
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`got status: ${res.status} ${res.statusText}. ${errText}`);
  }

  const data = await res.json() as { embedding: { values: number[] } };
  return data.embedding?.values ?? [];
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function runGenerateEmbeddings(
  supabase: SupabaseClient,
  onProgress?: (p: { processed: number; upserted: number; errors: number }) => void
): Promise<IngestResult> {
  const startedAt = Date.now();

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set — cannot generate embeddings.');
  }

  let totalProcessed = 0;
  let totalUpserted  = 0;
  let totalErrors    = 0;
  let offset = 0;

  console.log('[GenerateEmbeddings] Starting embedding generation...');

  while (true) {
    // Fetch grants without embeddings
    const { data: grants, error: fetchErr } = await supabase
      .from('grants')
      .select('id, title, funder, category, description, eligibility')
      .is('embedding', null)
      .range(offset, offset + FETCH_BATCH - 1);

    if (fetchErr) {
      console.error('[GenerateEmbeddings] Fetch error:', fetchErr.message);
      totalErrors += FETCH_BATCH;
      break;
    }

    if (!grants || grants.length === 0) break;  // all grants embedded

    console.log(
      `[GenerateEmbeddings] Processing ${grants.length} grants ` +
      `(offset=${offset}, embedded so far=${totalUpserted})`
    );

    // Process in parallel batches
    for (let i = 0; i < grants.length; i += EMBED_BATCH) {
      const batch = grants.slice(i, i + EMBED_BATCH);
      totalProcessed += batch.length;

      // Run all embedContent calls in parallel — one per grant
      const results = await Promise.allSettled(
        batch.map(grant => embedOne(buildEmbedText(grant), apiKey))
      );

      // Pair results with grants; collect successful embeddings for DB write
      const updates: { id: string; embedding: number[] }[] = [];
      let batchErrors = 0;

      for (let j = 0; j < results.length; j++) {
        const result = results[j];
        if (result.status === 'fulfilled' && result.value.length === 768) {
          updates.push({ id: batch[j].id, embedding: result.value });
        } else {
          batchErrors++;
          if (result.status === 'rejected') {
            // Log first error only to avoid flooding
            if (batchErrors === 1) {
              console.error('[GenerateEmbeddings] Embed error:', result.reason?.message);
            }
          } else {
            console.warn(
              `[GenerateEmbeddings] Wrong dimension for grant ${batch[j].id}: ` +
              `got ${result.status === 'fulfilled' ? result.value.length : 0}, expected 768`
            );
          }
        }
      }

      totalErrors += batchErrors;

      // Write successful embeddings back — update only the embedding column
      if (updates.length > 0) {
        const dbResults = await Promise.all(
          updates.map(u =>
            supabase
              .from('grants')
              .update({ embedding: u.embedding })
              .eq('id', u.id)
          )
        );

        const dbErrors = dbResults.filter(r => r.error).length;
        if (dbErrors > 0) {
          const firstErr = dbResults.find(r => r.error)!.error!;
          console.error('[GenerateEmbeddings] DB update error:', firstErr.message);
          totalErrors   += dbErrors;
          totalUpserted += updates.length - dbErrors;
        } else {
          totalUpserted += updates.length;
        }
      }

      onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });

      // Brief pause between parallel rounds to stay well within rate limits
      const isLastBatch = i + EMBED_BATCH >= grants.length;
      if (!isLastBatch) {
        await new Promise(r => setTimeout(r, ROUND_DELAY_MS));
      }
    }

    if (grants.length < FETCH_BATCH) break;  // last page
    offset += FETCH_BATCH;
  }

  const totalSkipped = totalProcessed - totalUpserted - totalErrors;
  console.log(
    `[GenerateEmbeddings] Done — embedded=${totalUpserted} errors=${totalErrors} ` +
    `in ${Math.round((Date.now() - startedAt) / 1000)}s`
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
