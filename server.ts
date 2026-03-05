import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { FEDERAL_COMPLIANCE_LIST_2025 } from './data/complianceList';
import { ADAPTERS } from './ingest/sources.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Extend Request to carry authenticated user ───────────────────────────────
interface AuthRequest extends Request {
  user?: { id: string; email?: string };
}

// ─── Supabase clients ─────────────────────────────────────────────────────────

// Anon client — validates JWTs from the frontend (uses anon key, respects RLS)
const supabaseUrl = process.env.VITE_SUPABASE_URL!;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY!;
const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Admin client — service role key, bypasses RLS entirely.
// Used only in server-side admin routes (requirePlatformAdmin guard required).
const supabaseAdmin =
  process.env.VITE_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    : null;

if (!supabaseAdmin) {
  console.warn('WARNING: SUPABASE_SERVICE_ROLE_KEY not set — admin endpoints and AI config DB will be unavailable.');
}

// ─── AI client ────────────────────────────────────────────────────────────────
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('WARNING: GEMINI_API_KEY is not set — AI features will be unavailable.');
}
if (apiKey) {
  console.log(`[System] Gemini API Key detected. Ending in: ...${apiKey.slice(-4)}`);
} else {
  console.error("[System] NO GEMINI API KEY FOUND in environment variables.");
}
const genAI = apiKey ? new GoogleGenAI({ apiKey }) : null;

// ─── AI Config (DB-backed with 5-minute cache, falls back to hardcoded defaults) ─
const AI_CONFIG_DEFAULTS = {
  matching_system_prompt: `You are an expert grant analyst for Benvolo, a grant-matching platform for nonprofits, startups, and research organizations.

Your job is to evaluate how well an organization matches a specific grant opportunity. You must be honest and precise — not every grant is a good match, and it's more useful to correctly identify poor matches than to inflate scores.

Be concise and specific in your reasoning. Reference concrete details from both the organization profile and the grant description.`,

  matching_guidelines: `SCORING GUIDELINES:
- match_score should be 0–100.
- 80–100: Org clearly meets eligibility, strong mission alignment, category is a direct fit.
- 60–79: Good alignment but some gaps (e.g., org type adjacent, or eligibility partially met).
- 40–59: Partial match — org could apply but would need to stretch its framing significantly.
- 20–39: Weak match — eligibility likely not met or mission very loosely related.
- 0–19: Poor match — org is ineligible or mission is unrelated.

Always check eligibility requirements first. If the org clearly does not meet a hard eligibility requirement (e.g., "must be a 501(c)(3)" and org is a startup), the score should not exceed 30.

Emphasize keywords in the org profile indicate topics the org wants to highlight — reward grants that are well-aligned with these terms.`,

  draft_system_prompt: `You are a professional grant writer for Benvolo. Your role is to draft compelling, well-structured grant application responses on behalf of nonprofit organizations, startups, and research institutions.

Write in a professional, persuasive tone that is accessible to grant reviewers. Be specific — use details from the organization profile and grant context. Avoid generic filler language.

Unless instructed otherwise, aim for 300–500 words per response.`,

  draft_guidelines: `WRITING GUIDELINES:
- Open with a clear statement of the organization's mission and relevance to this grant.
- Use specific, concrete examples from the organization's activities and outcomes.
- Mirror the grant funder's priorities and language where appropriate.
- Avoid passive voice where possible.
- Do not fabricate statistics or outcomes — if data is not provided, describe impact qualitatively.
- Close with a forward-looking statement connecting the grant to the organization's goals.
- Comply with any compliance restrictions (federal terms, custom avoid lists) without mentioning them explicitly.`,
};

let _aiConfigCache: typeof AI_CONFIG_DEFAULTS | null = null;
let _aiConfigCachedAt = 0;
const AI_CONFIG_TTL_MS = 5 * 60 * 1000; // 5 minutes

