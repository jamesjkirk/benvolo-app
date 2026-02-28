/**
 * generateEmbeddings
 *
 * Generates Gemini vector embeddings (`text-embedding-004`, 768 dimensions)
 * for all grants in the `grants` table that don't yet have one.
 *
 * Embedding text format:
 *   Title: {title}
 *   Funder: {funder}
 *   Category: {category}
 *   Description: {description (truncated to 3000 chars)}
 *   Eligibility: {eligibility (truncated to 500 chars)}
 *
 * Batched at EMBED_BATCH_SIZE per Gemini API call. The Gemini embedding API
 * accepts an array of `contents` strings and returns one embedding per item.
 *
 * Run from Admin › Ingestion → "Generate Embeddings" after ingestion completes
 * and after HTML has been cleaned.
 *
 * Prerequisite: GEMINI_API_KEY must be set in .env.
 */

import { GoogleGenAI } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngestResult } from './types.js';

const SOURCE        = 'generate_embeddings';
const MODEL         = 'text-embedding-004';
const EMBED_BATCH   = 50;   // texts per Gemini API call (generous limit)
const FETCH_BATCH   = 500;  // rows per Supabase SELECT
const RATE_DELAY_MS = 500;  // pause between Gemini batches (~2 req/s)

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

  // apiVersion: 'v1' — text-embedding-004 is only available on the stable v1
  // API. The SDK defaults to v1beta where the model is not found.
  const genAI = new GoogleGenAI({ apiKey, apiVersion: 'v1' });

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
        const response = await genAI.models.embedContent({
          model: MODEL,
          contents: texts,
          config: { taskType: 'SEMANTIC_SIMILARITY' },
        });

        embeddings = (response.embeddings ?? []).map(e => e.values ?? []);
      } catch (err: any) {
        console.error('[GenerateEmbeddings] Gemini API error:', err.message);
        totalErrors += batch.length;
        onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });
        continue;
      }

      // Write embeddings back — one update per row (Supabase vector column)
      const updates = batch
        .map((grant, idx) => ({
          id:        grant.id,
          embedding: embeddings[idx],
        }))
        .filter(u => u.embedding && u.embedding.length === 768);

      if (updates.length !== batch.length) {
        console.warn(
          `[GenerateEmbeddings] ${batch.length - updates.length} embeddings had wrong dimension — skipped`
        );
      }

      const { error: upErr } = await supabase
        .from('grants')
        .upsert(updates, { onConflict: 'id' });

      if (upErr) {
        console.error('[GenerateEmbeddings] Upsert error:', upErr.message);
        totalErrors += batch.length;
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
