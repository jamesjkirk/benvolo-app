# Benvolo — Project Memory

## What This Is
AI grant assistant platform for nonprofits, startups, and research orgs.
**Stack:** React 18 + TypeScript + Tailwind (frontend) · Express.js (backend) · Supabase PostgreSQL + pgvector · Google Gemini API (`@google/genai`).
**Single entry point:** `server.ts` at project root — Express serves the Vite build in production and proxies API routes in dev. Run with `npm run dev`.

---

## Sprint Status (as of Feb 2026)
- ✅ **Sprint 1–3** — Project setup, UI, auth, mock grant data, Gemini AI matching
- ✅ **Sprint 3.5** — Grant deep-linking with slugs (mock phase), standalone deep-link mode, Copy Link button, auth redirect preservation
- 🔲 **Sprint 5 in prep** — Real data ingestion: Grants.gov bulk XML seed + `search2` daily sync + Simpler.Grants.gov API. `server/ingest/` does not yet exist.
- ⏳ **User feedback on UI/UX** from Sprint 3.5 pending this week before Sprint 5 coding begins

> Note: Sprint 4 (Dashboard polish) tasks have been folded into ongoing work. Sprint 5 is the next major sprint.

---

## Key Files & Directories
| Path | Purpose |
|---|---|
| `plan.md` | Full sprint plan, data strategy, and schema spec. Source of truth for roadmap. |
| `supabase/schema.sql` | **Single source of truth for DB schema.** Safe to re-run. Apply via Supabase SQL Editor, not migrations. |
| `server.ts` | Express entry point. Contains Gemini matching, AI config (DB-backed with cache), admin auth middleware. |
| `data/mockGrants.ts` | Mock grant data. Used until Sprint 5 switches Search + Dashboard to Supabase. |
| `.env` | Single source of truth for all secrets (gitignored). `.env.local` does not exist — was deleted. |
| `.env.example` | Template for `.env`. Keep in sync when adding new vars. |

---

## Environment Variables
```
VITE_SUPABASE_URL          # Also read server-side (intentional)
VITE_SUPABASE_ANON_KEY     # Also read server-side (intentional)
GEMINI_API_KEY             # Server-side only
SUPABASE_SERVICE_ROLE_KEY  # Server-side only — bypasses RLS
SIMPLER_GRANTS_GOV_API_KEY # Sprint 5 — Simpler.Grants.gov ingestion adapter
PORT                       # Optional, default 3001
NODE_ENV                   # Optional
```
> `.env.local` was deleted. Express uses `import 'dotenv/config'` which only reads `.env`.

---

## Architecture Decisions (Non-Obvious — Read Before Changing)

**Auth & Roles**
- `platform_role` (`'user'` | `'platform_admin'`) is **NEVER set via the app UI** — only granted manually in the DB. The admin panel (`/admin/*`) is gated by this. A trigger (`prevent_platform_role_self_promotion`) enforces this at the DB level with a bootstrap exception for the very first admin.
- Org-level permissions (admin/editor/viewer) live in `organization_members`, not `profiles`.

**Grants Table**
- `pipeline_entries.grant_id` is **`text` (not a UUID FK)** — supports both mock string IDs and real UUIDs during the mock→real data transition.
- The `source` CHECK constraint on `grants` was **intentionally dropped**. Source values are enforced via TypeScript enum only (`server/ingest/sources.ts` — to be created in Sprint 5). New adapters never require a schema migration.
- `grant_status` lifecycle: `deadline < now()` → `'expired'`; `archive_date < now()` → `'archived'`. Managed by a nightly job (not yet built).

**Slugs**
- Slug format: `{slugified-funder}-{slugified-title}-{first-8-of-uuid}` for most sources.
- **Grants.gov exception:** use the integer `OpportunityID` as the suffix instead of UUID.
- **Simpler.Grants.gov:** opportunity IDs are UUIDs (not integers) — use first 8 chars of UUID.
- Slugs are generated once at insert by a shared `generateGrantSlug()` utility and **never updated**, even if the grant title changes. This keeps shared links stable.
- `slug` column is **NOT YET in the `grants` table** — must be added to `schema.sql` and applied before Sprint 5 ingestion begins.

**AI & Embeddings**
- Gemini embedding size is **768** — all `vector()` columns are `vector(768)`.
- AI config (system prompts, scoring guidelines) is stored in the `ai_config` DB table with a 5-minute server-side cache. Falls back to hardcoded defaults if the table is empty. Editable from the Admin UI.

**RLS / Supabase**
- `get_user_org_ids()` and `is_platform_admin()` are **`SECURITY DEFINER` functions** — required to prevent infinite RLS recursion when policies reference `organization_members`.
- Supabase Realtime is enabled on `pipeline_entries` only — used for live AI score streaming to the Dashboard.

---

## Sprint 5: What Still Needs to Be Built
1. **`slug` column** — Add to `supabase/schema.sql` and apply to DB (nullable first, then backfill)
2. **`server/ingest/` directory** — Does not exist yet. Needs: `GrantsGovAdapter.ts`, `SimplerGrantsGovAdapter.ts`, `sources.ts` (TS enum), normalization layer
3. **`generateGrantSlug()` utility** — Shared by all adapters
4. **Ingestion orchestrator** — `POST /api/admin/ingest/:source` route in `server.ts` (or new `server/routes/admin.ts`), writes `ingestion_logs`, returns `202 Accepted`
5. **`AdminIngestion.tsx`** — Currently a "Coming Soon" stub. Replace with run buttons + Realtime log table
6. **Switch `Search.tsx` + `Dashboard.tsx`** — From `mockGrants` to Supabase `grants` table queries
7. **Geographic pre-filter** — In `processGrantsInBackground`: skip grants where `eligible_states`/`eligible_countries` excludes the org's `state_code`/`country_code`
8. **DB cleanup** — Run once real data is loaded: `DELETE FROM pipeline_entries WHERE grant_id NOT IN (SELECT id::text FROM grants)`

## Sprint 5: Data Sources
| Source | Auth | Volume | Notes |
|---|---|---|---|
| Grants.gov bulk XML | None | ~10K+ opps | SAX-parse only — too large for DOM. Seed mode + weekly audit. |
| Grants.gov `search2` REST | None | Full catalog | `POST https://api.grants.gov/v1/api/search2` — daily delta sync via `posted_date` cursor |
| Simpler.Grants.gov API | `SIMPLER_GRANTS_GOV_API_KEY` | ~1,594 opps today (growing) | 60 req/min, 10K/day. Self-managed key via Login.gov at simpler.grants.gov/developer |

---

## Package Notes
- `"type": "module"` in `package.json` — use ESM imports throughout, including in server code
- `tsx` is used to run `server.ts` directly (no compile step needed in dev)
- No SAX/XML parsing library installed yet — `saxes` needs to be added before building the Grants.gov XML adapter
