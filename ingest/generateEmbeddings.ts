/**
 * generateEmbeddings
 *
 * Generates Gemini vector embeddings (`text-embedding-004`, 768 dimensions)
 * for all grants in the `grants` table that don't yet have one.
 *
 * Calls the Google AI REST API directly (bypassing the @google/genai SDK)
 * because the SDK v0.3.0 routes embedContent to `batchEmbedContents` which
 * is not supported for text-embedding-004. The direct REST call uses the
 * correct `embedContent` endpoint per text.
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
const EMBED_BATCH   = 50;   // texts per batchEmbedContents call
const FETCH_BATCH   = 500;  // rows per Supabase SELECT
const RATE_DELAY_MS = 500;  // pause between API batches

// Google AI REST endpoint for batch embedding
const GEMINI_BATCH_EMBED_URL = (apiKey: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents?key=${apiKey}`;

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

// ─── Direct REST call — bypasses SDK batchEmbedContents routing issues ────────

async function batchEmbed(texts: string[], apiKey: string): Promise<number[][]> {
  const body = {
    requests: texts.map(text => ({
      model: `models/${MODEL}`,
      content: { parts: [{ text }] },
      taskType: 'SEMANTIC_SIMILARITY',
    })),
  };

  const res = await fetch(GEMINI_BATCH_EMBED_URL(apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`got status: ${res.status} ${res.statusText}. ${errText}`);
  }

  const data = await res.json() as { embeddings: Array<{ values: number[] }> };
  return (data.embeddings ?? []).map(e => e.values ?? []);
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
      `(offset=${offset}, total embedded so far=${totalUpserted})`
    );

    // Process in sub-batches for the Gemini API
    for (let i = 0; i < grants.length; i += EMBED_BATCH) {
      const batch = grants.slice(i, i + EMBED_BATCH);
      totalProcessed += batch.length;

      const texts = batch.map(buildEmbedText);

      let embeddings: number[][];
      try {
        embeddings = await batchEmbed(texts, apiKey);
      } catch (err: any) {
        console.error('[GenerateEmbeddings] Gemini API error:', err.message);
        totalErrors += batch.length;
        onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });
        continue;
      }

      // Write embeddings back — update embedding column only
      const updates = batch
        .map((grant, idx) => ({
          id:        grant.id,
          embedding: embeddings[idx],
        }))
        .filter(u => u.embedding && u.embedding.length === 768);

      if (updates.length !== batch.length) {
        console.warn(
          `[GenerateEmbeddings] ${batch.length - updates.length} embeddings skipped (wrong dimension)`
        );
      }

      const results = await Promise.all(
        updates.map(u =>
          supabase
            .from('grants')
            .update({ embedding: u.embedding })
            .eq('id', u.id)
        )
      );

      const chunkErrors = results.filter(r => r.error).length;
      if (chunkErrors > 0) {
        const firstErr = results.find(r => r.error)!.error!;
        console.error('[GenerateEmbeddings] DB update error:', firstErr.message);
        totalErrors   += chunkErrors;
        totalUpserted += updates.length - chunkErrors;
      } else {
        totalUpserted += updates.length;
      }

      onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });

      // Rate-limit pause between Gemini batches (skip after last)
      const isLastBatch = i + EMBED_BATCH >= grants.length;
      if (!isLastBatch) {
        await new Promise(r => setTimeout(r, RATE_DELAY_MS));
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
