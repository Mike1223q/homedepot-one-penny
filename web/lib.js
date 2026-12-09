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
