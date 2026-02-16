
# Plan of Action: AI Grant Assistant Platform (Project "Benvolo")

## 1. Introduction

Thank you for providing such a comprehensive and well-researched document. The business idea is solid, addresses a significant pain point for non-profits and research-focused businesses, and has a clear value proposition.

This document outlines a phased technical plan to build a Minimum Viable Product (MVP) and then expand upon it. The goal is to deliver value to users quickly while building a scalable and robust platform. We will follow best practices for modern web development using React, TypeScript, and Tailwind CSS, with the Google Gemini API as the core intelligence engine.

---

## 2. Technology Stack

*   **Frontend:** React 18+ with TypeScript (for type safety and scalability).
*   **Styling:** Tailwind CSS (for rapid, utility-first, responsive UI development).
*   **AI Engine:** Google Gemini API (`@google/genai`) for grant matching and application drafting.
*   **Data Source (Grants):** A phased approach is critical to manage costs and validate the product.
    *   **Phase A (MVP):** We will start with a curated list of mock grants (`mockGrants.ts`). This is a $0 cost approach to build and test all core AI features and the user interface.
    *   **Phase B (Alpha/Beta):** We will use bootstrapped data from free, public sources. This includes the **Grants.gov API** for federal grants and targeted web scraping of major foundation websites. This allows us to test with real data and onboard pilot users with minimal cost.
    *   **Phase C (Scale-Up):** Once the product is validated and ready to scale, we will integrate a premium, comprehensive data source like **Candid's Grants API**. This provides the real-time, high-quality data needed for a commercial product.
*   **Backend & Database:** A full-scale application requires a backend (e.g., Node.js, Python) and a database (e.g., PostgreSQL, Firestore) to manage user accounts, profiles, and grant data. For this frontend-focused prototype, we will simulate these interactions and store user profile data in the browser's local state.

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
*   `funder_type` (ENUM: 'federal', 'private_foundation', 'corporate')

**5. `grants`**
*   `id` (UUID, PK)
*   `funder_id` (FK -> funders)
*   `title` (VARCHAR)
*   `description` (TEXT)
*   `amount_min` (NUMERIC)
*   `amount_max` (NUMERIC)
*   `deadline` (DATE)
*   `category` (VARCHAR, Indexed)
*   `source_url` (VARCHAR)
*   `embedding` (VECTOR) - *Stores the AI semantic representation of the grant. Used for "Vector Search" to find relevant grants instantly before detailed AI scoring.*
*   `search_vector` (TSVECTOR) - *For high-performance traditional keyword search.*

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

### E. Performance & Views

**Indexes for Speed:**
1.  **GIN Index on `grants.search_vector`**: Allows for lightning-fast keyword searching (e.g., "Find grants mentioning 'hydroponics'").
2.  **HNSW Index on `grants.embedding`**: Enables fast approximate nearest neighbor search for AI matching (e.g., "Find grants mathematically similar to this Mission Statement").
3.  **B-Tree Index on `grants.deadline`**: Crucial for filtering "expired" vs. "upcoming" grants.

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

*   **Post-MVP Sprints:**
    *   **Sprint 5:** Begin Phase 2 by implementing the "Draft with AI" feature.
    *   **Sprint 6:** Build out the Grant Tracking Board from Phase 3.
    *   **Future:** Begin work on the "Bootstrapped Data" strategy (Data Strategy Step 1 & 2) and eventually plan for full backend integration and user authentication.
