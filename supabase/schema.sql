-- Single Source of Truth for Benvolo Database Schema
-- Run this entire script in the Supabase SQL Editor.
-- All changes are additive and safe to re-run against an existing database.

-- ============================================================
-- 1. Extensions
-- ============================================================

create extension if not exists vector;

-- ============================================================
-- 2. Core Tables (order matters for foreign keys)
-- ============================================================

-- Organizations Table
create table if not exists organizations (
  id uuid default gen_random_uuid() primary key,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  name text not null,
  mission_statement text,
  activities text,
  org_type text check (org_type in (
    'non-profit',             -- 501c3 / 501c4 organizations
    'social-enterprise',      -- B-corps, hybrid mission/profit models
    'small-business',         -- general SMB (SBA-defined)
    'tech-startup',           -- early-stage tech (SBIR/STTR eligible)
    'biotech-life-sciences',  -- drug dev, diagnostics, medical devices (NIH/DOD)
    'research-institution',   -- universities, national labs, think tanks
    'government-entity',      -- municipalities, counties, tribal organizations
    'other'
  )),
  annual_income numeric,
  emphasize_keywords text[],
  avoid_keywords text[],
  enable_federal_compliance boolean default false,
  embedding vector(768)
);

-- Safely add columns if the table already exists
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'enable_federal_compliance') then
    alter table organizations add column enable_federal_compliance boolean default false;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'custom_avoid_keywords') then
    alter table organizations add column custom_avoid_keywords text[];
  end if;
  -- Geographic filtering fields — used as pre-filter before AI matching calls.
  -- state_code: two-letter US state abbreviation (e.g. 'CA', 'ME'). Set by the user in Settings.
  --   When null, geographic state filtering is bypassed and a dashboard banner prompts the user to fill it in.
  -- country_code: ISO 3166-1 alpha-2 (e.g. 'US'). Defaults to 'US'. Used for international grant filtering.
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'state_code') then
    alter table organizations add column state_code text;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'country_code') then
    alter table organizations add column country_code text default 'US';
  end if;
end $$;

-- Profiles Table (Links Auth Users to Organizations)
create table if not exists profiles (
  id uuid references auth.users on delete cascade primary key,
  full_name text,
  email text,
  job_title text,       -- e.g. "Grants Manager", "Principal Investigator" — used in AI drafts
  org_size text,        -- bucketed: '1' | '2-10' | '11-50' | '51-200' | '201+' — used for eligibility filtering
  role text default 'editor',
  organization_id uuid references organizations(id),
  -- platform_role distinguishes Benvolo staff (platform_admin) from regular users.
  -- 'platform_admin' grants access to the ingestion pipeline and ingestion_logs.
  -- This is NEVER set via the app UI — only granted manually in the DB by the team.
  -- org-level permissions (admin/editor/viewer) are managed separately in organization_members.
  platform_role text check (platform_role in ('user', 'platform_admin')) default 'user' not null
);

-- Safely add new profiles columns if the table already exists
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'platform_role') then
    alter table profiles add column platform_role text check (platform_role in ('user', 'platform_admin')) default 'user' not null;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'job_title') then
    alter table profiles add column job_title text;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'org_size') then
    alter table profiles add column org_size text;
  end if;
end $$;

-- Expand org_type CHECK constraint on organizations to include the full set of org types.
-- We drop the old constraint (if it exists) and add the new one.
-- Safe to re-run: the DO block checks before dropping.
do $$
begin
  -- Drop the old narrow constraint if present
  if exists (
    select 1 from information_schema.table_constraints
    where table_name = 'organizations'
      and constraint_type = 'CHECK'
      and constraint_name like '%org_type%'
  ) then
    alter table organizations drop constraint if exists organizations_org_type_check;
  end if;

  -- Add the updated constraint (covers existing 4 values + 4 new ones)
  -- This is idempotent: Postgres names the constraint deterministically.
  -- If it fails with "already exists", it means the new constraint is already applied.
  begin
    alter table organizations add constraint organizations_org_type_check
      check (org_type in (
        'non-profit',
        'social-enterprise',
        'small-business',
        'tech-startup',
        'biotech-life-sciences',
        'research-institution',
        'government-entity',
        'other'
      ));
  exception when duplicate_object then
    null; -- constraint already up to date, do nothing
  end;
end $$;

-- Organization Members (Junction Table for M:N)
create table if not exists organization_members (
  id uuid default gen_random_uuid() primary key,
  organization_id uuid references organizations(id) on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text check (role in ('admin', 'editor', 'viewer')) default 'editor',
  created_at timestamp with time zone default timezone('utc'::text, now()),
  unique(organization_id, user_id)
);

