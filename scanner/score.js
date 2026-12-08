// Home Depot clearance markdown stages, keyed by the price's last cents digit pattern.
const ENDINGS = { 1: 'penny', 2: 'final', 3: 'late', 4: 'mid', 6: 'early' };
const DAY = 86400000;
export const HOT_DAYS = 14;

export function cents(price) {
  return Math.round(Number(price) * 100);
}

export function priceStage(price) {
  const c = cents(price);
  if (c === 1) return 'penny';
  if (c % 10 === 0 || Math.floor(c / 10) % 10 !== 0) return 'other';
  return ENDINGS[c % 10] ?? 'other';
}

export function daysAtPrice(item, now) {
  return Math.floor((now - new Date(item.priceSince)) / DAY);
}

export function scoreItem(item, now) {
  const stage = priceStage(item.price);
  const flags = [];
  if (stage === 'late' || stage === 'final' || stage === 'penny') {
    flags.push('watch');
    if (stage !== 'late' || daysAtPrice(item, now) >= HOT_DAYS) flags.push('hot');
  }
  if (item.vanished) flags.push('vanished');
  return { stage, flags };
}
