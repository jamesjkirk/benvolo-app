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
 * Rate-limit strategy:
 *   - SDK_BATCH  = 50 texts per embedContent call (reduces token-per-minute usage)
 *   - ROUND_DELAY_MS = 2000ms between SDK calls (keeps well under free-tier TPM limits)
 *   - Exponential backoff on 429 / 503 / network errors (up to MAX_RETRIES attempts)
 *
 * DB write strategy:
 *   - DB_CONCURRENCY = 5 parallel UPDATE calls at a time (avoids saturating Supabase
 *     connection pool which causes statement timeouts and 502 Bad Gateway errors)
 *   - Retry on transient DB errors (timeout, 502) with backoff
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

const SOURCE          = 'generate_embeddings';
const MODEL           = 'gemini-embedding-001';
const EMBED_DIM       = 768;   // outputDimensionality — matches our vector(768) schema
const SDK_BATCH       = 50;    // texts per embedContent call (smaller = lower TPM usage)
const FETCH_BATCH     = 500;   // rows fetched per loop iteration
const DB_CONCURRENCY  = 5;     // max parallel Supabase UPDATE calls (avoids pool exhaustion)
const ROUND_DELAY_MS  = 2000;  // ms between SDK calls (rate-limit buffer)
const MAX_RETRIES     = 4;     // max retries for transient errors

// ─── Retry helper ─────────────────────────────────────────────────────────────

/**
 * Run `fn` with exponential backoff on transient errors.
 * Retryable: 429, 500, 502, 503, timeout, ECONNRESET, ETIMEDOUT.
 * Non-retryable errors (4xx other than 429) are rethrown immediately.
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  label: string,
  maxRetries = MAX_RETRIES
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      const msg = String(err?.message ?? err ?? '');
      const status = err?.status ?? err?.code ?? 0;

      // Classify whether this error is worth retrying
      const isRateLimit = msg.includes('429') || status === 429 || msg.toLowerCase().includes('quota');
      const isTransient  =
        isRateLimit ||
        msg.includes('500') || msg.includes('502') || msg.includes('503') ||
        msg.toLowerCase().includes('timeout') ||
        msg.toLowerCase().includes('econnreset') ||
        msg.toLowerCase().includes('etimedout') ||
        msg.toLowerCase().includes('bad gateway') ||
        msg.toLowerCase().includes('canceling statement');

      if (attempt === maxRetries || !isTransient) throw err;

      // Rate-limit errors get a longer pause (Gemini suggests ~60s; we use 30s min)
      const baseDelay = isRateLimit ? 30_000 : 5_000;
      const delay = Math.min(baseDelay * Math.pow(2, attempt), 120_000); // cap at 2 min
      console.warn(
        `[GenerateEmbeddings] ${label} failed (attempt ${attempt + 1}/${maxRetries + 1}), ` +
        `retrying in ${Math.round(delay / 1000)}s: ${msg.slice(0, 120)}`
      );
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw new Error(`${label} failed after ${maxRetries + 1} attempts`);
}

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
  console.log(`[GenerateEmbeddings] Settings: SDK_BATCH=${SDK_BATCH} DB_CONCURRENCY=${DB_CONCURRENCY} ROUND_DELAY=${ROUND_DELAY_MS}ms`);

  while (true) {
    // Always fetch from offset 0 of the null-embedding set — as grants get embedded they
    // fall out of this filtered result set, so the next batch is always at position 0.
    let grants: any[] | null = null;
    try {
      const result = await withRetry(
        async () => {
          const r = await supabase
            .from('grants')
            .select('id, title, funder, category, description, eligibility')
            .is('embedding', null)
            .limit(FETCH_BATCH);
          if (r.error) throw r.error;
          return r.data;
        },
        'fetch grants'
      );
      grants = result;
    } catch (err: any) {
      console.error('[GenerateEmbeddings] Fetch error (non-retryable):', err.message);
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

      // ── Gemini embedding call (with retry) ──────────────────────────────────
      let embeddings: Array<{ values?: number[] }> = [];
      try {
        const response = await withRetry(
          () => genAI.models.embedContent({
            model: MODEL,
            contents: texts,
            config: { taskType: 'SEMANTIC_SIMILARITY', outputDimensionality: EMBED_DIM },
          }),
          `embedContent(${batch.length} texts)`
        );
        embeddings = response.embeddings ?? [];
      } catch (err: any) {
        console.error('[GenerateEmbeddings] Embedding failed after retries:', err?.message);
        totalErrors += batch.length;
        onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });
        await new Promise(r => setTimeout(r, ROUND_DELAY_MS));
        continue;
      }

      // ── Validate embeddings ─────────────────────────────────────────────────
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

      // ── DB writes in small concurrent groups (avoids connection pool exhaustion) ──
      if (updates.length > 0) {
        for (let k = 0; k < updates.length; k += DB_CONCURRENCY) {
          const group = updates.slice(k, k + DB_CONCURRENCY);
          const results = await Promise.allSettled(
            group.map(u =>
              withRetry(
                async () => {
                  const { error } = await supabase
                    .from('grants')
                    .update({ embedding: u.embedding })
                    .eq('id', u.id);
                  if (error) throw error;
                },
                `DB update ${u.id}`,
                3   // fewer retries for DB ops
              )
            )
          );

          for (const result of results) {
            if (result.status === 'fulfilled') {
              totalUpserted++;
            } else {
              totalErrors++;
              console.error('[GenerateEmbeddings] DB update failed:', result.reason?.message ?? result.reason);
            }
          }
        }
      }

      onProgress?.({ processed: totalProcessed, upserted: totalUpserted, errors: totalErrors });

      // Pause between SDK calls — skip delay on the last batch of this FETCH cycle
      const isLastBatch = i + SDK_BATCH >= grants.length;
      if (!isLastBatch) {
        await new Promise(r => setTimeout(r, ROUND_DELAY_MS));
      }
    }
  }

  const totalSkipped = totalProcessed - totalUpserted - totalErrors;
  console.log(
    `[GenerateEmbeddings] Done — embedded=${totalUpserted} errors=${totalErrors} ` +
    `skipped=${Math.max(0, totalSkipped)} in ${Math.round((Date.now() - startedAt) / 1000)}s`
  );

  return {
    source:          SOURCE,
    total_processed: totalProcessed,
    total_upserted:  totalUpserted,
    total_skipped:   Math.max(0, totalSkipped),
    total_errors:    totalErrors,
    duration_ms:     Date.now() - startedAt,
    completed_at:    new Date().toISOString(),
  };
}