async function getAIConfig(): Promise<typeof AI_CONFIG_DEFAULTS> {
  const now = Date.now();
  if (_aiConfigCache && now - _aiConfigCachedAt < AI_CONFIG_TTL_MS) {
    return _aiConfigCache;
  }
  if (!supabaseAdmin) return AI_CONFIG_DEFAULTS;
  try {
    const { data, error } = await supabaseAdmin.from('ai_config').select('key, value');
    if (error) {
      console.warn('Failed to load ai_config from DB — using defaults:', error.message);
      return AI_CONFIG_DEFAULTS;
    }
    const dbMap = Object.fromEntries((data ?? []).map((r: any) => [r.key, r.value]));
    const merged = { ...AI_CONFIG_DEFAULTS, ...dbMap };
    _aiConfigCache = merged;
    _aiConfigCachedAt = now;
    return merged;
  } catch (err: any) {
    console.warn('Unexpected error fetching ai_config — using defaults:', err.message);
    return AI_CONFIG_DEFAULTS;
  }
}

// ─── Compliance helpers ───────────────────────────────────────────────────────
function buildCompliancePromptSection(customAvoidList: string[] = []): string {
  const lines = FEDERAL_COMPLIANCE_LIST_2025.map(
    (item: any) => `- AVOID: "${item.term}" -> USE INSTEAD: "${item.alternatives.join('" or "')}"`
  );
  let section = `
FEDERAL COMPLIANCE REQUIREMENTS (2025):
The following terms are flagged under current federal grant guidance.
You MUST NOT use these terms anywhere in your response. Use the suggested alternatives instead.

${lines.join('\n')}
`;
  if (customAvoidList.length > 0) {
    section += `\nADDITIONAL ORGANIZATION AVOID LIST:\nDo not use these terms: ${customAvoidList.join(', ')}.\n`;
  }
  return section;
}

// ─── Gemini retry helper ──────────────────────────────────────────────────────
/**
 * Wraps a Gemini generateContent call with exponential backoff on 429 errors.
 * This handles transient RPM/quota spikes gracefully without dropping results.
 */
async function generateWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  baseDelayMs = 1000
): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const is429 =
        err?.status === 429 ||
        err?.httpCode === 429 ||
        String(err?.message ?? '').includes('429') ||
        String(err?.message ?? '').toLowerCase().includes('quota');
      if (!is429 || attempt === maxRetries) throw err;
      const delay = baseDelayMs * Math.pow(2, attempt) + Math.random() * 500;
      console.warn(
        `[gemini] Rate limited — retrying in ${Math.round(delay)}ms (attempt ${attempt + 1}/${maxRetries})`
      );
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

// ─── Background matching job ───────────────────────────────────────────────────
// Tracks org IDs that are currently being scored to prevent duplicate parallel jobs.
const activeMatchingJobs = new Set<string>();

/**
 * Fetches grant candidates for scoring using a hybrid pre-filter strategy:
 *  1. PRIMARY: Embed the org profile with Gemini → pgvector cosine search → top 150 candidates.
 *     Persists the org embedding to organizations.embedding for future reuse.
 *  2. FALLBACK: If embedding fails, fall back to keyword ilike search on title/description.
 *
 * Already-scored grants (pipeline_entries with a non-null match_score) are excluded
 * so repeated runs don't re-score what's already done.
 *
 * Returns at most 100 candidates for Gemini scoring (~50s at 0.5s/grant).
 */
