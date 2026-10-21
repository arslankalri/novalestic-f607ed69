import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

type Event = { guest_id: string; product_id: string; event_type: string; created_at: string };
type Guest = { guest_id: string; display_name: string; phone: string; wishlist: string[]; cart: unknown; last_seen: string };

const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];
const LABEL: Record<string, string> = { view: "viewed", wishlist: "saved", cart: "added to cart", whatsapp: "enquired on WhatsApp" };

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function AnalyticsPanel() {
  const [days, setDays] = useState(30);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [titles, setTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    setEvents(null);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    void Promise.all([
      supabase.from("product_events").select("guest_id,product_id,event_type,created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(5000),
      supabase.from("guests").select("guest_id,display_name,phone,wishlist,cart,last_seen").order("last_seen", { ascending: false }).limit(200),
      supabase.from("products").select("id,title"),
    ]).then(([e, g, p]) => {
      setEvents((e.data as Event[]) ?? []);
      setGuests((g.data as Guest[]) ?? []);
      setTitles(Object.fromEntries((p.data ?? []).map((x) => [x.id, x.title])));
    });
  }, [days]);

  const guestName = useMemo(() => {
    const m: Record<string, string> = {};
    guests.forEach((g) => (m[g.guest_id] = g.display_name));
    return (id: string) => m[id] || `Visitor ${id.slice(0, 6)}`;
  }, [guests]);

  const stats = useMemo(() => {
    const rows: Record<string, { view: number; visitors: Set<string>; wishlist: number; cart: number; whatsapp: number }> = {};
    (events ?? []).forEach((e) => {
      let r = rows[e.product_id];
      if (!r) {
        r = { view: 0, visitors: new Set(), wishlist: 0, cart: 0, whatsapp: 0 };
        rows[e.product_id] = r;
      }
      if (e.event_type === "view") {
        r.view++;
        r.visitors.add(e.guest_id);
      } else if (e.event_type === "wishlist") r.wishlist++;
      else if (e.event_type === "cart") r.cart++;
      else if (e.event_type === "whatsapp") r.whatsapp++;
    });
    return Object.entries(rows).sort((a, b) => b[1].view - a[1].view);
  }, [events]);

  if (!events)
    return (
      <div className="py-20 flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );

  const totalViews = events.filter((e) => e.event_type === "view").length;
  const visitors = new Set(events.map((e) => e.guest_id)).size;
  const count = (t: string) => events.filter((e) => e.event_type === t).length;

  return (
    <div className="space-y-8">
      <div className="flex gap-2">
        {RANGES.map((r) => (
          <button
            key={r.days}
            onClick={() => setDays(r.days)}
            className={`px-3 py-1.5 rounded-full text-sm border ${days === r.days ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          ["Product views", totalViews],
          ["Visitors", visitors],
          ["Saves", count("wishlist")],
          ["Added to cart", count("cart")],
          ["WhatsApp enquiries", count("whatsapp")],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{l}</p>
            <p className="text-2xl font-semibold mt-1">{v}</p>
          </div>
        ))}
      </div>

      <section>
        <h2 className="font-medium mb-3">Most viewed pieces</h2>
        {stats.length === 0 ? (
          <p className="text-sm text-muted-foreground">No activity yet in this period.</p>
        ) : (
          <div className="rounded-lg border border-border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left">
                <tr>
                  <th className="p-3">Piece</th><th className="p-3">Views</th><th className="p-3">Visitors</th>
                  <th className="p-3">Saves</th><th className="p-3">Cart</th><th className="p-3">WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(([id, r]) => (
                  <tr key={id} className="border-t border-border">
                    <td className="p-3">{titles[id] ?? "Deleted piece"}</td>
                    <td className="p-3">{r.view}</td><td className="p-3">{r.visitors.size}</td>
                    <td className="p-3">{r.wishlist}</td><td className="p-3">{r.cart}</td><td className="p-3">{r.whatsapp}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid md:grid-cols-2 gap-6">
        <section>
          <h2 className="font-medium mb-3">Recent activity</h2>
          <ul className="rounded-lg border border-border bg-card divide-y divide-border text-sm">
            {events.slice(0, 30).map((e, i) => (
              <li key={i} className="p-3 flex justify-between gap-3">
                <span>
                  <strong>{guestName(e.guest_id)}</strong> {LABEL[e.event_type]} {titles[e.product_id] ?? "a piece"}
                </span>
                <span className="text-muted-foreground shrink-0">{ago(e.created_at)}</span>
              </li>
            ))}
            {events.length === 0 && <li className="p-3 text-muted-foreground">Nothing yet.</li>}
          </ul>
        </section>
        <section>
          <h2 className="font-medium mb-3">Guests</h2>
          <ul className="rounded-lg border border-border bg-card divide-y divide-border text-sm">
            {guests.map((g) => (
              <li key={g.guest_id} className="p-3">
                <div className="flex justify-between gap-3">
                  <strong>{g.display_name || "Guest"}</strong>
                  <span className="text-muted-foreground">{ago(g.last_seen)}</span>
                </div>
                {g.phone && <p className="text-muted-foreground">{g.phone}</p>}
                <p className="text-muted-foreground">
                  {g.wishlist.length} saved · {Array.isArray(g.cart) ? g.cart.length : 0} in cart
                </p>
                {g.wishlist.length > 0 && (
                  <p className="text-xs mt-1">{g.wishlist.map((id) => titles[id] ?? "Deleted piece").join(", ")}</p>
                )}
              </li>
            ))}
            {guests.length === 0 && <li className="p-3 text-muted-foreground">No guests yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
