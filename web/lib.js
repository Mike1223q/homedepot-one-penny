// Shared, dependency-free logic used by both the phone app and the scanner (node tests import it too).

export const CHECKS_PER_DAY = [1, 2, 3, 4, 6];
export const DEFAULT_SETTINGS = Object.freeze({
  stores: [],
  scan: { minPercentOff: 0, inStockOnly: false },
  show: { minOrigPrice: 0 },
  checksPerDay: 1,
});

const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);

function nearestChecks(n) {
  return CHECKS_PER_DAY.reduce((best, c) => (Math.abs(c - n) < Math.abs(best - n) ? c : best), CHECKS_PER_DAY[0]);
}

export function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const stores = (Array.isArray(r.stores) ? r.stores : [])
    .filter((s) => s && /^\d{1,5}$/.test(String(s.id ?? '').trim()))
    .map((s) => {
      const id = String(s.id).trim();
      return { id, name: String(s.name ?? '').trim() || `Store #${id}`, zip: String(s.zip ?? '').trim() };
    });
  return {
    stores,
    scan: {
      minPercentOff: Math.min(90, Math.max(0, Math.round(num(r.scan?.minPercentOff, 0)))),
      inStockOnly: Boolean(r.scan?.inStockOnly),
    },
    show: { minOrigPrice: Math.max(0, num(r.show?.minOrigPrice, 0)) },
    checksPerDay: nearestChecks(num(r.checksPerDay, 1)),
  };
}

export function percentOff(item) {
  if (!(item.origPrice > item.price)) return 0;
  return (1 - item.price / item.origPrice) * 100;
}

export function passesScanFilters(item, scan) {
  if (percentOff(item) < scan.minPercentOff) return false;
  if (scan.inStockOnly && !(item.stock > 0)) return false;
  return true;
}

export function passesShowFilter(item, show) {
  return item.origPrice == null || item.origPrice >= show.minOrigPrice;
}

// ---- Checks per day: slots between 6:00 and 22:00 US Eastern ----
const TZ = 'America/New_York';
const FIRST = 6 * 60;
const LAST = 22 * 60;

export function slotTimes(n) {
  if (n <= 1) return [FIRST];
  const step = (LAST - FIRST) / (n - 1);
  return Array.from({ length: n }, (_, i) => Math.round(FIRST + i * step));
}

export function formatSlot(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
function easternParts(date) {
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, Number(x.value)]));
  return p;
}
// UTC instant for a given Eastern calendar date + minutes after midnight.
function easternToUtc(y, mo, d, minutes) {
  let guess = Date.UTC(y, mo - 1, d, 0, minutes) + 5 * 3600000;
  for (let i = 0; i < 2; i++) {
    const p = easternParts(new Date(guess));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += Date.UTC(y, mo - 1, d, 0, minutes) - shown;
  }
  return new Date(guess);
}

// The latest slot at or before `now` that has not been checked yet, or null.
export function dueSlot(checksPerDay, lastScanISO, now) {
  const today = easternParts(now);
  const candidates = [];
  for (const back of [1, 0]) {
    const base = new Date(Date.UTC(today.year, today.month - 1, today.day - back));
    for (const m of slotTimes(checksPerDay)) {
      candidates.push(easternToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), m));
    }
  }
  const passed = candidates.filter((t) => t <= now).sort((a, b) => b - a)[0];
  if (!passed) return null;
  if (lastScanISO && new Date(lastScanISO) >= passed) return null;
  return passed;
}

// ---- Apify cost estimate (Dec 2026 prices) ----
export const PRICE = { store: 0.01, item: 0.005, fullScansPerMonth: 2, days: 30, turnoverDays: 14, newStoreItems: 200 };

export function estimateMonthlyCost(settings, itemsByStore) {
  const known = Object.values(itemsByStore ?? {}).flat();
  const passRate = known.length ? known.filter((i) => passesScanFilters(i, settings.scan)).length / known.length : 1;
  let total = 0;
  for (const store of settings.stores) {
    const items = itemsByStore?.[store.id];
    const count = items ? items.filter((i) => passesScanFilters(i, settings.scan)).length : Math.round(PRICE.newStoreItems * passRate);
    total += PRICE.fullScansPerMonth * (PRICE.store + PRICE.item * count);
    total += settings.checksPerDay * PRICE.days * PRICE.store;
    total += PRICE.days * PRICE.item * Math.ceil(count / PRICE.turnoverDays);
  }
  return Math.round(total * 100) / 100;
}
