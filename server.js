import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { FEDERAL_COMPLIANCE_LIST_2025 } from './data/complianceList.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Security headers (X-Frame-Options, X-Content-Type-Options, HSTS, etc.)
app.use(helmet());

app.use(express.json({ limit: '10mb' }));

// --- AI Client Setup ---
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('WARNING: GEMINI_API_KEY is not set. AI features will be unavailable.');
}
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

// --- Supabase Admin Client (service role — bypasses RLS) ---
const supabaseAdmin = (process.env.VITE_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  ? createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

if (!supabaseAdmin) {
  console.warn('WARNING: VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set. AI config will use built-in defaults.');
}

// --- Auth Middleware ---
// Validates the Supabase JWT sent by the client in the Authorization header.
// Attaches req.user on success; returns 401 otherwise.
async function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: missing token.' });
  }
  if (!supabaseAdmin) {
    // No Supabase client configured — skip auth in local dev if needed,
    // but warn loudly so it isn't silently skipped in production.
    console.warn('Auth skipped: supabaseAdmin not configured.');
    return next();
  }
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) {
    return res.status(401).json({ error: 'Unauthorized: invalid or expired token.' });
  }
  req.user = user;
  next();
}

// --- Rate Limiting ---
// Caps AI endpoint calls per IP: 30 req/min for matching, 20 req/min for drafts.
// Prevents runaway Gemini API spend from abuse or bugs.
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

// --- AI Config Cache (5-minute TTL) ---
// Hardcoded defaults — mirrors DEFAULT_PROMPTS in AdminAIConfig.tsx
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

let _aiConfigCache = null;
let _aiConfigCachedAt = 0;
const AI_CONFIG_TTL_MS = 5 * 60 * 1000; // 5 minutes

async function getAIConfig() {
  const now = Date.now();
  if (_aiConfigCache && now - _aiConfigCachedAt < AI_CONFIG_TTL_MS) {
    return _aiConfigCache;
  }
  if (!supabaseAdmin) {
    return AI_CONFIG_DEFAULTS;
  }
  try {
    const { data, error } = await supabaseAdmin.from('ai_config').select('key, value');
    if (error) {
      console.warn('Failed to load ai_config from DB — using defaults:', error.message);
      return AI_CONFIG_DEFAULTS;
    }
    // Merge DB values over defaults so any missing keys still resolve
    const dbMap = Object.fromEntries((data ?? []).map(r => [r.key, r.value]));
    _aiConfigCache = { ...AI_CONFIG_DEFAULTS, ...dbMap };
    _aiConfigCachedAt = now;
    return _aiConfigCache;
  } catch (err) {
    console.warn('Unexpected error fetching ai_config — using defaults:', err.message);
    return AI_CONFIG_DEFAULTS;
  }
}

// --- Compliance Helpers ---
function buildCompliancePromptSection(custom_avoid_list) {
  const lines = FEDERAL_COMPLIANCE_LIST_2025.map(
    item => `- AVOID: "${item.term}" -> USE INSTEAD: "${item.alternatives.join('" or "')}"`
  );

  let section = `
FEDERAL COMPLIANCE REQUIREMENTS (2025):
The following terms are flagged under current federal grant guidance.
You MUST NOT use these terms anywhere in your response. Use the suggested alternatives instead.

${lines.join('\n')}
`;

  if (custom_avoid_list && custom_avoid_list.length > 0) {
    section += `\nADDITIONAL ORGANIZATION AVOID LIST:\nDo not use these terms: ${custom_avoid_list.join(', ')}.\n`;
  }

  return section;
}

// --- Admin Middleware ---
// Runs AFTER requireAuth. Verifies the authenticated user is a platform_admin.
async function requirePlatformAdmin(req, res, next) {
  if (!supabaseAdmin) {
    // Dev fallback: no Supabase configured, skip the check but warn loudly.
    console.warn('requirePlatformAdmin skipped: supabaseAdmin not configured.');
    return next();
  }
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('platform_role')
    .eq('id', req.user.id)
    .single();

  if (error || data?.platform_role !== 'platform_admin') {
    return res.status(403).json({ error: 'Forbidden: platform admin access required.' });
  }
  next();
}

