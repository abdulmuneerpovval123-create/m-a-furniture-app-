-- Upgrade existing projects that still allow open anon access.
-- Run once in Supabase → SQL Editor after deploying the auth UI.
-- Safe to re-run.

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
