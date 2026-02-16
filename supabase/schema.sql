-- Single Source of Truth for Benvolo Database Schema
-- Run this entire script in the Supabase SQL Editor.

-- 1. Enable pgvector extension for AI embeddings
create extension if not exists vector;

-- 2. Create Tables (Order matters for foreign keys)

-- Organizations Table
create table if not exists organizations (
  id uuid default gen_random_uuid() primary key,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  name text not null,
  mission_statement text,
  activities text,
  org_type text check (org_type in ('non-profit', 'small-business', 'research-institution', 'other')),
  annual_income numeric,
  emphasize_keywords text[],
  avoid_keywords text[],
  enable_federal_compliance boolean default false,
  embedding vector(768) -- Support for Gemini embeddings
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
-- Note: In a strict RBAC system, organization_id might move to organization_members, 
-- but we keep it here for the MVP "Primary Org" logic.
create table if not exists profiles (
  id uuid references auth.users on delete cascade primary key,
  full_name text,
  email text,
  role text default 'editor',
  organization_id uuid references organizations(id)
);

-- Organization Members (Junction Table for Future M:N)
create table if not exists organization_members (
  id uuid default gen_random_uuid() primary key,
  organization_id uuid references organizations(id) on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text check (role in ('admin', 'editor', 'viewer')) default 'editor',
  created_at timestamp with time zone default timezone('utc'::text, now()),
  unique(organization_id, user_id)
);

-- Projects Table (New Context Layer)
create table if not exists projects (
  id uuid default gen_random_uuid() primary key,
  organization_id uuid references organizations(id) on delete cascade,
  name text not null,
  description text,
  target_amount numeric,
  status text default 'active' check (status in ('active', 'archived', 'completed')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  embedding vector(768) -- Support for Project-specific AI matching
);

-- Funders Table (For future use)
create table if not exists funders (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  website text,
  contact_email text,
  funder_type text check (funder_type in ('federal', 'private_foundation', 'corporate'))
);

-- Grants Table (For future use)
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

-- Create Index for Grant Search (from Plan)
create index if not exists grants_search_vector_idx on grants using gin(search_vector);

-- Pipeline Entries (Saved Grants)
create table if not exists pipeline_entries (
  id uuid default gen_random_uuid() primary key,
  organization_id uuid references organizations(id),
  project_id uuid references projects(id), -- Link to specific project
  grant_id text not null, 
  status text default 'saved' check (status in ('saved', 'in_progress', 'submitted', 'awarded', 'declined')),
  match_score integer,
  match_reasoning text,
  user_notes text,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Safely add project_id if it doesn't exist (for migration)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'pipeline_entries' and column_name = 'project_id') then
    alter table pipeline_entries add column project_id uuid references projects(id);
  end if;
end $$;

-- Unique constraint for caching: one entry per org+grant pair
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pipeline_entries_org_grant_unique'
  ) then
    alter table pipeline_entries add constraint pipeline_entries_org_grant_unique unique (organization_id, grant_id);
  end if;
end $$;

-- Application Drafts (AI Generated Content)
create table if not exists application_drafts (
  id uuid default gen_random_uuid() primary key,
  pipeline_entry_id uuid references pipeline_entries(id) on delete cascade,
  question text,
  draft_response text,
  version integer default 1,
  created_at timestamp with time zone default timezone('utc'::text, now())
);

-- 3. Enable Row Level Security (RLS)
alter table organizations enable row level security;
alter table profiles enable row level security;
alter table organization_members enable row level security;
alter table projects enable row level security;
alter table funders enable row level security;
alter table grants enable row level security;
alter table pipeline_entries enable row level security;
alter table application_drafts enable row level security;

-- 4. Policies

-- Profiles
DROP POLICY IF EXISTS "Users can see own profile" ON profiles;
CREATE POLICY "Users can see own profile" ON profiles FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- Organizations
DROP POLICY IF EXISTS "Users can see own org" ON organizations;
CREATE POLICY "Users can see own org" ON organizations FOR SELECT TO authenticated USING (
    id in (select organization_id from profiles where id = auth.uid())
    OR
    id in (select organization_id from organization_members where user_id = auth.uid())
);

DROP POLICY IF EXISTS "Users can update own org" ON organizations;
CREATE POLICY "Users can update own org" ON organizations FOR UPDATE TO authenticated USING (
    id in (select organization_id from profiles where id = auth.uid())
    OR
    id in (select organization_id from organization_members where user_id = auth.uid() and role in ('admin', 'editor'))
);

DROP POLICY IF EXISTS "Users can insert organization" ON organizations;
CREATE POLICY "Users can insert organization" ON organizations FOR INSERT TO authenticated WITH CHECK (true);

-- Organization Members
DROP POLICY IF EXISTS "Users can view members of their orgs" ON organization_members;
CREATE POLICY "Users can view members of their orgs" ON organization_members FOR SELECT TO authenticated USING (
    organization_id in (select organization_id from profiles where id = auth.uid())
);

DROP POLICY IF EXISTS "Users can insert into members" ON organization_members;
CREATE POLICY "Users can insert into members" ON organization_members FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid() -- Allow users to add themselves to an org (e.g. invite acceptance or creation)
);

-- Projects
DROP POLICY IF EXISTS "Users can view org projects" ON projects;
CREATE POLICY "Users can view org projects" ON projects FOR SELECT TO authenticated USING (
    organization_id in (select organization_id from profiles where id = auth.uid())
);

DROP POLICY IF EXISTS "Users can insert org projects" ON projects;
CREATE POLICY "Users can insert org projects" ON projects FOR INSERT TO authenticated WITH CHECK (
    organization_id in (select organization_id from profiles where id = auth.uid())
);

DROP POLICY IF EXISTS "Users can update org projects" ON projects;
CREATE POLICY "Users can update org projects" ON projects FOR UPDATE TO authenticated USING (
    organization_id in (select organization_id from profiles where id = auth.uid())
);

-- Funders & Grants (Public to Auth)
DROP POLICY IF EXISTS "Funders are public" ON funders;
CREATE POLICY "Funders are public" ON funders FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Grants are public" ON grants;
CREATE POLICY "Grants are public" ON grants FOR SELECT TO authenticated USING (true);

-- Pipeline Entries
DROP POLICY IF EXISTS "Users can view own pipeline" ON pipeline_entries;
CREATE POLICY "Users can view own pipeline" ON pipeline_entries FOR SELECT TO authenticated USING (
  organization_id IN (SELECT organization_id FROM profiles WHERE id = auth.uid())
);

DROP POLICY IF EXISTS "Users can insert own pipeline" ON pipeline_entries;
CREATE POLICY "Users can insert own pipeline" ON pipeline_entries FOR INSERT TO authenticated WITH CHECK (
  organization_id IN (SELECT organization_id FROM profiles WHERE id = auth.uid())
);

DROP POLICY IF EXISTS "Users can update own pipeline" ON pipeline_entries;
CREATE POLICY "Users can update own pipeline" ON pipeline_entries FOR UPDATE TO authenticated USING (
  organization_id IN (SELECT organization_id FROM profiles WHERE id = auth.uid())
);

DROP POLICY IF EXISTS "Users can delete own pipeline" ON pipeline_entries;
CREATE POLICY "Users can delete own pipeline" ON pipeline_entries FOR DELETE TO authenticated USING (
  organization_id IN (SELECT organization_id FROM profiles WHERE id = auth.uid())
);

-- Application Drafts
DROP POLICY IF EXISTS "Users can view own drafts" ON application_drafts;
CREATE POLICY "Users can view own drafts" ON application_drafts FOR SELECT TO authenticated USING (
  pipeline_entry_id IN (
    SELECT id FROM pipeline_entries WHERE organization_id IN (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS "Users can insert own drafts" ON application_drafts;
CREATE POLICY "Users can insert own drafts" ON application_drafts FOR INSERT TO authenticated WITH CHECK (
  pipeline_entry_id IN (
    SELECT id FROM pipeline_entries WHERE organization_id IN (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS "Users can update own drafts" ON application_drafts;
CREATE POLICY "Users can update own drafts" ON application_drafts FOR UPDATE TO authenticated USING (
  pipeline_entry_id IN (
    SELECT id FROM pipeline_entries WHERE organization_id IN (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  )
);

-- 5. User Signup Trigger
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, new.raw_user_meta_data->>'full_name', new.email);
  return new;
end;
$$ language plpgsql security definer;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