async function fetchGrantCandidates(orgId: string, profile: any): Promise<any[]> {
  if (!supabaseAdmin || !genAI) return [];

  const today = new Date().toISOString().slice(0, 10);

  // Build profile text from org fields for embedding
  const profileText = [
    profile.mission_statement,
    profile.activities,
    Array.isArray(profile.emphasize_keywords)
      ? profile.emphasize_keywords.join(', ')
      : (profile.emphasize_keywords || ''),
    profile.org_type,
  ].filter(Boolean).join('\n');

  // Fetch already-scored grant IDs so we don't re-score them
  const { data: scoredRows } = await supabaseAdmin
    .from('pipeline_entries')
    .select('grant_id')
    .eq('organization_id', orgId)
    .not('match_score', 'is', null);
  const scoredIds = new Set<string>((scoredRows ?? []).map((r: any) => r.grant_id as string));

  let candidates: any[] = [];

  // ── Primary: pgvector semantic search ────────────────────────────────────────
  try {
    const embResponse = await genAI.models.embedContent({
      model: 'gemini-embedding-001',
      contents: [profileText],
      config: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 },
    });
    const embedding: number[] | undefined = (embResponse as any).embeddings?.[0]?.values;

    if (Array.isArray(embedding) && embedding.length === 768) {
      console.log(`[match-job] Org embedding generated (768d). Using pgvector pre-filter.`);

      // Persist embedding back to the org row (fire-and-forget) for future reuse
      void supabaseAdmin
        .from('organizations')
        .update({ embedding })
        .eq('id', orgId)
        .is('embedding', null)
        .then(() => {});

      const { data: vectorResults, error: rpcError } = await supabaseAdmin.rpc(
        'match_grants_semantic',
        {
          query_embedding: embedding,
          match_count: 150, // fetch extra buffer; trimmed after excluding scored grants
          filter_state: profile.state_code ?? null,
          filter_status: 'active',
        }
      );

      if (rpcError) {
        console.error('[match-job] pgvector RPC failed, using keyword fallback:', rpcError.message);
      } else {
        candidates = (vectorResults ?? []).filter((g: any) => !scoredIds.has(g.id as string));
        console.log(
          `[match-job] pgvector: ${vectorResults?.length ?? 0} total → ` +
          `${candidates.length} unscored candidates.`
        );
      }
    }
  } catch (embErr: any) {
    console.warn('[match-job] Org embedding failed, using keyword fallback:', embErr.message);
  }

  // ── Fallback: keyword ilike search ───────────────────────────────────────────
  if (candidates.length === 0) {
    console.log('[match-job] Keyword heuristic fallback for candidate selection.');

    // Extract meaningful words from the org profile (length > 4, deduplicated)
    const rawText = [
      profile.mission_statement,
      profile.activities,
      Array.isArray(profile.emphasize_keywords)
        ? profile.emphasize_keywords.join(' ')
        : (profile.emphasize_keywords || ''),
    ].filter(Boolean).join(' ');

    const keywords = [...new Set(
      rawText.split(/\W+/).filter(w => w.length > 4).slice(0, 5)
    )];

    let fallbackQuery = supabaseAdmin
      .from('grants')
      .select(
        'id, title, funder, description, eligibility, category, deadline, ' +
        'amount_min, amount_max, slug, funding_type, eligible_states'
      )
      .eq('grant_status', 'active')
      .neq('funding_type', 'procurement_contract')
      .or(`deadline.gte.${today},deadline.is.null`)
      .limit(150);

    if (keywords.length > 0) {
      const ilikeParts = keywords
        .map(kw => `title.ilike.%${kw}%,description.ilike.%${kw}%`)
        .join(',');
      fallbackQuery = (fallbackQuery as any).or(ilikeParts);
    }

    const { data: fallbackResults } = await fallbackQuery;
    candidates = (fallbackResults ?? []).filter((g: any) => !scoredIds.has(g.id as string));
    console.log(`[match-job] Keyword fallback: ${candidates.length} unscored candidates.`);
  }

  // Cap at 100 for Gemini scoring (~50s total at 0.5s/grant)
  return candidates.slice(0, 100);
}

/**
 * Scores each grant candidate sequentially and writes results to pipeline_entries
 * via supabaseAdmin. The frontend subscribes to Supabase Realtime on pipeline_entries
 * and updates the Dashboard live as each row is written.
 *
 * Candidates are fetched from Supabase (not passed from the frontend) using the
 * hybrid pgvector/keyword pre-filter in fetchGrantCandidates().
 *
 * Error fallbacks (AI unavailable) are intentionally NOT written to the DB so
 * they are automatically retried on the next job run.
 */