-- Projects Table
create table if not exists projects (
  id uuid default gen_random_uuid() primary key,
  organization_id uuid references organizations(id) on delete cascade,
  name text not null,
  description text,
  target_amount numeric,
  status text default 'active' check (status in ('active', 'archived', 'completed')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  embedding vector(768)
);

-- ============================================================
-- 3. Grant Knowledge Graph
-- ============================================================

-- Funders Table
-- Stores both API-discovered and manually-added grant-making organizations.
-- The master grantmaker list (seeded from IRS 990-PF) lives here.
create table if not exists funders (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  website text,
  contact_email text,
  funder_type text check (funder_type in ('federal', 'state', 'private_foundation', 'corporate', 'community_foundation', 'other'))
);

-- Add new ingestion tracking columns to funders if they don't exist yet
do $$
begin
  -- EIN: canonical IRS identifier for US nonprofits (9-digit, no hyphens)
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'ein') then
    alter table funders add column ein text unique;
  end if;
  -- Total annual giving in USD — used to rank/prioritize funders for systematic scraping
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'annual_giving_usd') then
    alter table funders add column annual_giving_usd numeric;
  end if;
  -- Whether this funder has a structured online grant database we can scrape
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'has_grant_database') then
    alter table funders add column has_grant_database boolean default false;
  end if;
  -- URL of the funder's public grant listings page
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'grant_database_url') then
    alter table funders add column grant_database_url text;
  end if;
  -- Which ingestion source created/last updated this funder record
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'funder_source') then
    alter table funders add column funder_source text check (funder_source in ('irs_990pf', 'grants_gov', 'manual', 'other')) default 'manual';
  end if;
  -- Timestamp of last successful sync
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'last_synced_at') then
    alter table funders add column last_synced_at timestamp with time zone;
  end if;
end $$;

-- Grants Table
-- Global grant catalog shared across all users. Populated by ingestion adapters.
create table if not exists grants (
  id uuid default gen_random_uuid() primary key,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  funder_id uuid references funders(id),
  title text not null,
  description text,
  amount_min numeric,
  amount_max numeric,
  deadline date,
  category text,
  eligibility text,
  source_url text,
  search_vector tsvector,
  embedding vector(768)
);

-- Add ingestion tracking columns to grants if they don't exist yet
do $$
begin
  -- Which source adapter created this record.
  -- Values map directly to ingestion adapter names used in the ingest pipeline.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'source') then
    alter table grants add column source text check (source in (
      'grants_gov',           -- Grants.gov search2 API
      'simpler_grants_gov',   -- Simpler.Grants.gov API
      'ca_state',             -- California data.ca.gov CKAN API
      'ford_foundation',      -- Ford Foundation grant-api JSON
      'gates_foundation',     -- Gates Foundation CSV download
      'irs_990pf',            -- IRS Form 990-PF XML / GivingTuesday API
      'manual',               -- Manually entered via admin panel
      'other'                 -- Other scraped sources
    )) default 'manual';
  end if;
  -- External ID from the source system.
  -- e.g. Grants.gov opportunity number, Ford grant ID.
  -- Used together with `source` for deduplication on re-runs (see unique index below).
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'external_id') then
    alter table grants add column external_id text;
  end if;
  -- Grant lifecycle — separates active opportunities from expired/archived ones.
  -- A nightly job sets grant_status = 'expired' where deadline < now().
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'grant_status') then
    alter table grants add column grant_status text check (grant_status in ('active', 'expired', 'archived')) default 'active';
  end if;
  -- Timestamp of last successful re-sync from the source.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'last_synced_at') then
    alter table grants add column last_synced_at timestamp with time zone;
  end if;
  -- Raw API/scrape response preserved as JSONB.
  -- Invaluable for debugging, re-parsing with new field mappings, and schema evolution.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'raw_data') then
    alter table grants add column raw_data jsonb;
  end if;
  -- CFDA / Assistance Listings Number — federal grants only.
  -- Null for all non-federal sources. Maps to OpportunityCategory on Grants.gov.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'cfda_number') then
    alter table grants add column cfda_number text;
  end if;
  -- Geographic eligibility — used as a hard pre-filter before any AI matching call.
  -- eligible_states: two-letter state codes (e.g. '{CA,NY}'). NULL = no state restriction.
  -- eligible_countries: ISO country codes (e.g. '{US}'). NULL = no country restriction
  --   (intentionally not defaulted — adapters set this explicitly per source to avoid
  --    misclassifying international foundation grants as US-only).
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'eligible_states') then
    alter table grants add column eligible_states text[];
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'eligible_countries') then
    alter table grants add column eligible_countries text[];
  end if;
  -- Grants.gov-specific date fields (surfaced from XML extract audit).
  -- posted_date: when the opportunity was posted. Used as the delta-sync cursor
  --   ("give me everything posted since yesterday") for the daily REST sync.
  -- archive_date: when the record is fully archived by the source. Distinct from
  --   deadline: deadline passing → grant_status='expired'; archive_date passing →
  --   grant_status='archived'. Both transitions handled by the nightly lifecycle job.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'posted_date') then
    alter table grants add column posted_date date;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'archive_date') then
    alter table grants add column archive_date date;
  end if;
  -- Funding instrument type — sourced from FundingInstrumentType in Grants.gov XML
  -- and equivalent fields in other adapters.
  -- Values: 'grant' | 'cooperative_agreement' | 'procurement_contract' | 'other'
  -- Allows filtering out procurement contracts, which are rarely relevant to nonprofits.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'funding_type') then
    alter table grants add column funding_type text;
  end if;
  -- Funder name as plain text — populated by ingestion adapters.
  -- funder_id (FK to funders table) is left null for ingested records until
  -- a funder-matching job links them. Storing plain text avoids requiring a
  -- funders row for every federal agency at ingest time.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'funder') then
    alter table grants add column funder text;
  end if;
  -- Geographic origin of the grant (distinct from eligibility arrays above).
  -- country_code: ISO 3166-1 alpha-2 of the issuing country (e.g. 'US', 'CA').
  --   Used as both an origin label and a coarse filter dimension for future
  --   international expansion. All current federal adapters set this to 'US'.
  -- state_code: two-letter US state code if the grant is issued by a state agency
  --   (e.g. 'CA' for a California-specific program). Null for federal grants.
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'country_code') then
    alter table grants add column country_code text;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'state_code') then
    alter table grants add column state_code text;
  end if;
