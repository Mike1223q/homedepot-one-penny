import { scoreItem, cents } from './score.js';

const isWatch = (item) => item.flags.includes('watch');

// Merge one scan of a store into its item history.
// prev: { [id]: Item }, scanned: ScannedItem[], returns { items, events }.
export function mergeScan(prev, scanned, now, { complete, canVanish = () => true }) {
  const iso = now.toISOString();
  const items = structuredClone(prev);
  const events = [];
  const seen = new Set();

  for (const s of scanned) {
    seen.add(s.id);
    const old = items[s.id];
    const item = old
      ? { ...old, ...s, lastSeen: iso }
      : { ...s, firstSeen: iso, priceSince: iso, lastSeen: iso, history: [], vanished: false };

    if (!old || cents(old.price) !== cents(s.price)) {
      item.priceSince = iso;
      item.history = [...item.history, { date: iso, price: s.price }];
    }
    Object.assign(item, scoreItem(item, now));

    if (old?.vanished) {
      item.vanished = false;
      Object.assign(item, scoreItem(item, now));
      events.push({ type: 'back', item });
    } else if (isWatch(item)) {
      if (!old || !isWatch(old)) events.push({ type: 'new_watch', item });
      else if (cents(s.price) < cents(old.price)) events.push({ type: 'drop', item });
    }
    items[s.id] = item;
  }

  // A failed/blocked scan must not look like everything disappeared.
  if (complete && scanned.length > 0) {
    for (const [id, item] of Object.entries(items)) {
      if (seen.has(id) || item.vanished || !isWatch(item) || item.stock === 0 || !canVanish(item)) continue; // unknown stock (null) still counts
      item.vanished = true;
      Object.assign(item, scoreItem(item, now));
      events.push({ type: 'vanished', item });
    }
  }
  return { items, events };
}
