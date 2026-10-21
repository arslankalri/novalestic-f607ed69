CREATE TABLE public.guests (
  guest_id uuid PRIMARY KEY,
  display_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  cart jsonb NOT NULL DEFAULT '[]'::jsonb,
  wishlist uuid[] NOT NULL DEFAULT '{}',
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.guests TO authenticated;
GRANT ALL ON public.guests TO service_role;
ALTER TABLE public.guests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read guests" ON public.guests FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.product_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id uuid NOT NULL,
  product_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('view','wishlist','cart','whatsapp')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_events_product_idx ON public.product_events (product_id, created_at DESC);
CREATE INDEX product_events_created_idx ON public.product_events (created_at DESC);
GRANT INSERT ON public.product_events TO anon, authenticated;
GRANT SELECT ON public.product_events TO authenticated;
GRANT ALL ON public.product_events TO service_role;
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone logs product events" ON public.product_events FOR INSERT TO anon, authenticated
  WITH CHECK (event_type IN ('view','wishlist','cart','whatsapp'));
CREATE POLICY "Admins read product events" ON public.product_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Guest ID acts as a private token: only the browser holding it can load or save its data.
CREATE OR REPLACE FUNCTION public.guest_save(_guest_id uuid, _name text, _phone text, _cart jsonb, _wishlist uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.guests (guest_id, display_name, phone, cart, wishlist)
  VALUES (_guest_id, left(coalesce(_name,''),80), left(coalesce(_phone,''),30), coalesce(_cart,'[]'::jsonb), coalesce(_wishlist,'{}'))
  ON CONFLICT (guest_id) DO UPDATE SET
    display_name = EXCLUDED.display_name, phone = EXCLUDED.phone,
    cart = EXCLUDED.cart, wishlist = EXCLUDED.wishlist, last_seen = now();
END $$;

CREATE OR REPLACE FUNCTION public.guest_load(_guest_id uuid)
RETURNS TABLE (display_name text, phone text, cart jsonb, wishlist uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT display_name, phone, cart, wishlist FROM public.guests WHERE guest_id = _guest_id
$$;

GRANT EXECUTE ON FUNCTION public.guest_save(uuid, text, text, jsonb, uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_load(uuid) TO anon, authenticated;