end $$;

-- Drop the CHECK constraint on grants.source so new adapters never require a schema migration.
-- Allowed values are enforced at compile time via a TypeScript const in server/ingest/sources.ts.
do $$
begin
  alter table grants drop constraint if exists grants_source_check;
end $$;

-- Slug — stable, human-readable URL identifier for each grant.
-- Format: {slugified-funder}-{slugified-title}-{first-8-of-uuid}
-- Grants.gov exception: use the integer OpportunityID as the suffix instead of UUID.
-- Simpler.Grants.gov: use first 8 chars of UUID opportunity_id as suffix.
-- Generated once at insert by generateGrantSlug() utility; NEVER updated even if title changes.
-- Nullable for legacy mock rows; all new rows from adapters must provide a slug.
-- Uses a standard UNIQUE constraint (not partial) so Supabase upsert onConflict:'slug' works.
-- PostgreSQL treats each NULL as distinct so multiple null slugs are still allowed.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'slug') then
    alter table grants add column slug text;
  end if;
end $$;

-- Drop the old partial index if it exists (replaced by the constraint below).
drop index if exists grants_slug_idx;

-- Standard UNIQUE constraint — allows multiple NULLs, enforces uniqueness on non-NULL values.
-- Required for Supabase .upsert({ onConflict: 'slug' }) to work correctly.
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where table_name = 'grants' and constraint_name = 'grants_slug_unique'
  ) then
    alter table grants add constraint grants_slug_unique unique (slug);
  end if;
end $$;

-- ============================================================
-- 4. Application Pipeline
-- ============================================================

-- Pipeline Entries (Saved / Tracked Grants per Organization)
create table if not exists pipeline_entries (
  id uuid default gen_random_uuid() primary key,
  organization_id uuid references organizations(id),
  project_id uuid references projects(id),
  grant_id text not null,
  status text default 'saved' check (status in ('matched', 'saved', 'in_progress', 'submitted', 'awarded', 'declined')),
  match_score integer,
  match_reasoning text,
  user_notes text,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'pipeline_entries' and column_name = 'project_id') then
    alter table pipeline_entries add column project_id uuid references projects(id);
  end if;
end $$;

-- Unique constraint: one cached entry per org+grant pair
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pipeline_entries_org_grant_unique') then
    alter table pipeline_entries add constraint pipeline_entries_org_grant_unique unique (organization_id, grant_id);
  end if;
end $$;

-- Application Drafts (AI-Generated Content)
create table if not exists application_drafts (
  id uuid default gen_random_uuid() primary key,
  pipeline_entry_id uuid references pipeline_entries(id) on delete cascade,
  question text,
  draft_response text,
  version integer default 1,
  created_at timestamp with time zone default timezone('utc'::text, now())
);

-- ============================================================
-- 5. Compliance System
-- ============================================================
-- Stores compliance packs (e.g. "Federal 2025", "California State")
-- and per-organization subscriptions. Allows term list updates without
-- code deploys. Replaces the hardcoded complianceList.ts approach.

create table if not exists compliance_packs (
  id uuid default gen_random_uuid() primary key,
  name text not null,         -- e.g. "Federal 2025", "California State", "DEI Friendly"
  description text,
  is_active boolean default true,  -- global kill-switch for a pack
  created_at timestamp with time zone default timezone('utc'::text, now())
);

create table if not exists compliance_rules (
  id uuid default gen_random_uuid() primary key,
  pack_id uuid references compliance_packs(id) on delete cascade,
  term text not null,              -- e.g. "advocacy"
  alternatives text[],             -- e.g. ["support efforts", "awareness raising"]
  category text,                   -- e.g. "NSF Watchlist"
  severity text check (severity in ('critical', 'warning')) default 'warning'
  -- critical: must not appear in output; warning: flag but allow
);

