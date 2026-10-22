-- Store a product-specific transparent full-necklace image for live camera try-on.
alter table public.products
  add column if not exists try_on_image_url text not null default '';

comment on column public.products.try_on_image_url is
  'Optional URL for a transparent full-necklace PNG/WebP used as the live camera overlay.';
