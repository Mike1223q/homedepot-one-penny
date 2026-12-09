// Gets a store's in-store clearance list from the Apify "Home Depot Clearance Finder" actor.
// Pricing (Dec 2026): $0.01 per store scanned + $0.005 per item returned.
// Full scan: every clearance item (~$1 for ~200 items). Changes-only scan (onlyNew): only items or
// prices the actor has not returned before for this same input, so it costs a few cents.
export const ACTOR = 'scrapebench~home-depot-clearance-finder-brickseek-alternative';
const API = 'https://api.apify.com/v2';
const MAX_CHARGE = { full: 2.0, changes: 0.5 };

export function parseApifyItems(rows) {
  const out = [];
  for (const r of rows ?? []) {
    if (typeof r?.price !== 'number' || !r.item_id) continue;
    out.push({
      id: String(r.item_id),
      name: [r.brand, r.title].filter(Boolean).join(' ') || `Item ${r.item_id}`,
      url: r.product_url ?? r.source_url ?? `https://www.homedepot.com/p/${r.item_id}`,
      image: r.image_url ?? r.image ?? null,
      dept: null,
      price: r.price,
      origPrice: typeof r.was_price === 'number' ? r.was_price : null,
      clearance: r.price_type === 'clearance',
      stock: typeof r.on_hand_at_store === 'number' ? r.on_hand_at_store : null,
      aisle: r.aisle ?? null,
    });
  }
  return out;
}

// Returns { items: ScannedItem[], complete: boolean, log: string[] }; throws if the run fails.
export async function scanStoreApify(store, { full, scan = { minPercentOff: 0, inStockOnly: false }, token = process.env.APIFY_TOKEN, fetch = globalThis.fetch }) {
  if (!token) throw new Error('APIFY_TOKEN is not set (add it as a GitHub Actions secret)');
  const input = {
    stores: [store.id],
    maxResults: 1000,
    minPercentOff: scan.minPercentOff,
    inStockOnly: scan.inStockOnly,
    onlyNew: !full,
    sortBy: 'percent_off',
  };
  const params = new URLSearchParams({ timeout: '280', maxTotalChargeUsd: String(full ? MAX_CHARGE.full : MAX_CHARGE.changes) });
  const res = await fetch(`${API}/acts/${ACTOR}/run-sync-get-dataset-items?${params}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(body)) {
    throw new Error(`Apify run failed (HTTP ${res.status}): ${body?.error?.message ?? 'unexpected response'}`);
  }
  const items = parseApifyItems(body);
  const log = [full ? `full scan: ${items.length} clearance items` : `changes-only scan: ${items.length} new items/prices`];
  return { items, complete: Boolean(full), log };
}
