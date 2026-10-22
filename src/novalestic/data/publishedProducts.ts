import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { Product } from "../types";

export type ProductRow = Database["public"]["Tables"]["products"]["Row"];
export type SiteSettings = Database["public"]["Tables"]["site_settings"]["Row"];

export const DEFAULT_SETTINGS: SiteSettings = {
  id: 1,
  whatsapp_number: "923019653550",
  whatsapp_display: "0301 9653550",
  email: "novalestic1@gmail.com",
  address: "Barrier 2, Wah Cantt, Taxila, Pakistan",
  announcement: "Jewellery, considered",
  updated_at: "",
};

export function rowToProduct(r: ProductRow): Product {
  return {
    id: r.id,
    title: r.title,
    category: r.category as Product["category"],
    pricePKR: r.price_pkr,
    ...(r.hallmark_badge ? { hallmarkBadge: r.hallmark_badge } : {}),
    metal: r.metal,
    availableMetals: r.available_metals.length ? r.available_metals : r.metal ? [r.metal] : [],
    carat: r.carat,
    origin: r.origin,
    cut: r.cut,
    clarity: r.clarity,
    dimensions: r.dimensions,
    tag: r.tag,
    shortDesc: r.short_desc,
    description: r.description,
    image: r.image_url,
    tryOnImageUrl: r.try_on_image_url || "",
    inStock: r.in_stock,
    featured: r.featured,
  };
}

/** Published products visible to shoppers, managed from the admin panel. */
export async function fetchPublishedProducts(): Promise<Product[]> {
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("published", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });
  if (error) throw new Error("Unable to load the collection.");
  return (data ?? []).map(rowToProduct);
}

export async function fetchSiteSettings(): Promise<SiteSettings> {
  const { data } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();
  return data ?? DEFAULT_SETTINGS;
}