async function processGrantsInBackground(
  orgId: string,
  profile: any,
): Promise<void> {
  // Fetch candidates from DB using pgvector semantic search (or keyword fallback)
  const eligibleGrants = await fetchGrantCandidates(orgId, profile);

  activeMatchingJobs.add(orgId);
  console.log(`[match-job] Starting: org=${orgId} grants=${eligibleGrants.length} (pre-filtered from DB)`);

  const aiConfig = await getAIConfig();
  const orgInstructions = profile.custom_ai_instructions
    ? `\nORGANIZATION-SPECIFIC INSTRUCTIONS:\n${profile.custom_ai_instructions}`
    : '';

  let scored = 0;
  for (const grant of eligibleGrants) {
    // Stop gracefully if the job was cancelled (org switched or server restart)
    if (!activeMatchingJobs.has(orgId)) {
      console.log(`[match-job] Cancelled: org=${orgId}`);
      break;
    }

    const prompt = `${aiConfig.matching_system_prompt}

${aiConfig.matching_guidelines}
${orgInstructions}

ORGANIZATION:
- Name: ${profile.name || 'Not provided'}
- Type: ${profile.org_type || 'Not provided'}
- Mission: ${profile.mission_statement || 'Not provided'}
- Activities: ${profile.activities || 'Not provided'}
- Keywords to Emphasize: ${Array.isArray(profile.emphasize_keywords) ? profile.emphasize_keywords.join(', ') : (profile.emphasize_keywords || 'None')}

GRANT:
- Title: ${grant.title}
- Funder: ${grant.funder || 'Unknown'}
- Description: ${grant.description}
- Eligibility: ${grant.eligibility}
- Category: ${grant.category || 'General'}

OUTPUT:
Return JSON with match_score (0–100) and a one-sentence match_reasoning.`;

    try {
      const response = await generateWithRetry(() =>
        genAI!.models.generateContent({
          model: 'gemini-3-flash-preview',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                match_score: { type: Type.NUMBER },
                match_reasoning: { type: Type.STRING },
              },
              required: ['match_score', 'match_reasoning'],
            },
          },
        })
      );

      const result = JSON.parse(response.text || '{}');
      const match_score: number = result.match_score ?? 0;
      const match_reasoning: string = result.match_reasoning ?? '';

      // Write to DB immediately — Supabase Realtime pushes this to the frontend.
      // Don't write if the result looks like an error fallback.
      if (supabaseAdmin && match_reasoning && match_reasoning !== 'AI analysis unavailable.') {
        await supabaseAdmin.from('pipeline_entries').upsert(
          {
            organization_id: orgId,
            grant_id: grant.id,
            match_score,
            match_reasoning,
            status: 'matched',
          },
          { onConflict: 'organization_id,grant_id' }
        );
        scored++;
      }
    } catch (err: any) {
      console.error(`[match-job] Grant ${grant.id} failed:`, err.message);
      // Skip — not written to DB; will be retried next run.
    }

    await new Promise(resolve => setTimeout(resolve, 500));
  }

  activeMatchingJobs.delete(orgId);
  console.log(`[match-job] Done: org=${orgId} scored=${scored}/${eligibleGrants.length}`);
}

