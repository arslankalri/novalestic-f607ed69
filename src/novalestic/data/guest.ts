import { supabase } from "@/integrations/supabase/client";
import type { CartItem } from "../types";

export type ProductEventType = "view" | "wishlist" | "cart" | "whatsapp";
export interface GuestProfile {
  name: string;
  phone: string;
}

const VISITOR_KEY = "nova_visitor_id";
const PROFILE_KEY = "nova_guest_profile_v1";
const WISHLIST_KEY = "nova_wishlist_v1";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Browser-only: returns this browser's private visitor/guest ID, creating it once. */
export function getVisitorId(): string {
  const existing = localStorage.getItem(VISITOR_KEY);
  if (existing && UUID_RE.test(existing)) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(VISITOR_KEY, id);
  return id;
}

export function readGuestProfile(): GuestProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as GuestProfile;
    return typeof p?.name === "string" ? { name: p.name, phone: p.phone ?? "" } : null;
  } catch {
    return null;
  }
}
export function writeGuestProfile(p: GuestProfile | null) {
  if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  else localStorage.removeItem(PROFILE_KEY);
}
export function readWishlist(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(WISHLIST_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && UUID_RE.test(x)) : [];
  } catch {
    return [];
  }
}
export function writeWishlist(ids: string[]) {
  localStorage.setItem(WISHLIST_KEY, JSON.stringify(ids));
}

export async function saveGuest(id: string, profile: GuestProfile, cart: CartItem[], wishlist: string[]) {
  const slimCart = cart.map((i) => ({
    productId: i.product.id,
    title: i.product.title,
    quantity: i.quantity,
    metal: i.selectedMetal,
    ringSize: i.ringSize ?? null,
  }));
  await supabase.rpc("guest_save", {
    _guest_id: id,
    _name: profile.name,
    _phone: profile.phone,
    _cart: slimCart,
    _wishlist: wishlist,
  });
}

export async function loadGuest(id: string) {
  const { data } = await supabase.rpc("guest_load", { _guest_id: id });
  return data?.[0] ?? null;
}

export function trackProductEvent(guestId: string, productId: string, type: ProductEventType) {
  if (!UUID_RE.test(productId)) return;
  void supabase
    .from("product_events")
    .insert({ guest_id: guestId, product_id: productId, event_type: type })
    .then(() => undefined);
}