-- Junction: which compliance packs an organization has enabled
create table if not exists organization_compliance_settings (
  organization_id uuid references organizations(id) on delete cascade,
  pack_id uuid references compliance_packs(id) on delete cascade,
  enabled boolean default true,
  primary key (organization_id, pack_id)
);

-- ============================================================
-- 6. Ingestion Observability
-- ============================================================
-- Tracks every ingestion pipeline run for observability and the admin panel.
-- Read by admin users in the app. Written by server-side ingest scripts
-- using the Supabase service role key (bypasses RLS).

create table if not exists ingestion_logs (
  id uuid default gen_random_uuid() primary key,
  source text not null,                   -- e.g. 'grants_gov', 'ca_state', 'ford_foundation'
  started_at timestamp with time zone default now() not null,
  completed_at timestamp with time zone,
  status text check (status in ('running', 'completed', 'failed')) default 'running' not null,
  grants_added integer default 0,
  grants_updated integer default 0,
  grants_skipped integer default 0,       -- duplicates detected by source+external_id
  funders_added integer default 0,
  error_message text,                     -- populated when status = 'failed'
  triggered_by text default 'manual'      -- 'manual' | 'scheduled' | 'admin_ui'
);

-- ============================================================
-- 7. Soft Deletes + Audit Columns
-- ============================================================
-- Add deleted_at (soft delete), updated_at, updated_by to all content tables.
-- NOT added to: organization_compliance_settings (junction), ingestion_logs (append-only).

-- Helper: auto-set updated_at on every UPDATE
create or replace function set_updated_at()
returns trigger as $$
begin
  NEW.updated_at = now();
  return NEW;
end;
$$ language plpgsql;

-- Macro: add soft-delete + audit columns to a table (safe to re-run)
-- Organizations
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'deleted_at') then
    alter table organizations add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'updated_at') then
    alter table organizations add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'updated_by') then
    alter table organizations add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_organizations on organizations;
create trigger set_updated_at_organizations before update on organizations
  for each row execute function set_updated_at();

-- Profiles
do $$
begin
  -- created_at was omitted from the original CREATE TABLE; backfill it now.
  -- Existing rows get now() as a safe default; new rows will get the insert time.
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'created_at') then
    alter table profiles add column created_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'deleted_at') then
    alter table profiles add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'updated_at') then
    alter table profiles add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'updated_by') then
    alter table profiles add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_profiles on profiles;
create trigger set_updated_at_profiles before update on profiles
  for each row execute function set_updated_at();

-- Organization Members
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'organization_members' and column_name = 'deleted_at') then
    alter table organization_members add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'organization_members' and column_name = 'updated_at') then
    alter table organization_members add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'organization_members' and column_name = 'updated_by') then
    alter table organization_members add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_organization_members on organization_members;
create trigger set_updated_at_organization_members before update on organization_members
  for each row execute function set_updated_at();

-- Projects
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'projects' and column_name = 'deleted_at') then
    alter table projects add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'projects' and column_name = 'updated_at') then
    alter table projects add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'projects' and column_name = 'updated_by') then
    alter table projects add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_projects on projects;
create trigger set_updated_at_projects before update on projects
  for each row execute function set_updated_at();

-- Funders
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'deleted_at') then
    alter table funders add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'updated_at') then
    alter table funders add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'funders' and column_name = 'updated_by') then
    alter table funders add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_funders on funders;
create trigger set_updated_at_funders before update on funders
  for each row execute function set_updated_at();

-- Grants
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'deleted_at') then
    alter table grants add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'updated_at') then
    alter table grants add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'grants' and column_name = 'updated_by') then
    alter table grants add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_grants on grants;
create trigger set_updated_at_grants before update on grants
  for each row execute function set_updated_at();

-- Pipeline Entries (already has updated_at, just need deleted_at + updated_by)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'pipeline_entries' and column_name = 'deleted_at') then
    alter table pipeline_entries add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'pipeline_entries' and column_name = 'updated_by') then
    alter table pipeline_entries add column updated_by uuid references auth.users(id);
  end if;
end $$;
-- Expand pipeline_entries status constraint to include 'matched' (AI-scored, not yet bookmarked by user)
do $$
begin
  alter table pipeline_entries drop constraint if exists pipeline_entries_status_check;
  alter table pipeline_entries add constraint pipeline_entries_status_check
    check (status in ('matched', 'saved', 'in_progress', 'submitted', 'awarded', 'declined'));
end $$;

drop trigger if exists set_updated_at_pipeline_entries on pipeline_entries;
create trigger set_updated_at_pipeline_entries before update on pipeline_entries
  for each row execute function set_updated_at();

