// Clearance markdown stages by price ending (community-known pattern; often absent in real data),
// plus markdown depth (% off), which real clearance data always has.
const ENDINGS = { 2: 'final', 3: 'late', 4: 'mid', 6: 'early' };
const DAY = 86400000;
export const HOT_DAYS = 14;
export const WATCH_PCT = 75;
export const HOT_PCT = 90;

export function cents(price) {
  return Math.round(Number(price) * 100);
}

export function priceStage(price) {
  const c = cents(price);
  if (c === 1) return 'penny';
  if (Math.floor(c / 10) % 10 !== 0) return 'other';
  return ENDINGS[c % 10] ?? 'other';
}

export function daysAtPrice(item, now) {
  return Math.floor((now - new Date(item.priceSince)) / DAY);
}

export function percentOff(item) {
  if (!(item.origPrice > item.price)) return 0;
  return Math.round((1 - item.price / item.origPrice) * 1000) / 10;
}

export function scoreItem(item, now) {
  const stage = priceStage(item.price);
  const off = percentOff(item);
  const lateEnding = stage === 'late' || stage === 'final' || stage === 'penny';
  const flags = [];
  if (lateEnding || off >= WATCH_PCT) {
    flags.push('watch');
    const hot =
      stage === 'final' ||
      stage === 'penny' ||
      (stage === 'late' && daysAtPrice(item, now) >= HOT_DAYS) ||
      off >= HOT_PCT;
    if (hot) flags.push('hot');
  }
  if (item.vanished) flags.push('vanished');
  return { stage, flags };
}