// --- API ROUTES ---

// ── Admin: Users ──────────────────────────────────────────────────────────────
// All admin routes use supabaseAdmin (service role) which bypasses RLS entirely.
// Auth is enforced at the Express layer via requireAuth + requirePlatformAdmin.
// This avoids every PostgREST schema-cache / FK issue caused by the anon client.

// GET /api/admin/users  — list all active users with their org memberships
app.get('/api/admin/users', requireAuth, requirePlatformAdmin, async (req, res) => {
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Database admin client not configured.' });
  }

  const [{ data: profiles, error: profilesError }, { data: memberships, error: membershipsError }] =
    await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('organization_members')
        .select('user_id, organization_id, role, organizations(name)')
        .is('deleted_at', null),
    ]);

  if (profilesError) {
    console.error('Admin users — profiles error:', profilesError);
    return res.status(500).json({ error: profilesError.message });
  }
  if (membershipsError) {
    console.error('Admin users — memberships error:', membershipsError);
    return res.status(500).json({ error: membershipsError.message });
  }

  // Group memberships by user_id and join to profiles in JS
  const membershipsByUser = (memberships ?? []).reduce((acc, m) => {
    if (!acc[m.user_id]) acc[m.user_id] = [];
    acc[m.user_id].push(m);
    return acc;
  }, {});

  const users = (profiles ?? []).map(u => ({
    ...u,
    _orgs: membershipsByUser[u.id] ?? [],
  }));

  res.json(users);
});

// PATCH /api/admin/users/:id/role  — update a user's platform_role
app.patch('/api/admin/users/:id/role', requireAuth, requirePlatformAdmin, async (req, res) => {
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Database admin client not configured.' });
  }

  const { id } = req.params;
  const { platform_role } = req.body;

  if (!['user', 'platform_admin'].includes(platform_role)) {
    return res.status(400).json({ error: 'Invalid platform_role. Must be "user" or "platform_admin".' });
  }
  // Prevent platform admins from demoting themselves
  if (id === req.user.id && platform_role === 'user') {
    return res.status(400).json({ error: 'Cannot demote your own platform admin role.' });
  }

  const { error } = await supabaseAdmin
    .from('profiles')
    .update({ platform_role, updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    console.error('Admin update role error:', error);
    return res.status(500).json({ error: error.message });
  }
  res.json({ success: true });
});

// PATCH /api/admin/users/:id/deactivate  — soft-delete a user profile
app.patch('/api/admin/users/:id/deactivate', requireAuth, requirePlatformAdmin, async (req, res) => {
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Database admin client not configured.' });
  }

  const { id } = req.params;

  // Prevent self-deactivation
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Cannot deactivate your own account.' });
  }

  const { error } = await supabaseAdmin
    .from('profiles')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    console.error('Admin deactivate user error:', error);
    return res.status(500).json({ error: error.message });
  }
  res.json({ success: true });
});

// ─────────────────────────────────────────────────────────────────────────────

