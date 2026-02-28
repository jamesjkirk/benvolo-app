
# Plan of Action: AI Grant Assistant Platform (Project "Benvolo")

---

## Sprint 5 Progress Tracker (Feb 2026)

### ✅ Completed
- Ingest pipeline scaffolded: `ingest/` directory, `GrantsGovAdapter`, `SimplerGrantsGovAdapter`, `generateGrantSlug`, `sources` registry
- Schema updated: `slug UNIQUE`, `funder`, `country_code`, `state_code`, `posted_date`, `archive_date`, `funding_type`
- Admin ingest UI: Sources + Maintenance sections, live progress, job history
- HTML stripping: `htmlUtils.ts` applied at normalize time in all adapters + `cleanHtmlDescriptions` maintenance job ✅ Ran successfully
- Gemini embedding pipeline: `generateEmbeddings.ts` using `gemini-embedding-001` (768d via `outputDimensionality`), SDK batching
  - ⚠️ Fixed: model was `text-embedding-004` (doesn't exist); use `gemini-embedding-001` instead
  - ⚠️ Fixed: loop pagination now uses `.limit()` instead of `.range()` for scalability with thousands of grants
  - ⚠️ Added: `withRetry()` exponential backoff for 429 / 502 / timeout / statement cancellation errors
  - ⚠️ Added: `DB_CONCURRENCY = 5` limits parallel UPDATE calls (prevents Supabase connection pool exhaustion)
  - ⚠️ Added: `SDK_BATCH = 50` + `ROUND_DELAY_MS = 2000` (keeps well under Gemini free-tier TPM limits)
  - ✅ Partially complete: **~46K of ~82K grants embedded** — paused due to Supabase Disk IO budget exhaustion; re-run to resume automatically
- `procurement_contract` filter: server matching, Search, Dashboard, both adapters (normalized at ingest time)
  - ⚠️ Added: `GrantsGovAdapter` now maps `FundingInstrumentType` codes (`G`/`CA`/`PC`/`O`) to consistent strings
  - ⚠️ Added: `OpportunityStatus` filtering in `GrantsGovAdapter` (skip non-`Posted`)
  - ⚠️ Added: `SimplerGrantsGovAdapter` now skips `procurement_contract` for consistency
  - ⚠️ Fixed: Both adapters now strip `id` from upsert payload (let DB assign via `DEFAULT gen_random_uuid()`) — prevents ID churn on re-ingest
- **Grants.gov XML ingest**: ✅ **81,704 grants ingested** in ~1m 17s
  - ⚠️ Fixed: `unzipper.Parse()` → `unzipper.Open.file()` (Parse() backpressure stall prevented `entry` event)
  - ⚠️ Fixed: `new SaxesParser({ xmlns: false })` (default `xmlns: true` → Clark-notation names broke RECORD_ELEMENTS matching)
- **Total grants in DB**: ~82,607 (903 Simpler.Grants.gov + 81,704 Grants.gov XML)

### 🔲 Next Up
1. **Complete embeddings**: Re-run Generate Embeddings (Admin › Ingestion) after Supabase Disk IO recovers. ~36K grants still have `embedding IS NULL`. The job auto-resumes (filters `.is('embedding', null)`). No code changes needed.
2. **Switch Search + Dashboard to Supabase**: Replace `mockGrants`. Update `Grant` type (`amount` → `amount_min`/`amount_max`), add Supabase queries with `grant_status = 'active'` + `funding_type != 'procurement_contract'` + deadline filter.
3. **UI date/status filter**: Show only open grants (deadline ≥ today OR no deadline) once switched to real data.
4. **Geographic pre-filter** in `processGrantsInBackground` (skip grants where `eligible_states`/`eligible_countries` excludes the org).
5. **DB cleanup**: `DELETE FROM pipeline_entries WHERE grant_id NOT IN (SELECT id::text FROM grants)` (after Supabase switch)
6. **Scoring performance**: With 82K grants, prompt-based matching for every grant is impractical. Add pgvector cosine pre-filter (top 50–100 by embedding similarity) before Gemini scoring once embeddings are fully complete.

### 📋 Deferred
- Nightly grant status job (`expired` / `archived` transitions)
- Sparse amounts (~54% missing): UI should show "Award amount not specified" gracefully; never penalize missing amounts in scoring
- Additional data sources: Grants.gov `search2` daily delta sync, California CKAN, Ford Foundation, Gates Foundation
- Supabase Disk IO: free-tier IO budget depleted by writing 768-float vectors to 82K rows; consider upgrading Compute add-on for future large embedding runs

---

## 1. Introduction

Thank you for providing such a comprehensive and well-researched document. The business idea is solid, addresses a significant pain point for non-profits and research-focused businesses, and has a clear value proposition.

This document outlines a phased technical plan to build a Minimum Viable Product (MVP) and then expand upon it. The goal is to deliver value to users quickly while building a scalable and robust platform. We will follow best practices for modern web development using React, TypeScript, and Tailwind CSS, with the Google Gemini API as the core intelligence engine.

---

## 2. Technology Stack

*   **Frontend:** React 18+ with TypeScript (for type safety and scalability).
*   **Styling:** Tailwind CSS (for rapid, utility-first, responsive UI development).
*   **AI Engine:** Google Gemini API (`@google/genai`) for grant matching and application drafting.
*   **Data Source (Grants):** A phased approach is critical to manage costs and validate the product. The overall storage strategy is **Model A → Model C**: store all grants locally now for fast AI matching; evolve toward a hybrid sync model as data volume grows.
    *   **Phase A (✅ Complete):** Mock grants in `mockGrants.ts`. Used to build and validate all UI and AI features at zero cost.
    *   **Phase B1 — Free Structured APIs (current):** Pull real grants from free public APIs with no authentication required. Sources: **Grants.gov** (`search2` endpoint), **Simpler.Grants.gov API** (richer fields, free API key), **California data.ca.gov CKAN API** (state grants, updated daily), **Ford Foundation** (`/grant-api` JSON, ~6K grants), **Gates Foundation** (CSV bulk download). Zero cost, thousands of real opportunities.
    *   **Phase B2 — 990-PF Data & Systematic Scraping:** Use **IRS Form 990-PF** data (via GivingTuesday API or direct IRS XML) to build a **master grantmaker list** in the `funders` table — ~159K US foundations ranked by annual giving. Flag which have structured online grant databases (`has_grant_database`), then build scrapers for the top targets (Walton, Kellogg, Packard, Carnegie, Rockefeller, Kresge, etc.). All runs are triggered from an **admin panel** in the app and logged to `ingestion_logs`.
    *   **Phase C (Scale-Up):** Integrate **Candid's Grants API** (~$6K/year) as an *enrichment layer* on top of the local database — not a replacement for it. Use it to fill gaps and validate data quality once the product is commercially validated.
*   **Backend & Database:** Express.js backend + Supabase PostgreSQL with `pgvector`. Full auth, RLS, and schema in place. Ingestion scripts run server-side using the Supabase service role key.

---

## 3. Phased Development Plan

### Phase 1: Foundation & AI-Powered Discovery (Core MVP)

**Goal:** Allow users to create a detailed profile, search for grants, and receive AI-powered recommendations using mock data.

**Key Features:**

1.  **Onboarding & Organization Profile (The "Settings" Page):** A comprehensive form for users to input their organization's critical information.
2.  **Grant Database & Search:** A clean, searchable interface for browsing grants from our mock data source.
3.  **AI Relevance Matching:** Use the Gemini API to analyze the user's profile against grant details to generate a relevance score and a brief explanation.
4.  **Dashboard:** A landing page featuring top AI-recommended grants.
5.  **Saved Grants:** A bookmarking system allowing users to save interesting opportunities to a personal list.

### Phase 2: AI-Assisted Application Generation

**Goal:** Reduce the time and effort spent writing grant applications.

**Key Features:**

1.  **"Draft with AI" Feature:** A button on each grant's detail page to initiate the application drafting process.
2.  **Advanced Gemini API Integration:** Send highly detailed prompts to the Gemini API to generate well-written, persuasive draft answers for specific grant questions.
3.  **Review and Edit UI:** A rich text editor for users to refine the AI's output.

### Phase 3: Tracking & Management

**Goal:** Provide a centralized system for managing the entire grant application lifecycle.

**Key Features:**

1.  **Grant Tracking Board:** A Kanban-style board to track grants through the application pipeline (e.g., `To Review`, `Drafting`, `Submitted`).
2.  **Deadline & Reporting Reminders:** Automated notifications for key dates.

### Phase 4: Scaling with Premium Data & Features

**Goal:** Evolve from a grant search tool into a comprehensive grant strategy platform by integrating a premium API like Candid's.

**Key Features:**

1.  **"Funder Intelligence" Reports:** Generate AI-powered reports on a funder's history, giving patterns, average grant size, and key personnel. This helps users tailor their approach beyond the specific grant application.
2.  **"Competitive Landscape" Analysis:** Analyze historical grant data to show users which other organizations have been funded by a specific foundation, helping them understand the competitive environment.
3.  **Network and Relationship Mapping:** Use the rich dataset to identify connections (e.g., shared board members) between a user's network and a potential funder to facilitate warm introductions.
4.  **AI-Powered "Boilerplate" Generation:** Go beyond single-question answers by generating a full boilerplate proposal document for a user, with language and themes specifically tailored to a target funder's known preferences and past giving.

---

## 4. Data Strategy & Schema

To scale Benvolo effectively, we will utilize **PostgreSQL** as our primary database. It offers excellent support for JSON data (flexible schemas) and `pgvector` (AI embeddings).

### A. Identity & Access Management (IAM)

We separate "Users" (logins) from "Organizations" (profiles). This allows for future features where multiple team members manage one Organization.

**1. `users`**
*   `id` (UUID, PK)
*   `email` (VARCHAR, Unique)
*   `password_hash` (VARCHAR)
*   `full_name` (VARCHAR)
*   `created_at` (TIMESTAMP)

**`profiles`** *(Supabase auth bridge)*
*   `id` (UUID, PK, FK -> auth.users)
*   `full_name`, `email` (VARCHAR)
*   `role` (VARCHAR, default 'editor') - *Legacy field; org-level role now in `organization_members`*
*   `organization_id` (FK -> organizations) - *Primary org shortcut*
*   `platform_role` (ENUM: 'user', 'platform_admin') - *Platform-level privilege. 'platform_admin' = Benvolo staff; grants access to ingestion pipeline and ingestion_logs. Never set via app UI — granted manually in DB only.*

**2. `organizations`**
*   `id` (UUID, PK)
*   `name` (VARCHAR)
*   `mission_statement` (TEXT) - *Critical for AI Matching*
*   `activities` (TEXT)
*   `org_type` (ENUM: 'non-profit', 'business', 'research')
*   `annual_income` (NUMERIC)
*   `emphasize_keywords` (TEXT[])
*   `avoid_keywords` (TEXT[])
*   `state_code` (TEXT) - *Two-letter US state abbreviation (e.g. 'CA', 'ME'). Required for geographic grant filtering. Exposed in Settings form.*
*   `country_code` (TEXT, default 'US') - *ISO 3166-1 alpha-2. Default 'US'. Used as pre-filter for international grants.*
*   `embedding` (VECTOR) - *Stores the AI semantic representation of the organization profile.*

**3. `organization_members` (Junction)**
*   `user_id` (FK -> users)
*   `organization_id` (FK -> organizations)
*   `role` (ENUM: 'admin', 'editor', 'viewer')
*   *Constraint: Compound PK (user_id, organization_id)*

### B. The Grant Knowledge Graph

This data is global and shared across all users.

**4. `funders`**
*   `id` (UUID, PK)
*   `name` (VARCHAR)
*   `website` (VARCHAR)
*   `contact_email` (VARCHAR)
*   `funder_type` (ENUM: 'federal', 'state', 'private_foundation', 'corporate', 'community_foundation', 'other')
*   `ein` (TEXT, Unique) - *IRS Employer Identification Number — canonical identifier for US nonprofits*
*   `annual_giving_usd` (NUMERIC) - *Total annual grant dollars; used to rank master grantmaker list*
*   `has_grant_database` (BOOLEAN) - *Whether this funder has a structured online grant listings page worth scraping*
*   `grant_database_url` (TEXT) - *URL of the funder's public grant database*
*   `funder_source` (ENUM: 'irs_990pf', 'grants_gov', 'manual', 'other') - *Which ingestion adapter created this record*
*   `last_synced_at` (TIMESTAMP) - *Last successful sync from source*

**5. `grants`**
*   `id` (UUID, PK)
*   `funder_id` (FK -> funders)
*   `title` (VARCHAR)
*   `description` (TEXT)
*   `amount_min` (NUMERIC)
*   `amount_max` (NUMERIC)
*   `deadline` (DATE)
*   `category` (VARCHAR, Indexed)
*   `eligibility` (TEXT)
*   `source_url` (VARCHAR)
*   `embedding` (VECTOR) - *Stores the AI semantic representation of the grant. Used for "Vector Search" to find relevant grants instantly before detailed AI scoring.*
*   `search_vector` (TSVECTOR) - *For high-performance traditional keyword search.*
*   `source` (TEXT) - *Which ingestion adapter created this record (e.g. 'grants_gov', 'ca_state', 'ny_state', 'ford_foundation'). **Unconstrained text** — enforced via TypeScript enum in `types.ts`, not a DB CHECK constraint, so new adapters never require a schema migration.*
*   `external_id` (TEXT) - *ID from the source system. For Grants.gov: `OpportunityID` (stable integer, cast to string). For Socrata: dataset row ID. Combined with `source` as a unique deduplication key.*
*   `grant_status` (TEXT: 'active' | 'expired' | 'archived') - *Lifecycle state. A nightly job marks records expired when `deadline < now()`.*
*   `cfda_number` (TEXT, nullable) - *Catalog of Federal Domestic Assistance / Assistance Listings Number. Federal grants only (format: `##.###`); null for all other sources.*
*   `eligible_states` (TEXT[], nullable) - *Two-letter state codes where this grant can be applied. NULL = no geographic restriction. Hard-filtered in matching before any AI call.*
*   `eligible_countries` (TEXT[], nullable) - *ISO country codes. NULL = unrestricted (not defaulted to US — adapters set this explicitly to avoid misclassifying international foundation grants).*
*   `posted_date` (DATE, nullable) - *When the opportunity was posted by the source. Used as the delta-sync cursor for the Grants.gov daily REST sync ("give me everything posted since yesterday").*
*   `archive_date` (DATE, nullable) - *When the source fully archives the record. Distinct from `deadline`: deadline passing → `'expired'`; archive_date passing → `'archived'`. See Lifecycle Management.*
*   `funding_type` (TEXT, nullable) - *Funding instrument type. Values: `'grant'` \| `'cooperative_agreement'` \| `'procurement_contract'` \| `'other'`. Allows filtering out procurement contracts, which are rarely relevant to nonprofits.*
*   `last_synced_at` (TIMESTAMP) - *Last successful re-sync from source*
*   `raw_data` (JSONB) - *Original API/scrape response. Preserved for debugging and schema re-parsing.*

### C. The Application Pipeline

This tracks the specific relationship between an Organization and a Grant. This replaces the simple "Saved Grants" list.

**6. `pipeline_entries`**
*   `id` (UUID, PK)
*   `organization_id` (FK -> organizations)
*   `grant_id` (FK -> grants)
*   `status` (ENUM: 'saved', 'in_progress', 'submitted', 'awarded', 'declined')
*   `match_score` (INTEGER) - *Cached score from Gemini so we don't re-calculate constantly.*
*   `match_reasoning` (TEXT) - *Cached explanation.*
*   `user_notes` (TEXT) - *Private notes.*
*   `updated_at` (TIMESTAMP)

**7. `application_drafts`**
*   `id` (UUID, PK)
*   `pipeline_entry_id` (FK -> pipeline_entries)
*   `question` (TEXT)
*   `draft_response` (TEXT)
*   `version` (INTEGER)

### D. Compliance & Intelligence (The "Guardrails")

This section manages the dynamic lists of banned words and sensitivity settings. Storing this in the DB allows for real-time updates without code deployment.

**8. `compliance_packs`**
*   `id` (UUID, PK)
*   `name` (VARCHAR) (e.g., "Federal 2025", "California State", "DEI Friendly")
*   `description` (TEXT)
*   `is_active` (BOOLEAN) - *Global kill-switch for a pack.*

**9. `compliance_rules`**
*   `id` (UUID, PK)
*   `pack_id` (FK -> compliance_packs)
*   `term` (VARCHAR) (e.g., "advocacy")
*   `alternatives` (TEXT[]) (e.g., ["support efforts", "awareness"])
*   `category` (VARCHAR)
*   `severity` (ENUM: 'critical', 'warning')

**10. `organization_compliance_settings`**
*   `organization_id` (FK -> organizations)
*   `pack_id` (FK -> compliance_packs)
*   `enabled` (BOOLEAN)
*   *Notes: This allows an organization to "subscribe" to multiple compliance packs (e.g., enabling both "Federal 2025" and "State of Texas").*

**11. `ingestion_logs`** *(new — Phase B)*
*   `id` (UUID, PK)
*   `source` (TEXT) - *Which adapter ran (e.g. 'grants_gov', 'ca_state')*
*   `started_at` / `completed_at` (TIMESTAMP)
*   `status` (ENUM: 'running', 'completed', 'failed')
*   `grants_added`, `grants_updated`, `grants_skipped`, `funders_added` (INTEGER) - *Run counters*
*   `error_message` (TEXT) - *Populated on failure*
*   `triggered_by` (TEXT: 'manual', 'scheduled', 'admin_ui')
*   *RLS: Readable by organization admins only. Written by ingest scripts via service role key.*

### E. Performance & Indexes

1.  **GIN Index on `grants.search_vector`**: Lightning-fast keyword searching (e.g., "Find grants mentioning 'hydroponics'").
2.  **HNSW Index on `grants.embedding`**: Fast approximate nearest-neighbor search for AI matching.
3.  **B-Tree Index on `grants.deadline`**: Lifecycle filtering ("upcoming" vs "expired").
4.  **B-Tree Index on `grants.archive_date`**: Supports Step 2 of the two-step lifecycle job (archive_date passing → `'archived'`).
4.  **Composite Index on `(grant_status, deadline)`**: Most common query pattern — active grants sorted by deadline.
5.  **Unique Partial Index on `(source, external_id) WHERE external_id IS NOT NULL`**: Prevents duplicate ingestion of the same grant across re-runs.

---

## 5. Plan of Action (Sprints)

Here is a proposed sprint-based plan to build the MVP.

*   **Sprint 1: Project Setup & Profile Creation.**
    *   Initialize React project with TypeScript and Tailwind CSS.
    *   Build the main application layout (sidebar navigation, content area).
    *   Implement the "Settings" page with the detailed organization profile form.
    *   Use `useState` and `localStorage` to manage profile state.

*   **Sprint 2: Grant Data & Search UI.**
    *   Create the mock grant data structure.
    *   Build the "Search Grants" page UI.
    *   Implement client-side search and filtering logic.
    *   Build the grant detail view page.
    *   **New:** Implement Saved Grants view and bookmarking logic.

*   **Sprint 3: Core AI Integration (Matching).**
    *   Set up the `geminiService` to communicate with the Gemini API.
    .   Implement the `findMatchingGrants` function.
    *   Integrate the AI relevance scores and explanations into the grant list and detail pages.
    *   Add loading states and error handling for API calls.

*   **Sprint 3.5: Grant Deep-Linking (Mock Phase — pre-Sprint 5 foundation).**
    *   Add `slug` field to the `Grant` type in `types.ts` and hardcode human-readable slugs in `mockGrants.ts`.
    *   Rename route param `:grantId` → `:slug`; update `GrantDetailPanel` to look up grants by `slug` instead of `id`.
    *   Update all in-app navigation links (`/grants/${grant.id}` → `/grants/${grant.slug}`) across Dashboard, Search, and SavedGrants.
    *   **Standalone deep-link mode:** `GrantDetailPanel` detects `location.state?.backgroundLocation`. If present → overlay on top of list (current behavior). If absent (direct link) → renders as a white full page with "← Search Grants" back link instead of a dimmed backdrop.
    *   **Copy Link button** in panel footer: copies `{origin}/grants/{slug}` to clipboard with a toast confirmation. One click, no modal.
    *   **Auth redirect for deep links:** before redirecting unauthenticated users to login, save the intended path to `sessionStorage`. After `INITIAL_SESSION` fires with a real session, read from `sessionStorage` and `navigate()` to the saved path. Clears `sessionStorage` entry after use.
    *   *(Sprint 5 will swap the `mockGrants` lookup for a Supabase query and add the `slug` DB column — no further routing changes needed.)*

*   **Sprint 4: Dashboard & Polish.**
    *   Build the Dashboard UI to aggregate top matches and upcoming deadlines.
    *   Refine the overall UI/UX, ensuring a responsive and professional look and feel.
    *   Conduct initial user testing on the core discovery flow.

*   **Sprint 5: Real Data — Phase B1 (Federal + Structured APIs).**
    *   Apply schema migration: add `eligible_states`, `eligible_countries`, `cfda_number` to `grants`; add `state_code`, `country_code` to `organizations`; drop `source` CHECK constraint (see Section 6).
    *   Add `state_code` field to the Settings form (required for geographic filtering).
    *   **Add `slug VARCHAR(255) UNIQUE NOT NULL` to `grants` table.** Slug format: `{slugified-funder}-{slugified-title}-{first-8-of-uuid}` — e.g., `ford-foundation-community-innovation-fund-a1b2c3d4`. Generated once at insert by a shared `generateGrantSlug(title, funder, id)` utility; never updated even if the grant title changes, so shared links remain stable. For Grants.gov ingestion, the `external_id` (opportunity number) is incorporated as the suffix instead of the UUID.
    *   **Backfill slugs** for any records already in the DB before this migration (`UPDATE grants SET slug = ... WHERE slug IS NULL`).
    *   **Generate slug in each ingestion adapter** — call `generateGrantSlug()` before every `upsert` into `grants`. Include `slug` in the upsert conflict resolution (do not overwrite an existing slug on re-sync).
    *   **Switch `GrantDetailPanel` to fetch from Supabase** by slug: `supabase.from('grants').select('*, funders(name)').eq('slug', slug).single()`. Remove the `mockGrants` import.
    *   Build **Grants.gov adapter** (`server/ingest/GrantsGovAdapter.ts`):
        *   **Sync mode** (daily): paginated `v1/api/search2` REST calls — use `OpportunityID` as `external_id`.
        *   **Seed mode** (initial + weekly audit): streaming SAX parse of bulk XML extract (`.zip`). Route returns `202 Accepted` immediately; progress via Supabase Realtime on `ingestion_logs`.
    *   Build **ingestion orchestrator**: Express route `POST /api/admin/ingest/:source`, writes `'running'` log immediately, updates to `'completed'`/`'failed'` on finish. Returns `202 Accepted`.
    *   Build **normalization layer**: each adapter's `normalize()` maps source fields → standard `Grant` interface, including `funder_id` from a prior `upsertFunder()` call.
    *   Implement **AdminIngestion.tsx**: replaces "Coming Soon" stub with run buttons per source, Realtime-updated log table (source, status, counts, duration, errors).
    *   Once grant data is in DB: switch `Search.tsx` and `Dashboard.tsx` to query `grants` table (`grant_status = 'active'`). **Run `DELETE FROM pipeline_entries WHERE grant_id NOT IN (SELECT id FROM grants)`** before enabling — clears orphaned mock-data entries.
    *   Add **geographic pre-filter** to `processGrantsInBackground` in `server.ts`: skip grants where `eligible_states` is set and does not include `org.state_code`. Skip grants where `eligible_countries` is set and does not include `org.country_code`. When `org.state_code` is null, bypass the state filter and show a Dashboard banner: "Add your state in Settings to filter grants by location."

*   **Sprint 6: Real Data — Phase B1 continued (State + Foundation APIs).**
    *   Build **generic Socrata adapter** (`server/ingest/SocrataAdapter.ts`): one adapter configurable per state via a `SocrataConfig` object (endpoint URL, field map, source name). Initial configs: `ny_state`, `wa_state`, `tx_state`.
    *   Build **California CKAN adapter** (`server/ingest/CAStateAdapter.ts`) — CA uses CKAN, not Socrata; needs its own adapter.
    *   Build **Ford Foundation adapter** (`server/ingest/FordFoundationAdapter.ts`): paginate `/grant-api` JSON endpoint.
    *   Build **Gates Foundation CSV importer** (`server/ingest/GatesFoundationAdapter.ts`): parse bulk CSV download.
    *   **Build AdminGrants.tsx**: replaces "Coming Soon" stub — browse, search, soft-delete, and fix data quality issues in the live grants table.
    *   Add **lifecycle management**: scheduled job (or manually triggered admin action) to set `grant_status = 'expired'` where `deadline < now()`.
    *   Enhance Admin Panel: per-source last-run timestamps, counts, error display.

*   **Sprint 7: Real Data — Phase B2 (Master Grantmaker List + 990-PF).**
    *   Build **IRS 990-PF funder seeder**: call GivingTuesday 990 API or parse IRS XML to seed `funders` table with EIN, name, `annual_giving_usd`.
    *   Manually flag top 50 funders with `has_grant_database = true` and `grant_database_url`.
    *   Build scrapers for top structured-DB foundations (Walton, Kellogg, Packard, Carnegie, Rockefeller, Kresge) as individual adapters.
    *   Add **Supabase CLI** as dev dependency (`supabase: ^2.x`); add `npm run db:diff` script for schema drift detection.
    *   **Switch from `schema.sql` to migration-based workflow**: When a production branch and DB environment are created, adopt `supabase migrations` for all future schema changes. `schema.sql` remains the human-readable reference but new changes go through versioned migration files (`supabase/migrations/`). This enables auditable, repeatable deployments across dev/staging/prod environments.

*   **Sprint 8: Phase 2 — AI-Assisted Application Generation.**
    *   Implement the "Draft with AI" feature (previously Sprint 5).
    *   Advanced Gemini prompts for grant-specific question answering.
    *   Rich text editor for draft refinement.

*   **Sprint 9: Pre-Launch — Monetization, Notifications & Team Features.**
    *   **Stripe integration:** Add `subscription_tier` to `organizations` table. Implement Stripe Checkout for Free/Pro/Team tiers. Supabase Edge Function to sync subscription state. Enforce feature limits by tier.
    *   **Email notifications:** Integrate Resend or SendGrid. Send deadline reminders (7-day, 1-day), new matching grant alerts, pipeline status change emails. Use Supabase Edge Functions or a scheduled server job.
    *   **Team invite UI:** Allow org admins to invite members by email. Wire up `organization_members` role management (currently schema-only). Add role assignment UI in Settings.
    *   **Export:** AI-generated drafts exportable to `.docx`. Pipeline data exportable as CSV.

*   **Sprint 10+: Phase 3 — Tracking & Management.**
    *   Kanban-style grant tracking board.
    *   Deadline and reporting calendar view.

---

## 6. Phase B Data Ingestion Architecture

### Overview

The ingestion pipeline is a **modular adapter system** running server-side. Each data source has its own adapter script; a shared orchestrator handles deduplication, upsert, and logging. The admin panel in the app provides a UI to trigger runs and monitor status.

```
┌────────────────────────────────────────────────────┐
│              Admin Panel (React page)              │
│  [Run Grants.gov] [Run CA State] [Run Ford] ...    │
│  Table: ingestion_logs (source, status, counts)    │
└─────────────────────┬──────────────────────────────┘
                      │ POST /api/admin/ingest/:source
┌─────────────────────▼──────────────────────────────┐
│         Ingestion Orchestrator (server.js)         │
│  - Validates admin auth (service role key)         │
│  - Creates ingestion_logs row (status: 'running')  │
│  - Calls source adapter                            │
│  - Deduplicates via source + external_id index     │
│  - Upserts to grants + funders tables              │
│  - Updates ingestion_logs row (completed/failed)   │
└──────┬──────────┬──────────┬──────────┬────────────┘
       ▼          ▼          ▼          ▼
  Grants.gov   CA State   Ford API  Gates CSV
   Adapter     Adapter    Adapter   Adapter
  (search2)   (CKAN API) (/grant-  (bulk CSV)
                           api)
```

### Adapter Pattern

All adapters implement the `IngestAdapter` TypeScript **interface** (not an abstract class — interfaces are more flexible, easier to unit test, and don't impose a class hierarchy):

```typescript
export interface IngestAdapter {
  source: string;                                         // matches grants.source value
  fetch(params?: AdapterParams): AsyncGenerator<RawRecord>;
  normalize(raw: RawRecord): NormalizedGrant | null;     // null = skip this record
}
```

Each adapter is responsible for calling `upsertFunder(raw)` before returning a normalized grant, so `funder_id` is always populated. The orchestrator handles deduplication, upsert, and log writes — adapters never touch `ingestion_logs` directly.

**`source` field strategy:** The `grants.source` column is unconstrained text. Allowed values are maintained as a TypeScript const in `server/ingest/sources.ts` and enforced at compile time — no DB CHECK constraint. This means adding a new adapter (`'ny_state'`, `'walton_family'`, etc.) never requires a schema migration.

### Source Adapters (Phase B1)

| Adapter | File | Source | Mode | `external_id` |
|---------|------|--------|------|---------------|
| `GrantsGovAdapter` | `server/ingest/GrantsGovAdapter.ts` | `api.grants.gov/v1/api/search2` | **sync** (REST delta, daily) + **seed** (XML stream, initial/weekly) | `OpportunityID` (stable int, cast to string) |
| `SocrataAdapter` | `server/ingest/SocrataAdapter.ts` | Generic Socrata Open Data API | sync | Dataset row `id` |
| `CAStateAdapter` | `server/ingest/CAStateAdapter.ts` | `data.ca.gov` CKAN API | sync | CKAN resource row ID |
| `FordFoundationAdapter` | `server/ingest/FordFoundationAdapter.ts` | `fordfoundation.org/grant-api` | sync (paginated JSON) | Ford internal grant ID |
| `GatesFoundationAdapter` | `server/ingest/GatesFoundationAdapter.ts` | CSV bulk download | seed (one-time import) | Row index or Gates grant ID |

**Socrata state configs** (one generic adapter, per-state config objects):

| Config key | Portal | `source` value |
|---|---|---|
| `NY_GRANTS` | `data.ny.gov` | `'ny_state'` |
| `WA_GRANTS` | `data.wa.gov` | `'wa_state'` |
| `TX_GRANTS` | `data.texas.gov` | `'tx_state'` |

### Source Adapters (Phase B2)

| Adapter | Source | Notes |
|---------|--------|-------|
| `irs990pf.js` | GivingTuesday 990 API / IRS XML | Seeds `funders` table with ~159K grantmakers |
| `waltonFamily.js` | waltonfamilyfoundation.org | Structured grant DB, scrapeable |
| `kellogg.js` | wkkf.org/awarded-grants | Structured grant DB |
| `packard.js` | packard.org | Since 2015 |
| `carnegie.js` | carnegie.org/grants | Since 2004 |
| `rockefeller.js` | rockefellerfoundation.org | Past 5 years |

### Grants.gov Dual-Path Strategy

Federal grants use a two-mode ingestion approach:

- **Sync mode (daily):** Call `v1/api/search2` REST endpoint with a date filter for grants posted in the last 24 hours. Fast, targeted, catches new postings.
- **Seed mode (initial + weekly audit):** Download and stream-parse the bulk XML extract (`GrantsDBExtractYYYYMMDD.zip`). Used for the first-ever database population and a weekly full-state reconciliation to catch any records the REST delta may have missed.

**Important implementation note:** The XML extract unzips to 150–300MB. Never parse it in the Express request handler synchronously — it will block the event loop. The route returns `202 Accepted` immediately, and the parsing runs in a background process with progress flowing back via Supabase Realtime on `ingestion_logs`. Use a SAX streaming parser (not `xml2js` buffered parse):

```typescript
import sax from 'sax';
const parser = sax.createStream(true, { trim: true });
parser.on('closetag', async (tag) => {
  if (tag === 'OpportunityDetail') await upsertGrant(normalize(accumulated));
});
fs.createReadStream(extractPath).pipe(gunzip()).pipe(parser);
```

### GrantsGovAdapter Normalization Reference

Complete field mapping from Grants.gov XML → our `grants` / `funders` schema. Sourced from the official XML extract documentation. All dates in the XML use `MMDDYYYY` format and must be parsed accordingly.

| XML Element | Our Column | Notes |
|---|---|---|
| `OpportunityID` | `external_id` | Cast to string. Stable integer — use this, not `OpportunityNumber` |
| `OpportunityTitle` | `title` | — |
| `Description` | `description` | Max 18,000 chars |
| `AgencyName` | `funders.name` | Via `upsertFunder()`; dedup on `AgencyCode` |
| `AgencyCode` | `funders` lookup key | Store in `raw_data`; use as identity key when upserting funder |
| `AwardCeiling` | `amount_max` | `0` → `null` (means "discretionary / not specified") |
| `AwardFloor` | `amount_min` | `0` → `null` |
| `EstimatedTotalProgramFunding` | `raw_data` only | Total pot across ALL awards — ≠ `amount_max`. Do not conflate. |
| `CFDANumbers` | `cfda_number` | Format `##.###`. Multiple values → join with `, ` |
| `CategoryOfFundingActivity` | `category` | **Decode via `FUNDING_ACTIVITY_CODES` map** (see below) |
| `OpportunityCategory` | `raw_data` only | D/M/C/E/O — funding mechanism metadata, not useful to end users |
| `FundingInstrumentType` | `funding_type` | Decode: `G`→`'grant'`, `CA`→`'cooperative_agreement'`, `PC`→`'procurement_contract'`, `O`→`'other'` |
| `EligibleApplicants` | `eligibility` | **Decode via `ELIGIBLE_APPLICANT_CODES` map** (see below). Multiple codes possible — join decoded labels. Append `AdditionalInformationOnEligibility` if present. |
| `PostDate` | `posted_date` | Parse `MMDDYYYY` → `Date` |
| `CloseDate` | `deadline` | ⚠️ **FORECAST ONLY per docs** — verify actual synopsis element name against a real XML file before shipping. See risk note below. |
| `ArchiveDate` | `archive_date` | Parse `MMDDYYYY` → `Date`. Triggers `grant_status='archived'` when past. |
| `AdditionalInformationURL` | `source_url` | — |
| `CostSharingOrMatchingRequirement` | `eligibility` (append) | If `"Yes"`, append `"Cost sharing or matching required."` to eligibility text |
| `GrantorContactEmail` | `funders.contact_email` | Via `upsertFunder()` |
| `LastUpdatedDate` | `last_synced_at` | Parse `MMDDYYYY` → `Date` |
| `eligible_countries` | `['US']` | Set explicitly — all federal grants are US-only |
| `eligible_states` | `null` | Federal grants are generally unrestricted by state |
| `source` | `'grants_gov'` | — |
| `grant_status` | `'active'` | Set at ingest time; lifecycle job handles expiry/archival |
| *(all fields)* | `raw_data` | Full record always preserved for re-parsing |

**⚠️ Risk: `CloseDate` is documented as "Forecast only"**

The Grants.gov XML docs mark `CloseDate` as applying to forecast records only. For synopsis records (actual active grant announcements), the application deadline may use a different XML element name. **Must inspect a real `GrantsDBExtractYYYYMMDD.xml` file before shipping the adapter** to confirm the correct element for synopsis deadline dates. If the element differs, the normalizer needs a branch: `forecast record → CloseDate`, `synopsis record → <correct element>`. The `Version` field ("Forecast X" / "Synopsis X") can be used to detect record type.

---

#### FUNDING_ACTIVITY_CODES Lookup

```typescript
export const FUNDING_ACTIVITY_CODES: Record<string, string> = {
  ACA: 'Affordable Care Act',
  AG:  'Agriculture',
  AR:  'Arts',
  BC:  'Business and Commerce',
  CD:  'Community Development',
  CP:  'Consumer Protection',
  DPR: 'Disaster Prevention and Relief',
  ED:  'Education',
  ELT: 'Employment, Labor and Training',
  EN:  'Energy',
  ENV: 'Environment',
  FN:  'Food and Nutrition',
  HL:  'Health',
  HO:  'Housing',
  HU:  'Humanities',
  IS:  'Income Security and Social Services',
  ISS: 'Information and Statistics',
  LJL: 'Law, Justice and Legal Services',
  NR:  'Natural Resources',
  RA:  'Recovery Act',
  RD:  'Regional Development',
  ST:  'Science and Technology and Other Research and Development',
  T:   'Transportation',
  O:   'Other',
};
```

#### ELIGIBLE_APPLICANT_CODES Lookup

```typescript
export const ELIGIBLE_APPLICANT_CODES: Record<string, string> = {
  '99': 'Unrestricted',
  '00': 'State governments',
  '01': 'County governments',
  '02': 'City or township governments',
  '03': 'Special district governments',
  '04': 'Independent school districts',
  '05': 'Public/state-controlled institutions of higher education',
  '06': 'Federally recognized tribal governments',
  '07': 'Federally recognized tribal organizations',
  '08': 'Public and Indian housing authorities',
  '11': 'Native American tribal organizations (non-federally recognized)',
  '12': 'Nonprofits with 501(c)(3) status',
  '13': 'Nonprofits without 501(c)(3) status',
  '20': 'Private institutions of higher education',
  '21': 'Individuals',
  '22': 'For-profit organizations (non-small business)',
  '23': 'Small businesses',
  '25': 'Other (see eligibility text)',
};
```

These maps live in `server/ingest/grantsgov-codes.ts` and are imported by `GrantsGovAdapter.ts`. They are also used by the REST (sync mode) adapter since the `search2` API returns the same coded values.

---

### Geographic Filtering

Grant matching applies a **hard geographic pre-filter** before any AI scoring call, eliminating ineligible grants and saving Gemini API quota:

```typescript
const eligibleGrants = allGrants.filter(grant => {
  const stateOk = !grant.eligible_states?.length
    || grant.eligible_states.includes(org.state_code ?? '');
  const countryOk = !grant.eligible_countries?.length
    || grant.eligible_countries.includes(org.country_code ?? 'US');
  return stateOk && countryOk;
});
```

**When `org.state_code` is null:** bypass the state filter entirely and show a Dashboard banner: *"Add your state in Settings to filter grants by location."* Never silently exclude grants because state isn't configured.

**`eligible_countries` null semantics:** `NULL` means no geographic restriction (not US-only). Adapters that serve US-only sources (Grants.gov, CA CKAN) explicitly set `eligible_countries = ['US']`. International foundation adapters leave it `NULL`.

### Deduplication Strategy

Every grant record has a `source` + `external_id` pair. A **unique partial index** (`WHERE external_id IS NOT NULL`) ensures re-running an adapter never creates duplicates — it upserts instead. Manually-entered grants use `source = 'manual'` with `external_id = NULL`, which is excluded from the unique constraint.

### pipeline_entries Transition (Mock → DB)

When switching Dashboard and Search from `mockGrants` to the real `grants` table, existing `pipeline_entries` rows are orphaned — they reference mock grant IDs that exist nowhere in the DB. **Before enabling the cutover, run:**

```sql
DELETE FROM pipeline_entries
WHERE grant_id NOT IN (SELECT id::text FROM grants);
```

This is safe: the background matching job will re-score from scratch, and the DB starts empty so there is nothing valuable to lose. The `pipeline_entries` table will repopulate automatically as users view their dashboard.

### Lifecycle Management

A scheduled job (or manually triggered admin action) runs two sequential steps:

```sql
-- Step 1: application window closed → expired
UPDATE grants SET grant_status = 'expired'
WHERE deadline < now() AND grant_status = 'active';

-- Step 2: source has fully archived the record → archived
UPDATE grants SET grant_status = 'archived'
WHERE archive_date < now() AND grant_status IN ('active', 'expired');
```

All user-facing queries filter on `grant_status = 'active'` so expired and archived grants never appear in search or recommendations. The `archive_date` index (`grants_archive_date_idx`) keeps Step 2 fast even at scale.

### Master Grantmaker List Strategy

1. Seed `funders` from IRS 990-PF data → ~159K US grantmaking organizations with EIN and `annual_giving_usd`
2. Sort by `annual_giving_usd` DESC to identify highest-value targets
3. Manually or semi-automatically flag `has_grant_database = true` and set `grant_database_url` for top 200–500 funders
4. Build scrapers incrementally, prioritizing foundations with structured/JSON grant listings
5. Track scraping coverage in the admin panel

### Supabase CLI for Schema Drift Detection

Install as a dev dependency:
```bash
npm install --save-dev supabase
npx supabase login
npx supabase link --project-ref <your-project-ref>
```

Then at any time:
```bash
npm run db:diff    # → npx supabase db diff --schema public  (requires Docker)
npm run db:dump    # → npx supabase db dump --schema public  (requires Docker)
```

**Note:** `db diff` and `db dump` require Docker Desktop for their shadow database. Without Docker, use `inspect` commands instead — these connect directly to the live DB with no Docker dependency:

```bash
npx supabase inspect db table-stats --linked   # live table sizes + row counts
npx supabase inspect db index-stats --linked   # index usage
npx supabase inspect db db-stats --linked      # cache hit rates, DB size
```

These allow verifying live DB state against `schema.sql` without Docker.

---

## 7. Product & Monetization Roadmap

> See `COMPETITIVE_ANALYSIS.md` for full competitor profiles, pricing landscape, and feature matrix.

### Competitive Positioning

Benvolo targets the gap between cheap writing-only tools ($20–30/month) and expensive full-lifecycle platforms ($179–499/month). Our differentiators:
- **Compliance packs** — granular banned-word checking with alternatives, multi-pack subscriptions. No direct competitor does this well.
- **Open data strategy** — free public APIs + 990-PF data avoids $6K+/year Candid costs at the Phase B stage.
- **Full lifecycle at mid-market price** — discovery + writing + tracking + compliance in one product.

### Pricing Tiers

| Tier | Price | Key Limits | Target User |
|------|-------|------------|-------------|
| **Free** | $0 | 5 saved grants, 2 AI drafts/month | Acquisition / trial |
| **Pro** | $39/month per user | Unlimited search, matching, drafting, pipeline, compliance packs | Individual grant seekers, small nonprofits |
| **Team** | $149/month flat (3 seats) + $15/additional seat | Everything in Pro + team invites, role management, admin dashboard | Mid-size nonprofits, grant consultants |
| **Enterprise** | Custom | Everything in Team + SSO, white-labeling, API access | Universities, hospital systems, large foundations |

**Implementation:** Stripe Checkout. Add `subscription_tier` (enum: 'free', 'pro', 'team', 'enterprise') to `organizations` table. Supabase Edge Function syncs Stripe webhook → DB. Frontend checks tier before unlocking features.

### Admin & Role Management

**Two distinct privilege levels:**

1. **Platform admin** (`platform_role = 'platform_admin'` on `profiles`) — Benvolo staff. Access to ingestion pipeline, `ingestion_logs`, system-wide settings. Granted manually in DB, never via UI.
2. **Org admin** (`role = 'admin'` on `organization_members`) — per-organization admin. Can invite team members, manage roles, view org-level settings.

Regular users have `platform_role = 'user'` (default). The ingestion admin panel is only visible to `platform_admin` users.

**Per-org roles — already designed in, needs UI:**

The `organization_members` table stores `(organization_id, user_id, role)` with a unique constraint on the pair. This means a user can already have **different roles at different organizations** at the schema level — e.g., a grant consultant can be `admin` at their own org and `viewer` at three client orgs simultaneously. This is the correct multi-tenant design and mirrors how Instrumentl handles "collaborator seats."

The `profiles.role` column is a legacy MVP field that doesn't specify which org it belongs to. It should be **deprecated** in a future sprint in favour of `organization_members` as the sole source of org-level role truth.

**Roles implementation — text constraints vs. a roles table:**

All roles are currently stored as text with CHECK constraints. This is appropriate for now. A dedicated `roles` lookup table is worth considering when:
- Enterprise tier customers need **custom roles** not in the current set
- Role metadata (display names, permission bitmasks, descriptions) needs to be stored
- The number of distinct roles grows beyond ~6

Until then, the text + CHECK approach is simpler, faster (no join), and sufficient. This is a **Phase 4 / Enterprise tier upgrade**.

**Current role values:**
- `platform_role`: `'user'` (default) | `'platform_admin'` (Benvolo staff only, set manually in DB)
- `organization_members.role`: `'admin'` | `'editor'` | `'viewer'`

### Feature Gaps vs. Competitors (Pre-Launch Checklist)

Items table stakes for a paid product:

- [ ] **Email notifications** — deadline reminders (7-day, 1-day), new match alerts (Sprint 9)
- [ ] **Stripe payment integration** — Free/Pro/Team tiers with entitlement enforcement (Sprint 9)
- [ ] **Team invite UI** — invite by email, assign roles (Sprint 9)
- [ ] **Export** — AI drafts to `.docx`, pipeline to CSV (Sprint 9)
- [ ] **Free trial / freemium tier** — gated by `subscription_tier` (Sprint 9)
- [ ] **Error boundary** — currently any render error crashes the entire app (Sprint 5)
- [ ] **Smart Content Library** — feed previous `application_drafts` as Gemini context (Sprint 8)
- [ ] **Funder intelligence** — use ingested 990-PF data for historical giving reports (Phase 4)

---

## 8. Technical Debt & Refactoring Backlog

Items identified during code review (Feb 2026). Ordered by priority.

### Architecture

1.  **Move source files into `src/` directory.** All `.tsx`/`.ts` files currently live at the repo root. Standard Vite convention uses `src/`. Separate page-level components (`Dashboard`, `Search`, `Settings`, `SavedGrants`, `UserProfile`) into `src/pages/` and shared UI (`Header`, `Sidebar`, `GrantDraftingModal`, `icons`) into `src/components/`.

2.  **Add React Router for URL-based navigation.** ✅ *Done Feb 2026.* Migrated from `View` state to React Router v6 with `BrowserRouter`. All pages colocated under `pages/` directory. Route guards (`RequireOrg`, `RequirePlatformAdmin`) implemented. See **Section 9** for full routing plan and **Section 13** for tab refresh diagnosis.

3.  **Centralize Supabase data operations.** The Supabase client is called directly from 5 components (`App`, `Dashboard`, `Onboarding`, `Header`, `Auth`). Create a service layer (e.g., `src/services/dataService.ts`) or move data mutations behind Express routes to consolidate business logic, enable server-side validation, and reduce RLS surface area. The Onboarding flow (4 sequential inserts with no transaction/rollback) is the highest-risk area.

4.  **Move `@google/genai` to server-only dependency.** It's currently in the top-level `dependencies` and gets resolved during client builds even though it's only used in `server.js`. Consider a separate `server/package.json` or Vite `external` config.

5.  **Eliminate `complianceList` duplication.** `data/complianceList.ts` and `data/complianceList.js` contain identical data because `server.js` can't import TypeScript. The long-term fix is to migrate the hardcoded list into the `compliance_packs` + `compliance_rules` tables (now in schema) and have `server.js` fetch it from Supabase at startup. Short-term: use a shared `.json` file or compile the server with `tsx`/`tsup`.

### Functionality

6.  **Wire up real password change.** `UserProfile.tsx` "Update Password" button is simulated with `alert()`. Either call `supabase.auth.updateUser({ password })` or remove the form to avoid confusing users.

7.  **Handle or remove the `urls` parameter.** `GrantDraftingModal` collects URLs from the user and sends them to `/api/generate-draft`, but `server.js` never includes them in the Gemini prompt. Either fetch/summarize the URL content server-side and inject it, or remove the URL input UI.

### Security

8.  **XSS in `index.tsx`.** ✅ *Fixed Feb 2026.* `error.message` and `error.stack` were being set via `innerHTML`, allowing script injection if an error message contained HTML. Replaced with `textContent` assignment.

9.  **Typed error handling.** Five instances of `catch (error: any)` across `App.tsx`, `Auth.tsx`, `Onboarding.tsx`, `index.tsx`. Replace with `catch (error: unknown)` and use a type guard helper (`isError(e)`).

10. **Add React Error Boundary.** Any unhandled render error currently crashes the entire app with a blank screen. Wrap the app in an `<ErrorBoundary>` component that shows a friendly fallback UI.

### Code Quality

11. **Extract `<GrantCard>` component.** ✅ *Done Feb 2026.* Shared `<GrantCard>` replaces duplicated card markup in Dashboard, Search, and SavedGrants.

12. **Extract `ScoreBadge` from Dashboard.** ✅ *Done Feb 2026.* Removed from Dashboard render body; absorbed into `<GrantCard>`.

13. **Extract shared form input styles.** Input/label styling repeated across `Settings.tsx`, `UserProfile.tsx`, and `Onboarding.tsx`. Candidate for a `<FormField>` wrapper component.

14. **Trim data sent to API.** `Dashboard` sends the full `OrganizationProfile` object to `/api/match-grants`. The server only uses `mission_statement`, `activities`, and `emphasize_keywords`. Send only what's needed.

15. **Add ESLint + Prettier.** No linting configured. Add `eslint`, `eslint-plugin-react`, `eslint-plugin-react-hooks`, `@typescript-eslint/eslint-plugin`, and `prettier`. Prevents accumulation of further code quality debt.

16. **Enable TypeScript strict mode.** `tsconfig.json` does not set `"strict": true`. Enabling it will surface hidden type errors and prevent future bugs.

17. **Deprecate `profiles.role`.** The `role` column on `profiles` is a legacy single-org assumption. Now that `organization_members` stores per-org roles correctly, `profiles.role` is ambiguous and unused. Remove it in a future migration once the team invite UI (Sprint 9) is live and `organization_members` is the confirmed source of truth.

18. **Clean up minor lint.** Remove leftover `// FIX:` comment in `Header.tsx:4`. Evaluate whether `emphasize_keywords` should be `string[]` instead of `string` (currently stored and sent as comma-separated text).

---

## 9. Multitenancy UX/UI Plan

> Research completed Feb 2026. **No code changes made yet.** Design comp review complete (Vercel referenced as example). Final UX model agreed below.

### UX Model: Cross-Org Dashboard as Default Landing

**Key principle:** The dashboard is the default landing page and shows a **union across all orgs** the user belongs to. The org picker is a "drill deeper" control, not a prerequisite for seeing anything. This is simpler and more appropriate for nonprofit staff than the Vercel-style "pick a team before you see anything" model.

**Navigation flow:**
```
Login
  └── Dashboard (cross-org union view — default landing)
        ├── Summary widgets spanning all orgs
        ├── [Org Picker in sidebar] → Acme Foundation
        │     ├── Grants (scoped to Acme)
        │     ├── Pipeline (scoped to Acme)
        │     ├── Projects (scoped to Acme)
        │     └── Settings / Team (admin only)
        └── [Org Picker] → Riverside Org
              └── ... (same scoped views)
```

**Single-org users** (the majority): land on dashboard, see their one org's data — the picker is present but inert. No friction.

**Multi-org users** (consultants, staff across multiple nonprofits): land on the cross-org dashboard for an at-a-glance view, then use the picker to drill into a specific org when needed.

### Current State vs. Target State

| Layer | Current State | Target State |
|---|---|---|
| DB | `profiles.organization_id` (single FK) read as authoritative | `organization_members` as source of truth (already in schema) |
| Auth context | App.tsx reads single `organization_id` from profile | All user orgs fetched on load; dashboard queries union across all |
| Frontend state | `organizationProfile` is singular | `userOrgs: Org[]` + optional `activeOrgId` (null = cross-org view) |
| Routing | Internal `View` state, URL never changes | Slug-based URLs per org/section (Phase M4) |
| UI | No org switcher; org is implicit | Cross-org dashboard default; org picker in sidebar to drill in |

The DB schema is already correct — `organization_members` supports M:N (user → orgs) with per-org roles. The gap is entirely in the frontend layer.

---

### Phase M1 — Cross-Org Dashboard + Org Picker (Low lift, high value)

**Goal:** Dashboard shows a union view across all user's orgs by default. Org picker in sidebar lets users navigate into a specific org's scoped views.

**Dashboard (cross-org, default landing):**
- **Summary widgets:** total saved grants across all orgs, pipeline counts by status, upcoming deadlines within 30 days
- **Org cards:** one card per org the user belongs to — name, role badge, key stats (saved grants, active projects, next deadline). Clicking an org card navigates into that org's scoped view.
- **Recent activity feed:** last N actions across all orgs (grant saved, pipeline status changed, note added)
- **Quick actions:** "Search Grants," "Create New Org"

**Org Picker (sidebar, always visible):**
- Top of left sidebar: shows "All Organizations" when in cross-org view, or the active org name when drilled in
- Click opens dropdown listing all user's orgs + "All Organizations" option at top
- Active selection indicated with checkmark
- Footer: "Create New Organization" + "Accept an Invitation"
- Platform admins: "Admin Panel" entry at dropdown footer
- Selecting an org navigates into that org's scoped views (grants, pipeline, projects, team, settings)
- Selecting "All Organizations" returns to cross-org dashboard

**Implementation steps:**
1. On app load, query `organization_members JOIN organizations` for all orgs the current user belongs to → store as `userOrgs: Org[]`
2. Default state: `activeOrgId = null` (cross-org dashboard view)
3. Dashboard queries run across all user org IDs when `activeOrgId` is null
4. Org picker selection sets `activeOrgId` → scoped sidebar nav items appear, all queries filter to selected org
5. Persist last `activeOrgId` in localStorage; on login, restore to cross-org dashboard (not the last org)
6. Add `OrgSwitcher` component to sidebar header
7. Show "Viewing [Org Name]" label when drilled in; "All Organizations" when at top level

**Files to modify:** `App.tsx` (state), sidebar/nav component, new `OrgSwitcher.tsx` component.

**No DB schema changes required.**

---

### Phase M2 — Role-Adaptive Dashboard Widgets

**Goal:** Dashboard content adapts to the user's role(s) across their orgs.

**Cross-org dashboard widgets:**

For all users:
- Org cards (one per org — name, role, saved grant count, next deadline)
- Upcoming deadlines across all orgs (sorted by date, next 30 days)
- Recent activity feed (last 10 actions across all orgs)
- Quick actions: "Search Grants," "Create New Org"

For users who are **org admin in at least one org** (elevated):
- Pipeline health summary per org (grants by status)
- Pending team invitations count (across admin orgs)

**Org-scoped dashboard (when drilled into a specific org):**

For org members (editor/viewer):
- Active projects with status badges and grant counts
- Deadline alerts for this org (7/14/30 days)
- Recent activity in this org
- Quick actions: "Search Grants," "View Pipeline"

For org admins:
- All member content, plus:
- Team activity summary (who did what)
- Pipeline health for this org
- Member count + pending invite count

For platform admins:
- Same as org admin when operating within an org
- Separate `/admin` route for global platform oversight (already partially built)

---

### Phase M3 — Email Invitation Flow

**Goal:** Org admins can invite anyone by email, not just existing Benvolo users.

**Current state:** `TeamManagement.tsx` can add members, but only if they already have a Benvolo account.

**Target flow:**
1. Admin enters any email address in Team Management → selects role (Admin / Editor / Viewer)
2. System sends invite email via `supabase.auth.admin.inviteUserByEmail()` with org context in metadata
3. Recipient clicks link:
   - **Existing user:** directly joins org with assigned role
   - **New user:** completes quick signup → auto-joins org
4. Pending invites tracked in new `org_invitations` table:
   ```sql
   create table org_invitations (
     id uuid primary key default gen_random_uuid(),
     organization_id uuid references organizations(id),
     email text not null,
     role text not null check (role in ('admin', 'editor', 'viewer')),
     invited_by uuid references profiles(id),
     expires_at timestamptz not null default now() + interval '72 hours',
     accepted_at timestamptz,
     created_at timestamptz default now()
   );
   ```
5. Team Management page shows member list with status badges: "Active" (green), "Pending" (amber), "Inactive" (gray)
6. Admin can "Revoke" pending invites inline

---

### Phase M4 — URL-Based Routing (React Router)

**Goal:** URLs reflect org and section context, enabling deep linking, back button, and shareable links.

**Route structure:**
```
/                                   → redirect to /orgs/[last-active-slug]/dashboard
/orgs/[org-slug]/dashboard          → org dashboard
/orgs/[org-slug]/grants             → grant search (org context)
/orgs/[org-slug]/grants/[grant-id]  → grant detail
/orgs/[org-slug]/pipeline           → saved grants / pipeline
/orgs/[org-slug]/projects           → project list
/orgs/[org-slug]/projects/[id]      → project detail
/orgs/[org-slug]/team               → team management (admin only)
/orgs/[org-slug]/settings           → org settings (admin only)
/admin/*                            → platform admin (platform_admin role only)
/onboarding                         → onboarding flow
```

**Implementation:** React Router v6. Auth middleware in the router validates org membership before rendering org-scoped routes — redirects to 403 or org selector if user lacks access.

**Note:** This is a meaningful refactor of the current `View` state system. Treat as a dedicated sprint.

---

### Phase M5 — Platform Admin Impersonation

**Goal:** Benvolo staff can "view as" any user for support/debugging without needing the user's password.

**Pattern (Makerkit, Intercom, Linear):**
- Admin panel has "View as [user]" button next to each user record
- Clicking re-renders the entire app as that user would see it
- Persistent red banner: "You are viewing as user@email.com — Exit impersonation"
- Banner cannot be dismissed; always visible
- All actions taken during impersonation logged to audit table with `impersonated_by` column

**Technical approach:** Supabase service role key used server-side to generate a short-lived token for the target user. Frontend detects impersonation state and renders the banner.

**Dependency:** Phase M4 (URL routing) makes impersonation easier to implement correctly. Build after M4.

---

### Navigation Architecture (Final Target)

**Cross-org view (default landing):**
```
[Org Picker] — All Organizations ▼       ← top of sidebar; shows "All Organizations"
  ├── Dashboard                           ← cross-org union view (default)
  └── [no other scoped items]

[User Account — bottom of sidebar]
  ├── Profile
  └── Sign Out
```

**Drilled into a specific org:**
```
[Org Picker] — Acme Foundation ▼         ← shows active org name
  ├── Dashboard                           ← org-scoped view
  ├── Grant Search                        ← org-scoped
  ├── Pipeline / Saved Grants             ← org-scoped
  ├── Projects                            ← org-scoped
  ├── Team Members          (admin only)
  └── Org Settings          (admin only)

[User Account — bottom of sidebar]
  ├── Profile
  └── Sign Out

[Admin Panel]   (platform_admin only — in org picker dropdown footer)
```

### Context Clarity Mechanisms

1. **Org picker label** — shows "All Organizations" vs. the active org name; always visible at top of sidebar
2. **Sidebar nav items** — scoped nav (Grants, Pipeline, Projects, Team, Settings) only appears when drilled into an org; at cross-org level only Dashboard is shown
3. **URL slug** — `/dashboard` for cross-org, `/orgs/acme-foundation/grants` when scoped (once M4 is done)
4. **Breadcrumbs** in content area for deep pages: `Acme Foundation › Projects › 2024 Environmental Grants`
5. **Impersonation banner** — permanent red bar when platform admin is viewing as another user

### Build Order

| Phase | Name | Effort | Value | Dependency |
|---|---|---|---|---|
| M1 | Cross-Org Dashboard + Org Picker | Low | High | None |
| M2 | Role-Adaptive Dashboard Widgets | Medium | High | M1 |
| M3 | Email Invitation Flow | Medium | High | M1 |
| M4 | URL Routing (React Router) | High | Medium | M1 |
| M5 | Platform Admin Impersonation | High | Medium | M4 |

---

## 10. Engineering Backlog (from Feb 2026 audit)

Items from the full codebase security + architecture review. Ordered by priority within each group.

### 🔴 Security (done)
- [x] Privilege escalation: Postgres trigger blocks `platform_role` self-promotion
- [x] JWT auth middleware on all Express AI routes (`requireAuth`)
- [x] Rate limiting: express-rate-limit on AI endpoints (30/min match, 20/min draft)
- [x] Profile email lookup RLS policy — org admins can now invite team members by email lookup
- [x] `custom_ai_instructions` added to `OrganizationProfile` type (eliminates `as any` casts)
- [x] Dead `urls` param removed from `geminiService.ts` and `server.js`

### 🔧 Stability (done)
- [x] **Render-time state mutation** — moved `setCurrentView` out of `renderContent()` into guard `useEffect`s; `renderContent()` returns `null` as brief fallback.
- [x] **Dashboard AI re-fetch on object identity** — changed `useEffect([profile])` to `[profile?.id, profile?.updated_at]`.
- [x] **Helmet security headers** — installed `helmet`, added `app.use(helmet())` to Express.
- [x] **File upload validation** — `/api/generate-draft` now rejects non-PDF MIME types and caps at 5 files.
- [x] **Swallowed errors** — `fetchSavedGrants` shows toast on error; `fetchOrgStats` logs all 3 query errors.
- [x] **Tab refresh / full data re-fetch on token refresh** — Fixed Feb 2026. Supabase fires `TOKEN_REFRESHED` with a new session object every ~50 min, or immediately when returning to a backgrounded tab. Because `session` was in `fetchData`'s `useCallback` dep array, every token refresh caused `fetchData` to re-run, showing the loading spinner and appearing as a page reload. Fix: read session via `sessionRef` inside `fetchData` (same ref pattern used for `activeOrgId`); trigger `fetchData` via `sessionUserId` (`session?.user?.id`) which is stable across token refreshes. See Section 13.

### 🏗️ Architecture (done)
- [x] **React Context** — extracted `AppContext` (session, userProfile, navigation, sidebar) and `OrgContext` (org profile, memberships, grant actions). Dashboard: 10 props → 0. Sidebar: 9 → 2. Header: 5 → 1. Search/SavedGrants/Settings/UserProfile/AdminLayout all prop-free.
- [x] **URL-based routing** — React Router v6 adopted with BrowserRouter, pages/ colocation, and route guards. Done Feb 2026.
- [x] **Parallelize `fetchData` queries** — steps 1+2 (profile + memberships) now run in parallel; steps 3+4 (org profile + member role) run in parallel after step 1.
- [x] **Missing DB indexes** — added `pipeline_entries(organization_id, status)`, `organization_members(user_id)`, `projects(organization_id, status)`.
- [x] **Compliance settings RLS** — replaced `for all` policy with separate INSERT/UPDATE/DELETE policies restricted to `admin` and `editor` roles.
- [x] **server.js → server.ts** — unified TypeScript server replacing the old dual-process setup (Vite dev server + Express on separate ports). Single `tsx server.ts` process: Vite embedded as Express middleware in dev, serves `dist/` in production. All features ported: helmet, rate limiting, supabaseAdmin, requirePlatformAdmin, getAIConfig() with 5-min cache, buildCompliancePromptSection(), all admin endpoints.
- [x] **GrantCard component extraction** — shared `<GrantCard>` replacing duplicated card markup in Dashboard, Search, and SavedGrants. Variants driven by props: `matchScore`, `matchReasoning`, `onDraft`, `onToggleSave`, `showCategory`. Dashboard's inline `ScoreBadge` also removed.
- [x] **Background grant matching + Supabase Realtime** — see Section 11 below for full architecture description.

### 🧹 Code Quality
- [ ] Duplicated utilities: `getOrgColor`/`getOrgInitials` in OrgCard.tsx and OrgSwitcher.tsx → extract to `lib/orgUtils.ts`.
- [ ] `baseInputStyles` redeclared locally in Settings.tsx and UserProfile.tsx instead of importing from constants.
- [ ] Loading spinner SVG copy-pasted in 5 places → extract `<Spinner />` component.
- [ ] `AI_CONFIG_DEFAULTS` in server.js duplicates `DEFAULT_PROMPTS` in AdminAIConfig.tsx.
- [ ] Unused exports: `Badge` import in AdminOrganizations.tsx, `sharedInputStyles` in Settings.tsx, `ComplianceTerm` from complianceList.ts.
- [ ] `as unknown as OrgMembership[]` double cast in App.tsx:181 — type the Supabase query response properly.
- [ ] 6 `any` type instances across App.tsx, Auth.tsx, AdminOrganizations.tsx, AdminUsers.tsx.
- [ ] `OrganizationProfile` has all-optional fields; at least `id` and `name` should be required.

### ♿ Accessibility
- [ ] Modals lack focus trapping, Escape key handling, and focus restoration (ConfirmModal, ProjectForm, GrantDraftingModal, NewOrgModal).
- [ ] Custom dropdowns (OrgSwitcher, Header) lack keyboard arrow-key navigation.
- [ ] Missing `htmlFor` on form labels in UserProfile.tsx and Onboarding.tsx.
- [ ] Grant cards have no semantic landmark structure; bookmark `title` attribute should also be `aria-label`.

### 🐛 Known Bugs (to diagnose & fix)

- [x] **Page appears to reload on tab switch / return from background.** ✅ *Fixed Feb 2026.* Root cause: `session` (full Supabase session object) was in `fetchData`'s `useCallback` dep array. `TOKEN_REFRESHED` auth events produce a new session object with the same user ID but a new access token — enough to invalidate the callback, trigger the effect, and show the full-screen loading spinner. Felt like a page reload. Fix: `sessionRef` stores the current session for reads inside `fetchData`; `sessionUserId` (`session?.user?.id`) triggers the effect only on genuine user changes. See Section 13.

- [x] **Grant matching always returns 0% / "AI analysis unavailable."** — Root causes identified and fixed:
  1. `Promise.all` over all grants simultaneously hit Gemini rate limits → all caught → all returned 0.
     Fixed: sequential `for...of` loop with 150ms delay between requests.
  2. The 0 scores were written to `pipeline_entries` and then served back from cache permanently
     (cache check only excluded `null`, not `0`).
     Fixed: cache read skips entries with `match_reasoning = 'AI analysis unavailable.'`;
     cache write skips error fallbacks so they're retried next run.
  3. Background job approach (see Section 11) eliminates the page-blocking sequential loop entirely.

### ⚡ Performance
- [ ] `savedGrantIds.includes()` is O(n) per card — convert to a `Set`.
- [ ] `filteredGrants` in Search.tsx recomputes every render — add `useMemo`.
- [ ] `handleToggleSaveGrant` and other App.tsx handlers not wrapped in `useCallback`.
- [ ] Large list virtualization — Search page renders all grants as DOM nodes.
- [ ] Password change form in UserProfile is simulated (`alert()`) — implement via `supabase.auth.updateUser` or remove.

---

## 11. Grant Matching Architecture & Scaling Plan

### Current Implementation (Phase 1 — Fire-and-Forget + Supabase Realtime)

**How it works:**

```
Dashboard loads
  └── Fetch valid cached scores from pipeline_entries (fast Supabase read)
      └── Display top 5 immediately (instant for returning users)
          └── If un-scored grants exist:
              ├── Subscribe to Supabase Realtime on pipeline_entries (org-filtered)
              └── POST /api/match-grants/start  ← returns immediately (non-blocking)
                    └── processGrantsInBackground() runs in background
                          └── Score each grant sequentially (150ms delay)
                                └── Write result to pipeline_entries via supabaseAdmin
                                      └── Supabase Realtime pushes to frontend
                                            └── Dashboard top-5 re-sorts live
```

**Key design decisions:**

- `activeMatchingJobs` (`Set<string>`) prevents duplicate parallel jobs for the same org — safe across multiple browser tabs, but **not safe across multiple server instances** (see scaling notes below).
- Error fallbacks (`match_score=0`, `match_reasoning='AI analysis unavailable.'`) are **never written to `pipeline_entries`** — failed grants are automatically retried on the next job run.
- Cache invalidation is triggered by `profile.updated_at` (the `useEffect` dependency). Saving the org profile re-runs the whole effect, which detects un-scored grants and starts a new background job.
- The old `POST /api/match-grants` endpoint (blocking, returns all results) is kept for backward compatibility but is no longer used by the Dashboard.

**When scoring runs:**
1. First time a profile is fully filled in (Dashboard load with un-scored grants)
2. After an org profile is saved (`updated_at` changes → cache miss → re-run)
3. After new grants are ingested (new grant IDs have no `pipeline_entries` row → cache miss → re-run)
4. Never on page load if all grants are already scored (pure Supabase read, no AI)

---

### Scaling Path

#### Stage 1 (Current) — In-process fire-and-forget
- Works for: single-server deployment, < ~1,000 grants, < ~100 concurrent scoring orgs
- Limitation: `activeMatchingJobs` is in-memory → doesn't survive server restart, can't scale horizontally
- The 150ms inter-request delay keeps Gemini API usage well within Tier 1 paid limits (~400 RPM vs 1,000 RPM limit on Flash)

#### Stage 2 — DB-backed job queue (when needed)
Add a `matching_jobs` table to track job state durably:

```sql
create table matching_jobs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid references organizations(id) not null,
  status      text not null check (status in ('queued', 'running', 'completed', 'failed')),
  total       integer not null default 0,
  scored      integer not null default 0,
  started_at  timestamptz,
  completed_at timestamptz,
  created_at  timestamptz default now()
);
```

- `POST /api/match-grants/start` creates a `matching_jobs` row (status: 'queued') instead of using an in-memory Set
- Background worker polls for queued jobs and processes them
- Survives server restarts — jobs resume on next startup
- Multiple server instances can use `SELECT ... FOR UPDATE SKIP LOCKED` to claim jobs safely (no duplicates)
- Frontend subscribes to Realtime on `matching_jobs` for progress, plus `pipeline_entries` for individual scores

#### Stage 3 — Dedicated job queue service (production at scale)
For thousands of orgs and tens of thousands of grants, replace the in-process worker with a dedicated queue service:

| Option | Best For | Notes |
|--------|----------|-------|
| **BullMQ + Redis** | Node.js, self-hosted | Standard choice; supports priorities, retries, rate limiting, cron |
| **Supabase pg_cron** | Already on Supabase | Schedule nightly re-scoring directly in Postgres; simpler stack |
| **Trigger.dev** | Hosted job queue | Native TypeScript, Supabase integration, no infra to manage |
| **Inngest** | Hosted, event-driven | Good for fan-out patterns (one new grant → score for all orgs) |

**Recommended future path:** `pg_cron` for scheduled nightly re-scoring + BullMQ for on-demand scoring triggered by profile saves. Both run against the same `pipeline_entries` table; the Realtime subscription in the frontend works unchanged.

#### Concurrency & Rate Limit Strategy at Scale

The key tension: scoring 10,000 grants × 500 orgs = 5M AI calls. Even at Tier 1 rates, this needs careful batching.

**Approach:**
1. **Pre-filter with embeddings** before AI scoring. Once `grants.embedding` and `organizations.embedding` (pgvector) are populated, a single `<=>` cosine similarity query can rank all grants for an org in milliseconds. Send only the top 50 candidates to Gemini for detailed scoring. This cuts AI calls by 95%+.
2. **Stagger org scoring** — process one org's grants, delay, process next org. Prevents thundering herd on new grant ingestion.
3. **Cache aggressively** — `pipeline_entries` is the cache. A score only expires when `profile.updated_at` changes or a `force_refresh` flag is set.
4. **Delta scoring** — on new grant ingestion, only score the *new* grants against all orgs (not re-score everything). The `external_id`-based deduplication already identifies which grants are truly new.

#### The Embedding Fast-Path (Phase B2 dependency)

Once grants are ingested at scale (Phase B1/B2), the matching flow should shift to:

```
1. Generate org embedding from mission + keywords (once per profile save)
2. pgvector cosine search: SELECT grants ORDER BY embedding <=> org_embedding LIMIT 50
3. Send top 50 to Gemini for detailed scoring (2-3 min background job, not 20+)
4. Cache in pipeline_entries as today
```

This is the architecture that makes Benvolo work at "thousands of grants" scale. The `grants.embedding` and `organizations.embedding` columns are already in the schema — they just need to be populated. Building the embedding pipeline is a **Sprint 7 / Phase B2 dependency**.

---

## Section 12 — Multi-Org Auth Architecture & Future Invitation System

### Current State (Option A, implemented)

Benvolo uses a pure multi-org model: `organization_members` is the single source of truth for org access. `profiles.organization_id` is a legacy column that is no longer written to. Active org selection is stored in client-side React state (auto-selects when a user has exactly one org; shows "All Organizations" view otherwise).

### The Service Role Bootstrapping Problem

Several operations require writing to `organization_members` on behalf of a user who has **no existing memberships** — creating a chicken-and-egg RLS deadlock:

- **Onboarding:** brand-new user creates their first org
- **Invitation acceptance:** invited user joins an existing org for the first time

The anon Supabase client respects RLS. The org-scoped INSERT policy requires the caller to already be an org admin — which new users are not.

**Current fix:** `POST /api/onboarding` runs all four operations (create org → update profile → insert `organization_members` → create project) server-side using the service role key, gated by `requireAuth`. This is safe because:
- Only authenticated users can call it
- The endpoint always operates on `req.user!.id` (from the validated JWT) — you cannot onboard on behalf of another user
- The service role key never leaves the server

**This is not a security concern in the current design**, but it means any new "bootstrapping" flow (invitations, org transfer, etc.) must also go through a server endpoint.

### Long-Term Path: PostgreSQL `SECURITY DEFINER` Functions

The cleaner architectural alternative is to move privilege escalation into the database itself via Postgres functions with `SECURITY DEFINER`. The function runs with the **function owner's** (usually `postgres`) permissions, not the calling user's, so it can bypass RLS for specific, auditable operations:

```sql
CREATE FUNCTION complete_onboarding(
  p_org_name TEXT, p_mission TEXT, p_org_type TEXT,
  p_full_name TEXT, p_job_title TEXT, p_org_size TEXT,
  p_project_name TEXT, p_project_desc TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_org_id UUID := gen_random_uuid();
BEGIN
  INSERT INTO organizations (id, name, mission_statement, org_type) VALUES (v_org_id, p_org_name, p_mission, p_org_type);
  UPDATE profiles SET full_name = p_full_name, job_title = p_job_title WHERE id = auth.uid();
  INSERT INTO organization_members (organization_id, user_id, role) VALUES (v_org_id, auth.uid(), 'admin');
  INSERT INTO projects (organization_id, name, description, status) VALUES (v_org_id, p_project_name, p_project_desc, 'active');
  RETURN v_org_id;
END;
$$;
```

Client would call `supabase.rpc('complete_onboarding', { p_org_name: ..., ... })` — no service role key needed on the server at all for this operation.

**Benefits:** Function logic is versioned in migrations (not scattered in Express routes), privilege escalation is narrow and auditable, the anon client can call it directly.

**When to adopt:** When implementing the invitation system (Phase 3), migrate both onboarding and invitation acceptance to SECURITY DEFINER functions in the same sprint. Until then, the server-side endpoint pattern works correctly.

### Email Invitation System (Future — Phase 3)

When implementing team invitations, the flow should be:

```
1. Org admin → POST /api/invitations
   → Insert into invitations(id, org_id, invited_email, token, expires_at)
   → Send email with magic link: /accept-invite?token=<uuid>

2. Invited user clicks link → signs up or logs in
   → POST /api/invitations/:token/accept (requireAuth)
   → Validate token (not expired, email matches auth user)
   → INSERT into organization_members via service role (or SECURITY DEFINER fn)
   → Mark invitation as accepted

3. App detects new org membership on next fetchData → routes to dashboard
```

**Key decision at that time:** Use the server-side service role pattern (consistent with current onboarding) OR migrate to SECURITY DEFINER function (cleaner long-term). Either works; SECURITY DEFINER is preferred if the project has grown to the point where adding more server endpoints feels heavyweight.

---

## Section 13 — Navigation, Routing & Deep Linking

> **Priority:** Implement before expanding grant card features. Adding a detail view without routing first will require full re-wiring later.

### Current State

Navigation is managed via a `View` state variable in React — the URL stays at `/#` for every page. This means:
- No shareable or bookmarkable URLs
- Browser back/forward buttons don't work
- Deep links (e.g., linking a colleague to a specific grant) are impossible
- Page refresh always lands on Dashboard regardless of where the user was

---

### Step 1 — Express Catch-All (prerequisite for `BrowserRouter`)

Add after **all** `/api/*` routes at the bottom of `server.ts`:

```typescript
import path from 'path';

// Must be last — serves React app for any non-API route
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});
```

This is what makes clean URLs like `/dashboard` and `/grants/abc-123` work in production — without it, a hard refresh on any non-root URL returns a 404 from Express.

---

### Step 2 — React Router Migration

Install `react-router-dom` and replace the `currentView` / `View` state with `<BrowserRouter>` + `<Routes>` in `App.tsx`.

**Route map:**

| Route | Component | Notes |
|---|---|---|
| `/` | redirect → `/dashboard` | |
| `/dashboard` | `Dashboard` | |
| `/search` | `Search` | |
| `/search?q=&category=` | `Search` | URL params preserve filter state across refreshes |
| `/saved` | `SavedGrants` | |
| `/grants/:id` | `GrantDetailPanel` (overlay) | Opens on top of current list page; URL is shareable |
| `/settings` | `Settings` | |
| `/admin/ingestion` | `AdminIngestion` | `platform_admin` only |
| `/admin/grants` | `AdminGrants` | `platform_admin` only |
| `/admin/users` | `AdminUsers` | `platform_admin` only |
| `/admin/audit` | `AuditLog` | `platform_admin` only |

> **Note on org-scoped URLs:** Phase M4 (Section 9) describes the long-term org-slug URL scheme (`/orgs/[slug]/grants`). For now, use flat routes. The M4 migration can rename them once org slugs are implemented — React Router makes that a one-line change.

---

### Step 3 — File Structure: Colocation Pattern

Adopt as we implement — **do not restructure everything at once.** When touching a page for any reason, migrate it to the colocated structure at that time. New pages always start colocated.

**Principle:** Page-specific components and hooks live next to the page. Only components used by **2 or more unrelated pages** go into `shared/`.

```
src/
  pages/
    dashboard/
      index.tsx                  ← Dashboard page
      GrantMatchCard.tsx         ← dashboard-specific card variant (if needed)
    search/
      index.tsx                  ← Search page
      SearchFilters.tsx          ← filter bar (search-only)
    saved-grants/
      index.tsx                  ← SavedGrants page
    grants/
      GrantDetailPanel.tsx       ← /grants/:id right-side overlay
      useGrantDetail.ts          ← fetches grant + funder + pipeline_entry
    settings/
      index.tsx                  ← Settings / OrgProfile page
      OrgProfileForm.tsx
    admin/
      AdminIngestion.tsx
      AdminGrants.tsx
      AdminUsers.tsx
      AuditLog.tsx
  shared/
    components/
      GrantCard.tsx              ← used by dashboard, search, saved-grants
      ui/
        Badge.tsx
        Button.tsx
    context/
      OrgContext.tsx
      AppContext.tsx
    icons/
    utils/
  types.ts
```

---

### Grant Detail Panel — `/grants/:id`

A right-side slide-over panel (480 px wide on desktop, full-screen on mobile). Clicking any `GrantCard` across the app navigates to `/grants/:id`. The underlying list page remains visible behind a dimmed backdrop. Close via X button, `Esc`, or backdrop click — navigates back.

**Data sources:** `grants` JOIN `funders` + `pipeline_entries` (active org, if any).

#### Header
- Grant `title` (large, bold)
- `ScoreBadge` — actual score if `pipeline_entries` row exists, "Match Pending" if org is active but unscored, hidden if no org context
- Funder name + `funder_type` chip (Federal / State / Private Foundation / Corporate / etc.)
- `grant_status` chip: Active (green) / Expired (amber) / Archived (gray)
- Pipeline status chip if a `pipeline_entries` row exists: Saved / In Progress / Submitted / Awarded / Declined

#### Key Figures
| Field | Source column | Display notes |
|---|---|---|
| Award range | `amount_min` / `amount_max` | "$10K – $100K"; if both null → "Amount not specified" |
| Deadline | `deadline` | Red if ≤ 30 days; green otherwise; "No deadline" if null |
| Posted | `posted_date` | "Posted MM/DD/YYYY"; hidden if null |
| Funding type | `funding_type` | Chip: Grant / Cooperative Agreement / Procurement Contract / Other; hidden if null |
| CFDA number | `cfda_number` | Federal grants only; hidden if null |
| Category | `category` | Chip |
| Last synced | `last_synced_at` | "Updated MM/DD/YYYY"; shown in muted text |

#### Description
Full `grant.description` — not truncated. This is the detail view.

#### Match Intelligence *(only when `pipeline_entries` row exists for the active org)*
- Large `ScoreBadge`
- Full `match_reasoning` text from Gemini
- Notes field (`user_notes` from `pipeline_entries`): editable inline; auto-saves on blur

#### Eligibility
- `eligibility` free-text block
- Eligible states: comma-separated state codes if `eligible_states` is set; "No geographic restriction" if null
- Eligible countries: comma-separated if `eligible_countries` is set; "Unrestricted" if null

#### Funder Info *(from `funders` JOIN)*
| Field | Source | Notes |
|---|---|---|
| Name | `funders.name` | Link to `funders.website` if set |
| Type | `funders.funder_type` | Chip |
| Contact email | `funders.contact_email` | `mailto:` link; hidden if null |
| EIN | `funders.ein` | Hidden if null |
| Annual giving | `funders.annual_giving_usd` | Formatted as "$X.XM/yr"; hidden if null |

#### Source Footer
- Source label: e.g., "Source: grants.gov"
- "View original →" link → `source_url` (opens in new tab)

#### Sticky Action Bar
| Action | Condition |
|---|---|
| Save / Unsave (bookmark icon + label) | Always visible when org is active |
| Draft Response button | Always visible when org is active |
| Pipeline status dropdown (Saved → In Progress → Submitted → Awarded / Declined) | Visible when grant is in pipeline |

---

### Tab Refresh Issue

✅ *Diagnosed and fixed Feb 2026.*

**Symptom:** Switching to another browser tab and returning to Benvolo caused a full-screen loading spinner and complete data re-fetch, appearing identical to a page reload. Reproduced locally and on Railway.

**Root cause confirmed: Supabase `TOKEN_REFRESHED` invalidating `fetchData`.**

Supabase auto-refreshes JWTs ~50 minutes into each session, and immediately when returning to a tab that was backgrounded during a pending refresh. The `onAuthStateChange` handler fired `TOKEN_REFRESHED` with a new session object — same user, same ID, but a new `access_token` and therefore a different JS object reference. Because `session` (the full object) was in `fetchData`'s `useCallback` dep array, every token refresh:

1. Invalidated the `fetchData` callback (dep changed)
2. Triggered the `useEffect` watching `fetchData`
3. Called `fetchData()`, which set `setLoadingData(true)`
4. Showed the full-screen "Loading your workspace…" spinner
5. Re-fetched all data from scratch

**Fix applied (`App.tsx`):**
- Added `sessionRef` to store the current session for reads inside `fetchData`, keeping it stable across token refreshes (same pattern used for `activeOrgId`)
- Removed `session` from `fetchData`'s `useCallback` dep array; replaced with reads of `sessionRef.current` (aliased as `sess`)
- Added `sessionUserId` (`session?.user?.id ?? null`) as the effect trigger — this primitive doesn't change on token refresh, only on actual sign-in/sign-out

**Regression introduced and fixed:** Two `session.user.id` references deeper in `fetchData` were missed in the initial fix — they were reading the stale `null` value from the closure, causing `userOrgs` to stay empty and triggering the onboarding screen. All three `session.user.id` references inside `fetchData` are now correctly reading from `sess.user.id`.