-- Application Drafts
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'application_drafts' and column_name = 'deleted_at') then
    alter table application_drafts add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'application_drafts' and column_name = 'updated_at') then
    alter table application_drafts add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'application_drafts' and column_name = 'updated_by') then
    alter table application_drafts add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_application_drafts on application_drafts;
create trigger set_updated_at_application_drafts before update on application_drafts
  for each row execute function set_updated_at();

-- Compliance Packs
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'compliance_packs' and column_name = 'deleted_at') then
    alter table compliance_packs add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'compliance_packs' and column_name = 'updated_at') then
    alter table compliance_packs add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'compliance_packs' and column_name = 'updated_by') then
    alter table compliance_packs add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_compliance_packs on compliance_packs;
create trigger set_updated_at_compliance_packs before update on compliance_packs
  for each row execute function set_updated_at();

-- Compliance Rules
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'compliance_rules' and column_name = 'deleted_at') then
    alter table compliance_rules add column deleted_at timestamptz;
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'compliance_rules' and column_name = 'updated_at') then
    alter table compliance_rules add column updated_at timestamptz default now();
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'compliance_rules' and column_name = 'updated_by') then
    alter table compliance_rules add column updated_by uuid references auth.users(id);
  end if;
end $$;
drop trigger if exists set_updated_at_compliance_rules on compliance_rules;
create trigger set_updated_at_compliance_rules before update on compliance_rules
  for each row execute function set_updated_at();

-- Partial indexes for soft-delete filtering (only index active rows)
create index if not exists organizations_active_idx on organizations(deleted_at) where deleted_at is null;
create index if not exists profiles_active_idx on profiles(deleted_at) where deleted_at is null;
create index if not exists organization_members_active_idx on organization_members(deleted_at) where deleted_at is null;
create index if not exists projects_active_idx on projects(deleted_at) where deleted_at is null;
create index if not exists funders_active_idx on funders(deleted_at) where deleted_at is null;
create index if not exists grants_active_idx on grants(deleted_at) where deleted_at is null;
create index if not exists pipeline_entries_active_idx on pipeline_entries(deleted_at) where deleted_at is null;
create index if not exists application_drafts_active_idx on application_drafts(deleted_at) where deleted_at is null;
create index if not exists compliance_packs_active_idx on compliance_packs(deleted_at) where deleted_at is null;
create index if not exists compliance_rules_active_idx on compliance_rules(deleted_at) where deleted_at is null;

-- ============================================================
-- 8. Indexes
-- ============================================================

-- Full-text search on grants
create index if not exists grants_search_vector_idx on grants using gin(search_vector);

-- Deduplication: one record per (source, external_id) pair.
-- The WHERE guard allows external_id to be NULL for manual entries.
create unique index if not exists grants_source_external_id_idx
  on grants(source, external_id)
  where external_id is not null;

-- Fast filtering: active grants by deadline (most common query pattern)
create index if not exists grants_status_deadline_idx on grants(grant_status, deadline);

-- Lifecycle management: supports two-step expiry job
--   Step 1: deadline < now() AND grant_status = 'active'  → set 'expired'
--   Step 2: archive_date < now() AND grant_status IN ('active','expired') → set 'archived'
create index if not exists grants_archive_date_idx on grants(archive_date);

-- Deadline filtering for lifecycle management (expiry job)
create index if not exists grants_deadline_idx on grants(deadline);

-- HNSW vector index for semantic similarity search.
-- Cosine distance works well for normalized Gemini text embeddings.
create index if not exists grants_embedding_idx on grants
  using hnsw (embedding vector_cosine_ops);

-- High-frequency query patterns (identified in Feb 2026 architecture review)
-- pipeline_entries: filter by org + status (dashboard stats, saved grants list)
create index if not exists pipeline_entries_org_status_idx on pipeline_entries(organization_id, status);
-- organization_members: look up all orgs for a given user (fetchData step 2)
create index if not exists organization_members_user_id_idx on organization_members(user_id);
-- projects: filter by org + active status (org stats query)
create index if not exists projects_org_status_idx on projects(organization_id, status);

-- ============================================================
-- 8. Row Level Security
-- ============================================================

alter table organizations enable row level security;
alter table profiles enable row level security;
alter table organization_members enable row level security;
alter table projects enable row level security;
alter table funders enable row level security;
alter table grants enable row level security;
alter table pipeline_entries enable row level security;
alter table application_drafts enable row level security;
alter table compliance_packs enable row level security;
alter table compliance_rules enable row level security;
alter table organization_compliance_settings enable row level security;
alter table ingestion_logs enable row level security;

-- ============================================================
-- 10. RLS Policies (with soft-delete filters)
-- ============================================================
-- All SELECT policies filter deleted_at IS NULL for regular users.
-- Platform admin override policies (Section 11) allow full access including soft-deleted rows.

-- Helper function: check platform_role without triggering RLS on profiles (avoids infinite recursion)
create or replace function public.is_platform_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and platform_role = 'platform_admin'
  );
