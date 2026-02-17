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
  status text default 'saved' check (status in ('saved', 'in_progress', 'submitted', 'awarded', 'declined')),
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
-- 7. Indexes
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

-- Deadline filtering for lifecycle management (expiry job)
create index if not exists grants_deadline_idx on grants(deadline);

-- HNSW vector index for semantic similarity search.
-- Cosine distance works well for normalized Gemini text embeddings.
create index if not exists grants_embedding_idx on grants
  using hnsw (embedding vector_cosine_ops);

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
-- 9. RLS Policies
-- ============================================================

-- Profiles
drop policy if exists "Users can see own profile" on profiles;
create policy "Users can see own profile" on profiles for select to authenticated using (auth.uid() = id);

drop policy if exists "Users can update own profile" on profiles;
create policy "Users can update own profile" on profiles for update to authenticated using (auth.uid() = id);

-- Organizations
drop policy if exists "Users can see own org" on organizations;
create policy "Users can see own org" on organizations for select to authenticated using (
  id in (select organization_id from profiles where id = auth.uid())
  or
  id in (select organization_id from organization_members where user_id = auth.uid())
);

drop policy if exists "Users can update own org" on organizations;
create policy "Users can update own org" on organizations for update to authenticated using (
  id in (select organization_id from profiles where id = auth.uid())
  or
  id in (select organization_id from organization_members where user_id = auth.uid() and role in ('admin', 'editor'))
);

drop policy if exists "Users can insert organization" on organizations;
create policy "Users can insert organization" on organizations for insert to authenticated with check (true);

-- Organization Members
drop policy if exists "Users can view members of their orgs" on organization_members;
create policy "Users can view members of their orgs" on organization_members for select to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can insert into members" on organization_members;
create policy "Users can insert into members" on organization_members for insert to authenticated with check (
  user_id = auth.uid()
);

-- Projects
drop policy if exists "Users can view org projects" on projects;
create policy "Users can view org projects" on projects for select to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can insert org projects" on projects;
create policy "Users can insert org projects" on projects for insert to authenticated with check (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can update org projects" on projects;
create policy "Users can update org projects" on projects for update to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

-- Funders & Grants (public read to all authenticated users)
drop policy if exists "Funders are public" on funders;
create policy "Funders are public" on funders for select to authenticated using (true);

drop policy if exists "Grants are public" on grants;
create policy "Grants are public" on grants for select to authenticated using (true);

-- Pipeline Entries
drop policy if exists "Users can view own pipeline" on pipeline_entries;
create policy "Users can view own pipeline" on pipeline_entries for select to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can insert own pipeline" on pipeline_entries;
create policy "Users can insert own pipeline" on pipeline_entries for insert to authenticated with check (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can update own pipeline" on pipeline_entries;
create policy "Users can update own pipeline" on pipeline_entries for update to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can delete own pipeline" on pipeline_entries;
create policy "Users can delete own pipeline" on pipeline_entries for delete to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

-- Application Drafts
drop policy if exists "Users can view own drafts" on application_drafts;
create policy "Users can view own drafts" on application_drafts for select to authenticated using (
  pipeline_entry_id in (
    select id from pipeline_entries where organization_id in (
      select organization_id from profiles where id = auth.uid()
    )
  )
);

drop policy if exists "Users can insert own drafts" on application_drafts;
create policy "Users can insert own drafts" on application_drafts for insert to authenticated with check (
  pipeline_entry_id in (
    select id from pipeline_entries where organization_id in (
      select organization_id from profiles where id = auth.uid()
    )
  )
);

drop policy if exists "Users can update own drafts" on application_drafts;
create policy "Users can update own drafts" on application_drafts for update to authenticated using (
  pipeline_entry_id in (
    select id from pipeline_entries where organization_id in (
      select organization_id from profiles where id = auth.uid()
    )
  )
);

-- Compliance Packs & Rules (public read to all authenticated users)
drop policy if exists "Compliance packs are public" on compliance_packs;
create policy "Compliance packs are public" on compliance_packs for select to authenticated using (true);

drop policy if exists "Compliance rules are public" on compliance_rules;
create policy "Compliance rules are public" on compliance_rules for select to authenticated using (true);

-- Organization Compliance Settings
drop policy if exists "Users can view own compliance settings" on organization_compliance_settings;
create policy "Users can view own compliance settings" on organization_compliance_settings for select to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

drop policy if exists "Users can manage own compliance settings" on organization_compliance_settings;
create policy "Users can manage own compliance settings" on organization_compliance_settings for all to authenticated using (
  organization_id in (select organization_id from profiles where id = auth.uid())
);

-- Ingestion Logs: readable only by platform admins (Benvolo staff)
-- Ingest scripts bypass RLS entirely via the service role key
drop policy if exists "Admins can view ingestion logs" on ingestion_logs;
create policy "Admins can view ingestion logs" on ingestion_logs for select to authenticated using (
  exists (
    select 1 from profiles
    where id = auth.uid() and platform_role = 'platform_admin'
  )
);

-- ============================================================
-- 10. Auth Trigger — Create Profile on Signup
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