// POST /api/match-grants
app.post('/api/match-grants', requireAuth, matchRateLimit, async (req, res) => {
  if (!ai) {
    return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
  }

  const { profile, grants } = req.body;

  if (!profile || !grants || !Array.isArray(grants)) {
    return res.status(400).json({ error: 'Invalid request. Requires profile and grants array.' });
  }

  try {
    const aiConfig = await getAIConfig();

    // Build system + guidelines from DB (or defaults), then layer org-level instructions on top
    const systemPrompt = aiConfig.matching_system_prompt;
    const guidelines = aiConfig.matching_guidelines;
    const orgInstructions = profile.custom_ai_instructions
      ? `\nORGANIZATION-SPECIFIC INSTRUCTIONS:\n${profile.custom_ai_instructions}`
      : '';

    const results = await Promise.all(grants.map(async (grant) => {
      const prompt = `${systemPrompt}

${guidelines}
${orgInstructions}

ORGANIZATION:
- Name: ${profile.name || 'Not provided'}
- Type: ${profile.org_type || 'Not provided'}
- Mission: ${profile.mission_statement || 'Not provided'}
- Activities: ${profile.activities || 'Not provided'}
- Keywords to Emphasize: ${profile.emphasize_keywords || 'None'}

GRANT:
- Title: ${grant.title}
- Funder: ${grant.funder || 'Unknown'}
- Description: ${grant.description}
- Eligibility: ${grant.eligibility}
- Category: ${grant.category || 'General'}

OUTPUT:
Return JSON with match_score (0–100) and a one-sentence match_reasoning.`;

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-2.0-flash',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                match_score: { type: Type.NUMBER },
                match_reasoning: { type: Type.STRING }
              },
              required: ['match_score', 'match_reasoning']
            }
          }
        });

        const result = JSON.parse(response.text || '{}');
        return { ...grant, ...result };
      } catch (err) {
        console.error(`Error matching grant ${grant.id}:`, err.message);
        return { ...grant, match_score: 0, match_reasoning: 'AI analysis unavailable.' };
      }
    }));

    res.json(results);
  } catch (error) {
    console.error('Match grants error:', error);
    res.status(500).json({ error: 'AI matching failed.' });
  }
});

// POST /api/generate-draft
app.post('/api/generate-draft', requireAuth, draftRateLimit, async (req, res) => {
  if (!ai) {
    return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
  }

  const { profile, grant, question, config, files } = req.body;

  if (!profile || !grant || !question) {
    return res.status(400).json({ error: 'Invalid request. Requires profile, grant, and question.' });
  }

  try {
    let sensitivityInstructions = '';
    if (config?.use_federal_compliance) {
      sensitivityInstructions = buildCompliancePromptSection(config.custom_avoid_list);
    } else if (config?.custom_avoid_list && config.custom_avoid_list.length > 0) {
      sensitivityInstructions = `\nORGANIZATION AVOID LIST:\nDo not use these terms: ${config.custom_avoid_list.join(', ')}.\n`;
    }

    const aiConfig = await getAIConfig();

    // Build system + guidelines from DB (or defaults), then layer org-level instructions on top
    const draftSystemPrompt = aiConfig.draft_system_prompt;
    const draftGuidelines = aiConfig.draft_guidelines;
    const orgInstructions = profile.custom_ai_instructions
      ? `\nORGANIZATION-SPECIFIC INSTRUCTIONS:\n${profile.custom_ai_instructions}`
      : '';

    const textPrompt = `${draftSystemPrompt}

${draftGuidelines}
${orgInstructions}

GRANT: ${grant.title}
FUNDER: ${grant.funder}
QUESTION: "${question}"

ORGANIZATION: ${profile.name}
MISSION: ${profile.mission_statement}
ACTIVITIES: ${profile.activities || 'Not specified'}
KEYWORDS TO EMPHASIZE: ${profile.emphasize_keywords || 'None'}
${sensitivityInstructions}`;

    const parts = [{ text: textPrompt }];

    // Add file context (base64-encoded PDFs from frontend)
    // Validate: PDF only, max 5 files, non-empty data
    const MAX_FILES = 5;
    const ALLOWED_MIME = 'application/pdf';
    if (files && Array.isArray(files)) {
      const validFiles = files.slice(0, MAX_FILES).filter(
        f => f.data && typeof f.data === 'string' && f.mime_type === ALLOWED_MIME
      );
      for (const file of validFiles) {
        parts.push({ inlineData: { mimeType: file.mime_type, data: file.data } });
      }
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: { parts }
    });

    res.json({ text: response.text || 'No text generated.' });
  } catch (error) {
    console.error('Draft generation error:', error);
    res.status(500).json({ error: 'Draft generation failed.' });
  }
});

// --- STATIC FILES (Production) ---
app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Benvolo server running on port ${PORT}`);
});
