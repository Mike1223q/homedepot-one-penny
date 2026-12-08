import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeScan } from './history.js';
import { buildSummary, sendPushes } from './notify.js';
import { scanStore } from './hd-client.js';

const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback);

export async function runAll({ stores, sources, dataDir, now, scan, notify }) {
  mkdirSync(dataDir, { recursive: true });
  const index = [];
  for (const store of stores) {
    const file = join(dataDir, `${store.id}.json`);
    const prev = readJson(file, { items: {} });
    let out;
    try {
      const res = await scan(store, sources);
      for (const line of res.log ?? []) console.log(`[${store.id}] ${line}`);
      const { items, events } = mergeScan(prev.items ?? {}, res.items, now, { complete: res.complete });
      out = { store, lastScan: now.toISOString(), scanOk: res.items.length > 0, complete: res.complete, items };
      console.log(`[${store.id}] ${res.items.length} clearance items, ${events.length} events`);
      const summary = buildSummary(events, store.name);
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
  const { stores, sources } = readJson(join(root, 'config/stores.json'));
  const subs = JSON.parse(process.env.PUSH_SUBSCRIPTIONS || '[]');
  await runAll({
    stores,
    sources,
    dataDir: join(root, 'data'),
    now: new Date(),
    scan: (store, srcs) => scanStore(store, srcs, { debugDir: join(root, 'debug', store.id) }),
    notify: async (payload) => {
      if (!subs.length || !process.env.VAPID_PRIVATE_KEY) return console.log('push skipped (no subscriptions/keys):', payload.title);
      console.log('push', payload.title, await sendPushes(subs, payload));
    },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
