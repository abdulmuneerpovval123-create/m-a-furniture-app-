-- M A FURNITURE — Product Master, Variants, BOM & Stock Control (Supabase)
-- 1. Create a free project at https://supabase.com
-- 2. Open SQL Editor → New query → paste this file → Run
-- 3. Auth → Users → create staff users (email/password)
-- 4. Auth → URL Configuration → Site URL = your app URL
-- 5. Copy Project URL + anon public key into the app (Product Master → Cloud & Excel)
-- 6. Sign in in the app, then Push / Pull
--
-- If you already ran an older schema.sql, re-run this file OR run supabase/auth-rls.sql
-- to replace open anon policies with authenticated-only access.

create extension if not exists "pgcrypto";

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  sku text not null,
  name text not null,
  category text not null default 'other',
  unit text not null default 'pcs',
  unit_cost numeric not null default 0,
  width numeric,
  height numeric,
  thickness numeric,
  supplier text default '',
  notes text default '',
  qty_on_hand numeric not null default 0,
  reorder_level numeric not null default 0,
  location text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.materials add column if not exists qty_on_hand numeric not null default 0;
alter table public.materials add column if not exists reorder_level numeric not null default 0;
alter table public.materials add column if not exists location text default '';

create unique index if not exists materials_sku_unique on public.materials (lower(sku));

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null,
  name text not null,
  category text not null default 'furniture',
  description text default '',
  sell_price numeric not null default 0,
  unit text not null default 'pcs',
  status text not null default 'active',
  notes text default '',
  qty_on_hand numeric not null default 0,
  reorder_level numeric not null default 0,
  location text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products add column if not exists qty_on_hand numeric not null default 0;
alter table public.products add column if not exists reorder_level numeric not null default 0;
alter table public.products add column if not exists location text default '';

create unique index if not exists products_sku_unique on public.products (lower(sku));

create table if not exists public.variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  sku text not null,
  name text not null,
  finish text default '',
  size text default '',
  colour text default '',
  attributes text default '',
  sell_price numeric not null default 0,
  status text not null default 'active',
  notes text default '',
  qty_on_hand numeric not null default 0,
  reorder_level numeric not null default 0,
  location text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists variants_sku_unique on public.variants (lower(sku));
create index if not exists variants_product_id_idx on public.variants (product_id);

create table if not exists public.bom_lines (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  material_id uuid not null references public.materials (id) on delete restrict,
  variant_id uuid references public.variants (id) on delete cascade,
  qty numeric not null default 1,
  waste_pct numeric not null default 0,
  notes text default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.bom_lines add column if not exists variant_id uuid references public.variants (id) on delete cascade;

create index if not exists bom_lines_product_id_idx on public.bom_lines (product_id);
create index if not exists bom_lines_material_id_idx on public.bom_lines (material_id);
create index if not exists bom_lines_variant_id_idx on public.bom_lines (variant_id);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_type text not null,
  item_id uuid not null,
  item_key text not null,
  qty_change numeric not null,
  qty_after numeric not null,
  reason text not null default 'adjust',
  reference text default '',
  notes text default '',
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_item_key_idx on public.stock_movements (item_key);
create index if not exists stock_movements_created_at_idx on public.stock_movements (created_at desc);

alter table public.materials enable row level security;
alter table public.products enable row level security;
alter table public.variants enable row level security;
alter table public.bom_lines enable row level security;
alter table public.stock_movements enable row level security;

-- Auth-only access: clients must sign in (email/password). Anon key alone cannot read/write.
drop policy if exists "materials_anon_all" on public.materials;
drop policy if exists "materials_authenticated_all" on public.materials;
create policy "materials_authenticated_all" on public.materials
  for all to authenticated using (true) with check (true);

drop policy if exists "products_anon_all" on public.products;
drop policy if exists "products_authenticated_all" on public.products;
create policy "products_authenticated_all" on public.products
  for all to authenticated using (true) with check (true);

drop policy if exists "variants_anon_all" on public.variants;
drop policy if exists "variants_authenticated_all" on public.variants;
create policy "variants_authenticated_all" on public.variants
  for all to authenticated using (true) with check (true);

drop policy if exists "bom_lines_anon_all" on public.bom_lines;
drop policy if exists "bom_lines_authenticated_all" on public.bom_lines;
create policy "bom_lines_authenticated_all" on public.bom_lines
  for all to authenticated using (true) with check (true);

drop policy if exists "stock_movements_anon_all" on public.stock_movements;
drop policy if exists "stock_movements_authenticated_all" on public.stock_movements;
create policy "stock_movements_authenticated_all" on public.stock_movements
  for all to authenticated using (true) with check (true);