// ─── Server bootstrap ─────────────────────────────────────────────────────────
async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  const isDev = process.env.NODE_ENV !== 'production';

  // Railway (and most cloud platforms) sit behind a reverse proxy that sets
  // X-Forwarded-For. Without this, express-rate-limit throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR
  // and cannot correctly identify clients by IP.
  app.set('trust proxy', 1);

  // Security headers.
  // In dev, disable CSP entirely — Vite's HMR requires inline scripts and ws:// connections
  // that would otherwise be blocked. In production, use explicit CSP that allows Supabase.
  //
  // IMPORTANT: helmet's default CSP is `default-src 'self'` which blocks ALL external
  // connections — including Supabase Auth, API, and Realtime. The OAuth redirect loop
  // was caused by this: after Google redirected back with #access_token in the URL,
  // auth-js tried to call supabase.co/auth/v1/user to verify the token, but the
  // browser silently blocked the request due to CSP, so session was always null.
  app.use(
    helmet({
      contentSecurityPolicy: isDev ? false : {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // unsafe-inline for Tailwind/React inline styles;
          // fonts.googleapis.com for the Inter <link> stylesheet in index.html.
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          // Font files are served from Google's gstatic CDN.
          fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'", "https://*.supabase.co", "wss://*.supabase.co"],
        },
      },
    })
  );
  app.use(express.json({ limit: '10mb' }));

  // ─── Auth middleware ────────────────────────────────────────────────────────
  const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: missing token.' });
    }
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      return res.status(401).json({ error: 'Unauthorized: invalid or expired token.' });
    }
    req.user = { id: user.id, email: user.email };
    next();
  };

  // ─── Platform admin middleware ──────────────────────────────────────────────
  // Runs AFTER requireAuth. Verifies the authenticated user has platform_role = 'platform_admin'.
  const requirePlatformAdmin = async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!supabaseAdmin) {
      console.warn('requirePlatformAdmin skipped: supabaseAdmin not configured.');
      return next();
    }
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('platform_role')
      .eq('id', req.user!.id)
      .single();
    if (error || data?.platform_role !== 'platform_admin') {
      return res.status(403).json({ error: 'Forbidden: platform admin access required.' });
    }
    next();
  };

  // ─── Rate limiters ──────────────────────────────────────────────────────────
  const matchRateLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });

  const draftRateLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });

  // ─── Health check (used by Railway / Render) ────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', ts: new Date().toISOString() });
  });

  // ─── Onboarding ─────────────────────────────────────────────────────────────
  // Runs the full onboarding transaction server-side using the service role so
  // it can bypass RLS. A new user has no organization_members rows yet, so the
  // anon client's RLS would block the INSERT — this endpoint sidesteps that.
  app.post('/api/onboarding', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Service role not configured.' });
    const userId = req.user!.id;
    const { orgName, orgType, mission, fullName, jobTitle, orgSize, projectName, projectDesc } = req.body;

    if (!orgName || !mission || !fullName || !projectName || !projectDesc) {
      return res.status(400).json({ error: 'Missing required fields.' });
    }

    const orgId = randomUUID();

    // All four steps must succeed; if any fail, return the error. (A proper
    // transaction would need Postgres RPC — this is good enough for onboarding
    // since each step is idempotent or the user can retry.)
    const { error: orgError } = await supabaseAdmin.from('organizations').insert({
      id: orgId,
      name: orgName.trim(),
      mission_statement: mission.trim(),
      org_type: orgType || 'non-profit',
      enable_federal_compliance: false,
    });
    if (orgError) { console.error('Onboarding — create org:', orgError); return res.status(500).json({ error: orgError.message }); }

    const { error: profileError } = await supabaseAdmin.from('profiles').update({
      full_name: fullName.trim(),
      job_title: jobTitle?.trim() || null,
      org_size: orgSize || null,
    }).eq('id', userId);
    if (profileError) { console.error('Onboarding — update profile:', profileError); return res.status(500).json({ error: profileError.message }); }

    const { error: memberError } = await supabaseAdmin.from('organization_members').insert({
      organization_id: orgId,
      user_id: userId,
      role: 'admin',
    });
    if (memberError) { console.error('Onboarding — create member:', memberError); return res.status(500).json({ error: memberError.message }); }

    const { error: projectError } = await supabaseAdmin.from('projects').insert({
      organization_id: orgId,
      name: projectName.trim(),
      description: projectDesc.trim(),
      status: 'active',
    });
    if (projectError) { console.error('Onboarding — create project:', projectError); return res.status(500).json({ error: projectError.message }); }

    res.json({ success: true, orgId });
  });

  // ─── Admin: Users ───────────────────────────────────────────────────────────
  // All admin routes use supabaseAdmin (service role) which bypasses RLS entirely.
  // Auth is enforced at the Express layer via requireAuth + requirePlatformAdmin.

  app.get('/api/admin/users', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Database admin client not configured.' });
    }
    const [{ data: profiles, error: profilesError }, { data: memberships, error: membershipsError }] =
      await Promise.all([
        supabaseAdmin.from('profiles').select('*').is('deleted_at', null).order('created_at', { ascending: false }),
        supabaseAdmin.from('organization_members').select('user_id, organization_id, role, organizations(name)').is('deleted_at', null),
      ]);
    if (profilesError) {
      console.error('Admin users — profiles error:', profilesError);
      return res.status(500).json({ error: profilesError.message });
    }
    if (membershipsError) {
      console.error('Admin users — memberships error:', membershipsError);
      return res.status(500).json({ error: membershipsError.message });
    }
    const membershipsByUser = (memberships ?? []).reduce<Record<string, any[]>>((acc, m: any) => {
      if (!acc[m.user_id]) acc[m.user_id] = [];
      acc[m.user_id].push(m);
      return acc;
    }, {});
    res.json((profiles ?? []).map((u: any) => ({ ...u, _orgs: membershipsByUser[u.id] ?? [] })));
  });

  app.patch('/api/admin/users/:id/role', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database admin client not configured.' });
    const { id } = req.params;
    const { platform_role } = req.body;
    if (!['user', 'platform_admin'].includes(platform_role)) {
      return res.status(400).json({ error: 'Invalid platform_role. Must be "user" or "platform_admin".' });
    }
    if (id === req.user!.id && platform_role === 'user') {
      return res.status(400).json({ error: 'Cannot demote your own platform admin role.' });
    }
    const { error } = await supabaseAdmin.from('profiles').update({ platform_role, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) { console.error('Admin update role error:', error); return res.status(500).json({ error: error.message }); }
    res.json({ success: true });
  });

  app.patch('/api/admin/users/:id/deactivate', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database admin client not configured.' });
    const { id } = req.params;
    if (id === req.user!.id) return res.status(400).json({ error: 'Cannot deactivate your own account.' });
    const { error } = await supabaseAdmin.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', id);
    if (error) { console.error('Admin deactivate user error:', error); return res.status(500).json({ error: error.message }); }
    res.json({ success: true });
  });

  // POST /api/admin/users/:id/orgs — add user to an organization
  // Used by the AdminUsers panel to rescue orphaned users or add staff to orgs.
  app.post('/api/admin/users/:id/orgs', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database admin client not configured.' });
    const { id } = req.params;
    const { organization_id, role } = req.body;
    if (!organization_id) return res.status(400).json({ error: 'organization_id is required.' });
    if (!['admin', 'editor', 'viewer'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role. Must be admin, editor, or viewer.' });
    }
    // Check for existing active membership to avoid duplicates
    const { data: existing } = await supabaseAdmin
      .from('organization_members')
      .select('id')
      .eq('user_id', id)
      .eq('organization_id', organization_id)
      .is('deleted_at', null)
      .maybeSingle();
    if (existing) return res.status(409).json({ error: 'User is already a member of this organization.' });
    const { error } = await supabaseAdmin.from('organization_members').insert({
      user_id: id,
      organization_id,
      role,
    });
    if (error) { console.error('Admin add to org error:', error); return res.status(500).json({ error: error.message }); }
    res.json({ success: true });
  });

  // DELETE /api/admin/users/:id/orgs/:orgId — remove user from an organization
  app.delete('/api/admin/users/:id/orgs/:orgId', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database admin client not configured.' });
    const { id, orgId } = req.params;
    const { error } = await supabaseAdmin
      .from('organization_members')
      .update({ deleted_at: new Date().toISOString() })
      .eq('user_id', id)
      .eq('organization_id', orgId)
      .is('deleted_at', null);
    if (error) { console.error('Admin remove from org error:', error); return res.status(500).json({ error: error.message }); }
    res.json({ success: true });
  });

  // ─── Admin: Ingestion ───────────────────────────────────────────────────────
  // All routes require platform admin access.
  // Jobs run in the background; progress is tracked in-memory and polled by the UI.

  interface IngestJob {
    source: string;
    label: string;
    status: 'running' | 'completed' | 'warning' | 'failed';
    started_at: string;
    completed_at: string | null;
    processed: number;
    upserted: number;
    errors: number;
    error_message?: string;
    duration_ms?: number;
  }

  // In-memory job registry (survives per-process; cleared on server restart).
  const ingestJobs: Record<string, IngestJob> = {};

  // GET /api/admin/ingest/sources — list available adapters
  app.get('/api/admin/ingest/sources', requireAuth, requirePlatformAdmin, (_req, res) => {
    const sources = Object.values(ADAPTERS).map(({ key, label, description, type }) => ({
      key, label, description, type,
    }));
    res.json(sources);
  });

  // GET /api/admin/ingest/jobs — list all jobs (most recent first)
  app.get('/api/admin/ingest/jobs', requireAuth, requirePlatformAdmin, (_req, res) => {
    const jobs = Object.values(ingestJobs).sort(
      (a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
    );
    res.json(jobs);
  });

  // POST /api/admin/ingest/:source — start a background ingestion job
  app.post('/api/admin/ingest/:source', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Database admin client not configured.' });
    }

    const source = String(req.params.source);
    const adapter = ADAPTERS[source];
    if (!adapter) {
      return res.status(400).json({
        error: `Unknown source: "${source}". Valid sources: ${Object.keys(ADAPTERS).join(', ')}`,
      });
    }

    // Prevent duplicate concurrent jobs for the same source
    const existing = ingestJobs[source];
    if (existing?.status === 'running') {
      return res.status(409).json({ error: `Ingestion for "${source}" is already running.`, job: existing });
    }

    const jobId = source;
    const job: IngestJob = {
      source,
      label: adapter.label,
      status: 'running',
      started_at: new Date().toISOString(),
      completed_at: null,
      processed: 0,
      upserted: 0,
      errors: 0,
    };
    ingestJobs[jobId] = job;

    console.log(`[ingest] Starting job: ${source} (triggered by ${req.user?.email})`);

    // Fire and forget — respond immediately so the client can start polling
    res.json({ message: `Ingestion started for "${adapter.label}".`, job });

    // Run in background
    adapter
      .run(supabaseAdmin, (progress: { processed: number; upserted: number; errors: number }) => {
        job.processed = progress.processed;
        job.upserted = progress.upserted;
        job.errors = progress.errors;
      })
      .then((result: import('./ingest/types.js').IngestResult) => {
        job.completed_at = result.completed_at;
        job.processed = result.total_processed;
        job.upserted = result.total_upserted;
        job.errors = result.total_errors;
        job.duration_ms = result.duration_ms;

        // Determine final status from counts:
        //  - 0 processed at all → failed (likely an API/config problem)
        //  - processed > 0 but upserted = 0 → failed (all records errored)
        //  - some upserted AND some errors → warning (partial success)
        //  - no errors → completed
        if (result.total_processed === 0 || result.total_upserted === 0) {
          job.status = 'failed';
          job.error_message = result.total_processed === 0
            ? 'No records were returned by the source. Check logs for details.'
            : `Processed ${result.total_processed} records but none were upserted. Check logs for details.`;
        } else if (result.total_errors > 0) {
          job.status = 'warning';
        } else {
          job.status = 'completed';
        }

        console.log(
          `[ingest] ${job.status}: ${source} — ` +
          `processed=${result.total_processed} upserted=${result.total_upserted} ` +
          `errors=${result.total_errors} duration=${result.duration_ms}ms`
        );
      })
      .catch((err: Error) => {
        job.status = 'failed';
        job.completed_at = new Date().toISOString();
        job.error_message = err.message;
        console.error(`[ingest] Failed: ${source} —`, err.message);
      });
  });

  // ─── POST /api/match-grants ─────────────────────────────────────────────────
  app.post('/api/match-grants', requireAuth, matchRateLimit, async (req: AuthRequest, res: Response) => {
    if (!genAI) {
      return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
    }
    const { profile, grants } = req.body;
    if (!profile || !grants || !Array.isArray(grants)) {
      return res.status(400).json({ error: 'Invalid request. Requires profile and grants array.' });
    }

    console.log(`[match-grants] Processing ${grants.length} grants sequentially for: ${profile.name || 'unknown org'}`);

    const aiConfig = await getAIConfig();
    const orgInstructions = profile.custom_ai_instructions
      ? `\nORGANIZATION-SPECIFIC INSTRUCTIONS:\n${profile.custom_ai_instructions}`
      : '';

    // Sequential processing — avoids saturating Gemini's concurrent-request limits.
    // Promise.all over many grants was the root cause of all-zero scores (rate limit
    // errors were silently caught per-grant and returned as match_score: 0).
    const results: any[] = [];
    for (const grant of grants) {
      const prompt = `${aiConfig.matching_system_prompt}

${aiConfig.matching_guidelines}
${orgInstructions}

ORGANIZATION:
- Name: ${profile.name || 'Not provided'}
- Type: ${profile.org_type || 'Not provided'}
- Mission: ${profile.mission_statement || 'Not provided'}
- Activities: ${profile.activities || 'Not provided'}
- Keywords to Emphasize: ${Array.isArray(profile.emphasize_keywords) ? profile.emphasize_keywords.join(', ') : (profile.emphasize_keywords || 'None')}

GRANT:
- Title: ${grant.title}
- Funder: ${grant.funder || 'Unknown'}
- Description: ${grant.description}
- Eligibility: ${grant.eligibility}
- Category: ${grant.category || 'General'}

OUTPUT:
Return JSON with match_score (0–100) and a one-sentence match_reasoning.`;

      try {
        const response = await generateWithRetry(() =>
          genAI.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  match_score: { type: Type.NUMBER },
                  match_reasoning: { type: Type.STRING },
                },
                required: ['match_score', 'match_reasoning'],
              },
            },
          })
        );
        const result = JSON.parse(response.text || '{}');
        results.push({ ...grant, ...result });
        // Paced delay between requests to stay comfortably within RPM limits
        await new Promise(resolve => setTimeout(resolve, 500));
      } catch (err: any) {
        console.error(`Error matching grant ${grant.id}:`, err.message);
        results.push({ ...grant, match_score: 0, match_reasoning: 'AI analysis unavailable.' });
      }
    }

    res.json(results);
  });

  // ─── POST /api/match-grants/start ──────────────────────────────────────────
  // Non-blocking: returns immediately and processes grants in the background.
  // The frontend subscribes to Supabase Realtime on pipeline_entries to receive
  // live updates as each grant is scored and written to the DB.
  app.post('/api/match-grants/start', requireAuth, matchRateLimit, async (req: AuthRequest, res: Response) => {
    if (!genAI) {
      return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
    }
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Database admin client not configured.' });
    }

    const { profile } = req.body;
    if (!profile?.id) {
      return res.status(400).json({ error: 'Invalid request. Requires profile with id.' });
    }

    const orgId = profile.id as string;

    if (activeMatchingJobs.has(orgId)) {
      console.log(`[match-job] Already running for org=${orgId}, skipping duplicate request.`);
      return res.json({ status: 'already_running' });
    }

    // Return immediately — candidates are fetched from DB server-side.
    // The frontend subscribes to Supabase Realtime for live score updates.
    res.json({ status: 'started', total: 100 });

    // Fire-and-forget — fetchGrantCandidates runs inside processGrantsInBackground.
    // Results trickle into pipeline_entries and are pushed to the frontend via Realtime.
    processGrantsInBackground(orgId, profile).catch(err => {
      console.error(`[match-job] Unhandled error for org=${orgId}:`, err.message);
      activeMatchingJobs.delete(orgId);
    });
  });

  // ─── POST /api/generate-draft ───────────────────────────────────────────────
  app.post('/api/generate-draft', requireAuth, draftRateLimit, async (req: AuthRequest, res: Response) => {
    if (!genAI) {
      return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
    }
    const { profile, grant, question, config, files } = req.body;
    if (!profile || !grant || !question) {
      return res.status(400).json({ error: 'Invalid request. Requires profile, grant, and question.' });
    }

    // Validate files: max 5, PDF only
    if (files && Array.isArray(files) && files.length > 5) {
      return res.status(400).json({ error: 'Too many files. Maximum 5 PDFs allowed.' });
    }

    let sensitivityInstructions = '';
    if (config?.useFederalCompliance) {
      sensitivityInstructions = buildCompliancePromptSection(config.customAvoidList || []);
    } else if (config?.customAvoidList?.length > 0) {
      sensitivityInstructions = `\nORGANIZATION AVOID LIST:\nDo not use these terms: ${config.customAvoidList.join(', ')}.\n`;
    }

    const aiConfig = await getAIConfig();
    const orgInstructions = profile.custom_ai_instructions
      ? `\nORGANIZATION-SPECIFIC INSTRUCTIONS:\n${profile.custom_ai_instructions}`
      : '';

    const textPrompt = `${aiConfig.draft_system_prompt}

${aiConfig.draft_guidelines}
${orgInstructions}
${sensitivityInstructions}

GRANT: ${grant.title}
FUNDER: ${grant.funder || 'Unknown'}
GRANT DESCRIPTION: ${grant.description || 'Not provided'}

ORGANIZATION: ${profile.name || 'Unknown'}
MISSION: ${profile.mission_statement || 'Not provided'}
ACTIVITIES: ${profile.activities || 'Not provided'}

QUESTION TO ANSWER:
"${question}"

Write a complete, compelling response to this question on behalf of the organization.`;

    try {
      const parts: any[] = [{ text: textPrompt }];
      if (files && Array.isArray(files)) {
        for (const file of files) {
          if (!file.type?.startsWith('application/pdf')) continue;
          parts.push({ inlineData: { mimeType: file.type, data: file.data } });
        }
      }
      const response = await generateWithRetry(() =>
        genAI.models.generateContent({
          model: 'gemini-3.1-pro-preview',
          contents: { parts },
        })
      );
      res.json({ text: response.text || 'No text generated.' });
    } catch (error: any) {
      console.error('Error generating draft:', error);
      res.status(500).json({ error: 'Draft generation failed.' });
    }
  });

  // ─── Dev: embed Vite as middleware; Prod: serve static dist ────────────────
  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Benvolo server running on http://localhost:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