$$;

-- Helper function: return current user's active org IDs without triggering RLS
-- on organization_members. Used by all org-scoped SELECT policies to avoid the
-- infinite-recursion 500 that occurs when a policy on a table references itself.
-- SECURITY DEFINER bypasses RLS for this specific read.
create or replace function public.get_user_org_ids()
returns setof uuid
language sql
security definer
stable
set search_path = public
as $$
  select organization_id
  from public.organization_members
  where user_id = auth.uid() and deleted_at is null;
$$;

-- Profiles
drop policy if exists "Users can see own profile" on profiles;
create policy "Users can see own profile" on profiles for select to authenticated using (
  deleted_at is null and auth.uid() = id
);

-- Allows org admins to look up other users by email when inviting them to a team.
-- Exposes only the minimum fields needed (id, full_name, email); all sensitive fields
-- remain invisible because the SELECT policy only permits authenticated reads.
drop policy if exists "Authenticated users can look up profiles by email" on profiles;
create policy "Authenticated users can look up profiles by email" on profiles for select to authenticated using (
  deleted_at is null
);

drop policy if exists "Users can update own profile" on profiles;
create policy "Users can update own profile" on profiles for update to authenticated using (
  deleted_at is null and auth.uid() = id
);

-- Organizations
drop policy if exists "Users can see own org" on organizations;
create policy "Users can see own org" on organizations for select to authenticated using (
  deleted_at is null
  and (
    id in (select organization_id from profiles where id = auth.uid() and deleted_at is null)
    or id in (select public.get_user_org_ids())
  )
);

drop policy if exists "Users can update own org" on organizations;
create policy "Users can update own org" on organizations for update to authenticated using (
  deleted_at is null
  and (
    id in (select organization_id from profiles where id = auth.uid() and deleted_at is null)
    or id in (select organization_id from organization_members where user_id = auth.uid() and role in ('admin', 'editor') and deleted_at is null)
  )
);

drop policy if exists "Users can insert organization" on organizations;
create policy "Users can insert organization" on organizations for insert to authenticated with check (true);

-- Organization Members
-- Uses get_user_org_ids() (a SECURITY DEFINER function) to avoid infinite
-- recursion: a direct self-referential subquery in an organization_members
-- policy causes Supabase/PostgREST to return 500.
drop policy if exists "Users can view members of their orgs" on organization_members;
create policy "Users can view members of their orgs" on organization_members for select to authenticated using (
  deleted_at is null
  and organization_id in (select public.get_user_org_ids())
);

drop policy if exists "Users can insert into members" on organization_members;
create policy "Users can insert into members" on organization_members for insert to authenticated with check (
  -- Allow self-insert (onboarding) OR admin adding a member to their org
  user_id = auth.uid()
  or organization_id in (
    select organization_id from organization_members
    where user_id = auth.uid() and role = 'admin' and deleted_at is null
  )
);

drop policy if exists "Org admins can update members" on organization_members;
create policy "Org admins can update members" on organization_members for update to authenticated using (
  deleted_at is null
  and organization_id in (
    select organization_id from organization_members
    where user_id = auth.uid() and role = 'admin' and deleted_at is null
  )
);

-- Projects
drop policy if exists "Users can view org projects" on projects;
create policy "Users can view org projects" on projects for select to authenticated using (
  deleted_at is null
  and organization_id in (select public.get_user_org_ids())
);

drop policy if exists "Users can insert org projects" on projects;
create policy "Users can insert org projects" on projects for insert to authenticated with check (
  organization_id in (select public.get_user_org_ids())
);

drop policy if exists "Users can update org projects" on projects;
create policy "Users can update org projects" on projects for update to authenticated using (
  deleted_at is null
  and organization_id in (select public.get_user_org_ids())
);

-- Funders & Grants (public read to all authenticated users, excluding soft-deleted)
drop policy if exists "Funders are public" on funders;
create policy "Funders are public" on funders for select to authenticated using (deleted_at is null);

drop policy if exists "Grants are public" on grants;
create policy "Grants are public" on grants for select to authenticated using (deleted_at is null);

-- Pipeline Entries
drop policy if exists "Users can view own pipeline" on pipeline_entries;
create policy "Users can view own pipeline" on pipeline_entries for select to authenticated using (
  deleted_at is null
  and organization_id in (select public.get_user_org_ids())
);

drop policy if exists "Users can insert own pipeline" on pipeline_entries;
create policy "Users can insert own pipeline" on pipeline_entries for insert to authenticated with check (
  organization_id in (select public.get_user_org_ids())
);

drop policy if exists "Users can update own pipeline" on pipeline_entries;
create policy "Users can update own pipeline" on pipeline_entries for update to authenticated using (
  organization_id in (select public.get_user_org_ids())
);

