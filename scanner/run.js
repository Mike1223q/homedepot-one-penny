import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeScan } from './history.js';
import { buildSummary, sendPushes } from './notify.js';
import { scanStoreApify } from './apify-client.js';
import { normalizeSettings, passesScanFilters, passesShowFilter } from '../web/lib.js';

const DAY = 86400000;
export const FULL_SCAN_DAYS = 14;
const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback);

// Full scans cost ~$1 per store, so they run only every FULL_SCAN_DAYS; other runs fetch changes only.
export function needsFullScan(prev, now) {
  return !prev.lastFullScan || now - new Date(prev.lastFullScan) >= FULL_SCAN_DAYS * DAY;
}

export async function runAll({ settings: rawSettings, stores: legacyStores, dataDir, now, scan, notify, forceFull = false }) {
  const settings = normalizeSettings(rawSettings ?? { stores: legacyStores });
  const stores = settings.stores;
  mkdirSync(dataDir, { recursive: true });
  const index = [];
  for (const store of stores) {
    const file = join(dataDir, `${store.id}.json`);
    const prev = readJson(file, { items: {} });
    let out;
    try {
      const filtersChanged = prev.scanFilters && JSON.stringify(prev.scanFilters) !== JSON.stringify(settings.scan);
      const full = forceFull || filtersChanged || needsFullScan(prev, now);
      const res = await scan(store, { full, scan: settings.scan });
      for (const line of res.log ?? []) console.log(`[${store.id}] ${line}`);
      const { items, events } = mergeScan(prev.items ?? {}, res.items, now, {
        complete: res.complete,
        canVanish: (item) => passesScanFilters(item, settings.scan),
      });
      out = {
        store,
        lastScan: now.toISOString(),
        lastFullScan: full ? now.toISOString() : prev.lastFullScan,
        scanFilters: settings.scan,
        scanOk: true,
        items,
      };
      console.log(`[${store.id}] ${full ? 'full' : 'changes-only'}: ${res.items.length} items, ${events.length} events`);
      const summary = buildSummary(events.filter((e) => passesShowFilter(e.item, settings.show)), store.name);
      if (summary) await notify(summary);
    } catch (e) {
      console.error(`[${store.id}] scan failed: ${e.stack ?? e}`);
      out = { ...prev, store, lastAttempt: now.toISOString(), scanOk: false, error: String(e.message ?? e) };
    }
    writeFileSync(file, JSON.stringify(out));
    index.push({ id: store.id, name: store.name, lastScan: out.lastScan ?? null, scanOk: out.scanOk });
  }
  writeFileSync(join(dataDir, 'index.json'), JSON.stringify({ updated: now.toISOString(), stores: index }));
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { stores } = readJson(join(root, 'config/stores.json'));
  const subs = JSON.parse(process.env.PUSH_SUBSCRIPTIONS || '[]');
  await runAll({
    stores,
    dataDir: join(root, 'data'),
    now: new Date(),
    forceFull: process.env.FULL_SCAN === 'true',
    scan: (store, opts) => scanStoreApify(store, opts),
    notify: async (payload) => {
      if (!subs.length || !process.env.VAPID_PRIVATE_KEY) return console.log('push skipped (no subscriptions/keys):', payload.title);
      console.log('push', payload.title, await sendPushes(subs, payload));
    },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
