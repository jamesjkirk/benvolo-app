
# Plan of Action: AI Grant Assistant Platform (Project "Benvolo")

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
*   `source` (ENUM: 'grants_gov', 'simpler_grants_gov', 'ca_state', 'ford_foundation', 'gates_foundation', 'irs_990pf', 'manual', 'other') - *Which ingestion adapter created this record*
*   `external_id` (TEXT) - *ID from the source system (e.g. Grants.gov opportunity number). Combined with `source` as a unique deduplication key.*
*   `grant_status` (ENUM: 'active', 'expired', 'archived') - *Lifecycle state. A nightly job marks records expired when `deadline < now()`.*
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

*   **Sprint 4: Dashboard & Polish.**
    *   Build the Dashboard UI to aggregate top matches and upcoming deadlines.
    *   Refine the overall UI/UX, ensuring a responsive and professional look and feel.
    *   Conduct initial user testing on the core discovery flow.

*   **Sprint 5: Real Data — Phase B1 (Federal + Structured APIs).**
    *   Run updated `schema.sql` in Supabase to apply new columns and tables.
    *   Build **Grants.gov adapter** (`server/ingest/grantsGov.js`): paginated `search2` calls, normalize to `grants`+`funders` schema, upsert via `source`+`external_id`.
    *   Build **ingestion orchestrator**: Express route `POST /api/admin/ingest/:source`, writes to `ingestion_logs`.
    *   Build basic **Admin Panel page** in app: "Run Ingestion" buttons per source, last-run status from `ingestion_logs`.
    *   Update `Search.tsx` and `Dashboard.tsx` to query `grants` table (filtered to `grant_status = 'active'`) instead of importing `mockGrants.ts`.

*   **Sprint 6: Real Data — Phase B1 continued (State + Foundation APIs).**
    *   Build **California CKAN adapter** (`server/ingest/caState.js`).
    *   Build **Ford Foundation adapter** (`server/ingest/fordFoundation.js`): paginate `/grant-api` JSON endpoint.
    *   Build **Gates Foundation CSV importer** (`server/ingest/gatesFoundation.js`): parse bulk CSV download.
    *   Add **lifecycle management**: nightly Express job to set `grant_status = 'expired'` where `deadline < now()`.
    *   Enhance Admin Panel: per-source last-run timestamps, counts, error display.

*   **Sprint 7: Real Data — Phase B2 (Master Grantmaker List + 990-PF).**
    *   Build **IRS 990-PF funder seeder**: call GivingTuesday 990 API or parse IRS XML to seed `funders` table with EIN, name, `annual_giving_usd`.
    *   Manually flag top 50 funders with `has_grant_database = true` and `grant_database_url`.
    *   Build scrapers for top structured-DB foundations (Walton, Kellogg, Packard, Carnegie, Rockefeller, Kresge) as individual adapters.
    *   Add **Supabase CLI** as dev dependency (`supabase: ^2.x`); add `npm run db:diff` script for schema drift detection.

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

### Source Adapters (Phase B1)

| Adapter | Source | Auth | Data |
|---------|--------|------|------|
| `grantsGov.js` | `api.grants.gov/v1/api/search2` | None | All active federal opportunities |
| `simplerGrantsGov.js` | `api.simpler.grants.gov` | Free API key | Richer federal data (min/max award, applicant types) |
| `caState.js` | `data.ca.gov` CKAN API | None | California state grants, daily updates |
| `fordFoundation.js` | `fordfoundation.org/grant-api` | None | ~6,159 Ford grants (paginated JSON) |
| `gatesFoundation.js` | CSV download | None | All committed Gates grants (bulk import) |

### Source Adapters (Phase B2)

| Adapter | Source | Notes |
|---------|--------|-------|
| `irs990pf.js` | GivingTuesday 990 API / IRS XML | Seeds `funders` table with ~159K grantmakers |
| `waltonFamily.js` | waltonfamilyfoundation.org | Structured grant DB, scrapeable |
| `kellogg.js` | wkkf.org/awarded-grants | Structured grant DB |
| `packard.js` | packard.org | Since 2015 |
| `carnegie.js` | carnegie.org/grants | Since 2004 |
| `rockefeller.js` | rockefellerfoundation.org | Past 5 years |

### Deduplication Strategy

Every grant record has a `source` + `external_id` pair. A **unique partial index** (`WHERE external_id IS NOT NULL`) ensures re-running an adapter never creates duplicates — it upserts instead. Manually-entered grants use `source = 'manual'` with `external_id = NULL`, which is excluded from the unique constraint.

### Lifecycle Management

A scheduled job (or manually triggered admin action) runs:
```sql
UPDATE grants SET grant_status = 'expired'
WHERE deadline < now() AND grant_status = 'active';
```
All user-facing queries filter on `grant_status = 'active'` so expired grants never appear in search or recommendations.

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

2.  **Add React Router for URL-based navigation.** Currently the app uses a `View` state variable — the URL never changes. This breaks back/forward, bookmarking, deep linking, and page refresh. Adopt `react-router-dom` with routes for each view.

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

11. **Extract `<GrantCard>` component.** The grant card UI is copy-pasted across `Dashboard.tsx`, `Search.tsx`, and `SavedGrants.tsx`. This is the highest-priority DRY violation — it will become critical to fix before Sprint 5 when all three components switch from mock data to Supabase queries.

12. **Extract `ScoreBadge` from Dashboard.** The component is defined inside the Dashboard render body and gets re-created every render. Move it out or into the `<GrantCard>` component.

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

### 🏗️ Architecture (done)
- [x] **React Context** — extracted `AppContext` (session, userProfile, navigation, sidebar) and `OrgContext` (org profile, memberships, grant actions). Dashboard: 10 props → 0. Sidebar: 9 → 2. Header: 5 → 1. Search/SavedGrants/Settings/UserProfile/AdminLayout all prop-free.
- [ ] **URL-based routing** — adopt React Router (see Phase M4 above).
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