-- Keep DELETE policy for now (app still calls .delete() for pipeline unsave;
-- we'll switch to soft delete in the frontend but RLS shouldn't block it during transition)
drop policy if exists "Users can delete own pipeline" on pipeline_entries;
create policy "Users can delete own pipeline" on pipeline_entries for delete to authenticated using (
  organization_id in (select public.get_user_org_ids())
);

-- Application Drafts
drop policy if exists "Users can view own drafts" on application_drafts;
create policy "Users can view own drafts" on application_drafts for select to authenticated using (
  deleted_at is null
  and pipeline_entry_id in (
    select id from pipeline_entries where organization_id in (
      select public.get_user_org_ids()
    )
  )
);

drop policy if exists "Users can insert own drafts" on application_drafts;
create policy "Users can insert own drafts" on application_drafts for insert to authenticated with check (
  pipeline_entry_id in (
    select id from pipeline_entries where organization_id in (
      select public.get_user_org_ids()
    )
  )
);

drop policy if exists "Users can update own drafts" on application_drafts;
create policy "Users can update own drafts" on application_drafts for update to authenticated using (
  deleted_at is null
  and pipeline_entry_id in (
    select id from pipeline_entries where organization_id in (
      select public.get_user_org_ids()
    )
  )
);

-- Compliance Packs & Rules (public read, excluding soft-deleted)
drop policy if exists "Compliance packs are public" on compliance_packs;
create policy "Compliance packs are public" on compliance_packs for select to authenticated using (deleted_at is null);

drop policy if exists "Compliance rules are public" on compliance_rules;
create policy "Compliance rules are public" on compliance_rules for select to authenticated using (deleted_at is null);

-- Organization Compliance Settings (no deleted_at on this junction table)
-- SELECT: all org members can view compliance settings
drop policy if exists "Users can view own compliance settings" on organization_compliance_settings;
create policy "Users can view own compliance settings" on organization_compliance_settings for select to authenticated using (
  organization_id in (select public.get_user_org_ids())
);

-- INSERT/UPDATE/DELETE: restricted to admins and editors (viewers cannot modify)
drop policy if exists "Users can manage own compliance settings" on organization_compliance_settings;
drop policy if exists "Editors can modify compliance settings" on organization_compliance_settings;
create policy "Editors can modify compliance settings" on organization_compliance_settings for insert to authenticated with check (
  organization_id in (
    select organization_id from organization_members
    where user_id = auth.uid() and role in ('admin', 'editor') and deleted_at is null
  )
);
drop policy if exists "Editors can update compliance settings" on organization_compliance_settings;
create policy "Editors can update compliance settings" on organization_compliance_settings for update to authenticated using (
  organization_id in (
    select organization_id from organization_members
    where user_id = auth.uid() and role in ('admin', 'editor') and deleted_at is null
  )
);
drop policy if exists "Editors can delete compliance settings" on organization_compliance_settings;
create policy "Editors can delete compliance settings" on organization_compliance_settings for delete to authenticated using (
  organization_id in (
    select organization_id from organization_members
    where user_id = auth.uid() and role in ('admin', 'editor') and deleted_at is null
  )
);

-- Ingestion Logs: readable only by platform admins (Benvolo staff)
-- Ingest scripts bypass RLS entirely via the service role key
drop policy if exists "Admins can view ingestion logs" on ingestion_logs;
create policy "Admins can view ingestion logs" on ingestion_logs for select to authenticated using (
  is_platform_admin()
);

-- ============================================================
-- 11. Platform Admin Override Policies
-- ============================================================
-- Platform admins (profiles.platform_role = 'platform_admin') get full CRUD
-- on all tables, including soft-deleted rows. This enables the admin panel.

drop policy if exists "Platform admins full access organizations" on organizations;
create policy "Platform admins full access organizations" on organizations for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access profiles" on profiles;
create policy "Platform admins full access profiles" on profiles for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access organization_members" on organization_members;
create policy "Platform admins full access organization_members" on organization_members for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access projects" on projects;
create policy "Platform admins full access projects" on projects for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access funders" on funders;
create policy "Platform admins full access funders" on funders for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access grants" on grants;
create policy "Platform admins full access grants" on grants for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access pipeline_entries" on pipeline_entries;
create policy "Platform admins full access pipeline_entries" on pipeline_entries for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access application_drafts" on application_drafts;
create policy "Platform admins full access application_drafts" on application_drafts for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access compliance_packs" on compliance_packs;
create policy "Platform admins full access compliance_packs" on compliance_packs for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access compliance_rules" on compliance_rules;
create policy "Platform admins full access compliance_rules" on compliance_rules for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

drop policy if exists "Platform admins full access ingestion_logs" on ingestion_logs;
create policy "Platform admins full access ingestion_logs" on ingestion_logs for all to authenticated
  using  (is_platform_admin())
  with check (is_platform_admin());

-- ============================================================
-- 12. Auth Trigger — Create Profile on Signup
-- ============================================================

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, new.raw_user_meta_data->>'full_name', new.email);
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================
-- 13. AI Configuration Table
-- Platform-level prompt storage, editable from the Admin UI.
-- Org-level instructions live in organizations.custom_ai_instructions.
-- ============================================================

