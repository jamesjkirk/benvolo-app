/**
 * generateEmbeddings
 *
 * Generates Gemini vector embeddings (`gemini-embedding-001`, 768 dimensions)
 * for all grants in the `grants` table that don't yet have one.
 *
 * Uses the @google/genai SDK's embedContent with an array of strings —
 * the SDK handles internal batching automatically.
 *
 * We use `outputDimensionality: 768` (Matryoshka truncation) to keep the
 * vector size compatible with our existing `vector(768)` pgvector schema.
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

import { GoogleGenAI } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngestResult } from './types.js';

const SOURCE         = 'generate_embeddings';
const MODEL          = 'gemini-embedding-001';
const EMBED_DIM      = 768;   // outputDimensionality — matches our vector(768) schema
const SDK_BATCH      = 100;   // texts per embedContent call (SDK handles internal batching)
const FETCH_BATCH    = 500;   // rows fetched per loop iteration (always from offset 0 of null-embedding set)
const ROUND_DELAY_MS = 500;   // pause between SDK calls to stay within rate limits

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

  const genAI = new GoogleGenAI({ apiKey });

  let totalProcessed = 0;
  let totalUpserted  = 0;
  let totalErrors    = 0;

  console.log('[GenerateEmbeddings] Starting embedding generation with gemini-embedding-001...');

  while (true) {
    // Always fetch from offset 0 of the null-embedding set — as grants get embedded they
    // fall out of this filtered result set, so the next batch is always at position 0.
    const { data: grants, error: fetchErr } = await supabase
      .from('grants')
      .select('id, title, funder, category, description, eligibility')
      .is('embedding', null)
      .limit(FETCH_BATCH);

    if (fetchErr) {
      console.error('[GenerateEmbeddings] Fetch error:', fetchErr.message);
      totalErrors += FETCH_BATCH;
      break;
    }

    if (!grants || grants.length === 0) break;  // all grants have embeddings

    console.log(
      `[GenerateEmbeddings] Processing ${grants.length} grants ` +
      `(embedded so far=${totalUpserted})`
    );

    // Split into SDK batches
    for (let i = 0; i < grants.length; i += SDK_BATCH) {
      const batch  = grants.slice(i, i + SDK_BATCH);
      const texts  = batch.map(buildEmbedText);
      totalProcessed += batch.length;

      try {
        // Pass an array of strings — the SDK handles batching internally
        const response = await genAI.models.embedContent({
          model: MODEL,
          contents: texts,
          config: {
            taskType: 'SEMANTIC_SIMILARITY',
            outputDimensionality: EMBED_DIM,
          },
        });

        const embeddings = response.embeddings ?? [];
        const updates: { id: string; embedding: number[] }[] = [];

        for (let j = 0; j < batch.length; j++) {
          const values = embeddings[j]?.values;
          if (values && values.length === EMBED_DIM) {
            updates.push({ id: batch[j].id, embedding: values });
          } else {
            totalErrors++;
            console.warn(
              `[GenerateEmbeddings] Unexpected dimension for grant ${batch[j].id}: ` +
              `got ${values?.length ?? 0}, expected ${EMBED_DIM}`
            );
          }
        }

        // Write successful embeddings to DB — update only the embedding column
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
      } catch (err: any) {
        console.error('[GenerateEmbeddings] SDK error:', err?.message ?? err);
        totalErrors += batch.length;
      }

      onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });

      // Brief pause between batches to respect rate limits
      const isLastBatch = i + SDK_BATCH >= grants.length;
      if (!isLastBatch) {
        await new Promise(r => setTimeout(r, ROUND_DELAY_MS));
      }
    }

  }

  const totalSkipped = totalProcessed - totalUpserted - totalErrors;
  console.log(
    `[GenerateEmbeddings] Done — embedded=${totalUpserted} errors=${totalErrors} ` +
    `in ${Math.round((Date.now() - startedAt) / 1000)}s`
  );

  return {
    source:          SOURCE,
    total_processed: totalProcessed,
    total_upserted:  totalUpserted,
    total_skipped:   totalSkipped < 0 ? 0 : totalSkipped,
    total_errors:    totalErrors,
    duration_ms:     Date.now() - startedAt,
    completed_at:    new Date().toISOString(),
  };
}
