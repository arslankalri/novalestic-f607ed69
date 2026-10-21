create table public.products (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  category text not null default 'rings' check (category in ('rings','earrings','necklaces','bangles-bracelets')),
  price_pkr integer not null default 0,
  hallmark_badge text not null default '',
  metal text not null default '',
  available_metals text[] not null default '{}',
  carat text not null default '',
  origin text not null default '',
  cut text not null default '',
  clarity text not null default '',
  dimensions text not null default '',
  tag text not null default '',
  short_desc text not null default '',
  description text not null default '',
  image_url text not null default '',
  in_stock boolean not null default true,
  featured boolean not null default false,
  published boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant all on public.products to service_role;
alter table public.products enable row level security;
create policy "Anyone reads published products" on public.products for select to anon, authenticated using (published = true);
create policy "Admins read all products" on public.products for select to authenticated using (public.has_role(auth.uid(), 'admin'));
create policy "Admins insert products" on public.products for insert to authenticated with check (public.has_role(auth.uid(), 'admin'));
create policy "Admins update products" on public.products for update to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create policy "Admins delete products" on public.products for delete to authenticated using (public.has_role(auth.uid(), 'admin'));

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();

create table public.site_settings (
  id integer primary key default 1 check (id = 1),
  whatsapp_number text not null default '923019653550',
  whatsapp_display text not null default '0301 9653550',
  email text not null default 'novalestic1@gmail.com',
  address text not null default 'Barrier 2, Wah Cantt, Taxila, Pakistan',
  announcement text not null default 'Jewellery, considered',
  updated_at timestamptz not null default now()
);
grant select on public.site_settings to anon, authenticated;
grant update on public.site_settings to authenticated;
grant all on public.site_settings to service_role;
alter table public.site_settings enable row level security;
create policy "Anyone reads settings" on public.site_settings for select to anon, authenticated using (true);
create policy "Admins update settings" on public.site_settings for update to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
insert into public.site_settings (id) values (1) on conflict do nothing;

create policy "Public reads product images" on storage.objects for select to anon, authenticated using (bucket_id = 'product-images');
create policy "Admins upload product images" on storage.objects for insert to authenticated with check (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'));
create policy "Admins update product images" on storage.objects for update to authenticated using (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'));
create policy "Admins delete product images" on storage.objects for delete to authenticated using (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'));