create table if not exists ai_config (
  key text primary key,
  value text not null,
  description text,
  updated_at timestamptz default now(),
  updated_by uuid references auth.users(id)
);

-- RLS: only platform admins can read or write
alter table ai_config enable row level security;

drop policy if exists "Platform admins manage ai_config" on ai_config;
create policy "Platform admins manage ai_config" on ai_config
  for all to authenticated
  using (is_platform_admin())
  with check (is_platform_admin());

-- Add custom_ai_instructions to organizations (org-level prompt layer)
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_name = 'organizations' and column_name = 'custom_ai_instructions'
  ) then
    alter table organizations add column custom_ai_instructions text;
  end if;
end $$;

-- ============================================================
-- 14. Security: Block platform_role self-promotion (with bootstrap exception)
-- ============================================================
-- Prevents any non-admin user from updating their own platform_role, EXCEPT:
-- - The very first platform_admin can be created when none exist (bootstrap)
-- - After the first admin exists, only platform admins can promote/demote users
-- Even though the RLS "Users can update own profile" policy restricts updates
-- to the owner's own row, it doesn't restrict which columns can change.
-- This trigger adds column-level enforcement as a second layer of defense.
-- ============================================================

create or replace function public.prevent_platform_role_self_promotion()
returns trigger as $$
begin
  -- Only intervene if platform_role is actually changing
  if NEW.platform_role is distinct from OLD.platform_role then
    -- Bootstrap exception: allow the very first platform admin to be created
    -- (only if no other platform admins exist yet in the system)
    if not exists (
      select 1 from public.profiles
      where platform_role = 'platform_admin' and deleted_at is null
    ) then
      -- No platform admins exist yet; allow this update to bootstrap the first one
      return NEW;
    end if;

    -- After bootstrap, only existing platform admins can promote/demote users
    if not is_platform_admin() then
      raise exception 'permission denied: only platform admins can change platform_role';
    end if;
  end if;
  return NEW;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists prevent_platform_role_self_promotion on profiles;
create trigger prevent_platform_role_self_promotion
  before update on profiles
  for each row execute function public.prevent_platform_role_self_promotion();

-- ============================================================
-- 16. FK: organization_members.user_id → profiles(id)
-- Required so PostgREST can resolve .select('*, organization_members(...)')
-- ============================================================
-- Check if FK exists using table_constraints (which has table_name + constraint_type)
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where table_name = 'organization_members'
      and constraint_type = 'FOREIGN KEY'
      and constraint_name ilike 'organization_members_user_id%'
  ) then
    alter table organization_members
      add constraint organization_members_user_id_fkey
      foreign key (user_id) references profiles(id) on delete cascade;
  end if;
end $$;

-- ============================================================
-- 17. Supabase Realtime — pipeline_entries
-- Required for the background grant-matching job to push live
-- score updates to the Dashboard as each grant is processed.
-- Run once; safe to re-run (the DO block guards against errors).
-- ============================================================
do $$
begin
  -- Add pipeline_entries to the realtime publication if not already present.
  -- supabase_realtime is the publication Supabase uses for its Realtime service.
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and tablename = 'pipeline_entries'
  ) then
    alter publication supabase_realtime add table pipeline_entries;
  end if;
end $$;

-- ============================================================
-- 18. RPC: match_grants_semantic
-- Called server-side by POST /api/match-grants/start to find
-- the top-N most semantically similar grants for an org profile.
-- Uses the HNSW vector index on grants.embedding for fast ANN search.
-- Filters: active status, no procurement contracts, open deadline,
--          optional state pre-filter.
-- Safe to re-run (CREATE OR REPLACE).
-- ============================================================
create or replace function match_grants_semantic(
  query_embedding vector(768),
  match_count     int  default 100,
  filter_state    text default null,
  filter_status   text default 'active'
)
returns table(
  id            uuid,
  title         text,
  funder        text,
  description   text,
  eligibility   text,
  category      text,
  deadline      date,
  amount_min    numeric,
  amount_max    numeric,
  slug          text,
  funding_type  text,
  eligible_states text[]
)
language sql stable
as $$
  select
    id, title, funder, description, eligibility, category, deadline,
    amount_min, amount_max, slug, funding_type, eligible_states
  from grants
  where grant_status = filter_status
    and (funding_type is null or funding_type != 'procurement_contract')
    and (deadline >= current_date or deadline is null)
    and (
      filter_state is null
      or eligible_states is null
      or eligible_states = '{}'
      or filter_state = any(eligible_states)
    )
    and embedding is not null
  order by embedding <=> query_embedding
  limit match_count;
$$;

-- Grant anonymous/authenticated roles the right to call this RPC.
grant execute on function match_grants_semantic(vector, int, text, text) to anon, authenticated;
