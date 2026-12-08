// Talks to homedepot.com. Uses a real browser because the site's bot protection blocks plain HTTP clients.
// Strategy: open a listing page, capture the site's own `searchModel` GraphQL request, then replay it
// (same query/headers, from inside the page) for our store with paging. No hard-coded query to go stale.
import { mkdirSync, writeFileSync } from 'node:fs';

const ORIGIN = 'https://www.homedepot.com';
const PAGE_SIZE = 48;
const MAX_PER_SOURCE = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function storeStock(fulfillment, storeId) {
  let fallback = null;
  for (const opt of fulfillment?.fulfillmentOptions ?? []) {
    for (const svc of opt?.services ?? []) {
      for (const loc of svc?.locations ?? []) {
        const q = loc?.inventory?.quantity;
        if (typeof q !== 'number') continue;
        if (String(loc.locationId) === String(storeId)) return q;
        if (loc.isAnchor && fallback === null) fallback = q;
      }
    }
  }
  return fallback;
}

function aisleText(p) {
  const a = p.aisleBay ?? p.storeLocation ?? p.info?.aisleBay;
  if (!a?.aisle) return null;
  return a.bay ? `Aisle ${a.aisle}, Bay ${a.bay}` : `Aisle ${a.aisle}`;
}

export function parseProducts(json, storeId) {
  const products = json?.data?.searchModel?.products ?? [];
  const out = [];
  for (const p of products) {
    const price = p?.pricing?.value;
    if (typeof price !== 'number' || !p.itemId) continue;
    const id = p.identifiers ?? {};
    const img = p.media?.images?.[0];
    const size = img?.sizes?.includes('300') ? '300' : img?.sizes?.at(-1);
    out.push({
      id: String(p.itemId),
      name: [id.brandName, id.productLabel].filter(Boolean).join(' ') || `Item ${p.itemId}`,
      url: id.canonicalUrl ? new URL(id.canonicalUrl, ORIGIN).href : `${ORIGIN}/p/${p.itemId}`,
      image: img?.url ? img.url.replace('<SIZE>', size ?? '300') : null,
      dept: p.info?.productDepartment ?? null,
      price,
      origPrice: typeof p.pricing.original === 'number' ? p.pricing.original : null,
      clearance: Boolean(p.pricing.clearance),
      stock: storeStock(p.fulfillment, storeId),
      aisle: aisleText(p),
    });
  }
  return out;
}

export function buildPageBody(capturedPostData, store, startIndex, pageSize) {
  const body = JSON.parse(capturedPostData);
  body.variables = { ...body.variables, storeId: store.id, zipCode: store.zip, startIndex, pageSize };
  return JSON.stringify(body);
}

const DROP_HEADERS = /^(cookie|content-length|host|user-agent|accept-encoding|connection|origin|referer|sec-.*)$/i;

async function captureSearchRequest(page, url) {
  let captured = null;
  const onReq = (req) => {
    if (!captured && req.method() === 'POST' && /federation-gateway\/graphql.*opname=searchModel/.test(req.url())) {
      captured = { url: req.url(), headers: req.headers(), postData: req.postData() };
    }
  };
  page.on('request', onReq);
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    page.lastStatus = resp?.status();
    for (let i = 0; i < 30 && !captured; i++) {
      await page.mouse.wheel(0, 800).catch(() => {});
      await sleep(1000);
    }
  } finally {
    page.off('request', onReq);
  }
  return captured;
}

async function postFromPage(page, captured, body) {
  const headers = Object.fromEntries(Object.entries(captured.headers).filter(([k]) => !DROP_HEADERS.test(k)));
  return page.evaluate(async ({ url, headers, body }) => {
    const r = await fetch(url, { method: 'POST', headers, body, credentials: 'include' });
    const text = await r.text();
    return { status: r.status, text };
  }, { url: captured.url, headers, body });
}

// Returns { items: ScannedItem[], complete: boolean, log: string[] }
export async function scanStore(store, sources, { debugDir } = {}) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const log = [];
  const byId = new Map();
  let complete = true;
  try {
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'America/New_York',
      viewport: { width: 1366, height: 900 },
    });
    const page = await context.newPage();
    const home = await page.goto(ORIGIN, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => (log.push(`home failed: ${e.message}`), null));
    log.push(`home page: HTTP ${home?.status()} title "${await page.title().catch(() => '?')}"`);
    await sleep(3000);
    for (const [si, src] of sources.entries()) {
      const captured = await captureSearchRequest(page, src).catch((e) => (log.push(`goto failed ${src}: ${e.message}`), null));
      if (!captured) {
        complete = false;
        const title = await page.title().catch(() => '?');
        const text = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
        log.push(`no searchModel request captured on ${src} (HTTP ${page.lastStatus}, title: "${title}", url now: ${page.url()})`);
        log.push(`page text: ${text.replace(/\s+/g, ' ').slice(0, 400)}`);
        if (debugDir) {
          mkdirSync(debugDir, { recursive: true });
          writeFileSync(`${debugDir}/source${si}-page.html`, (await page.content().catch(() => '')).slice(0, 200000));
        }
        continue;
      }
      if (debugDir) {
        mkdirSync(debugDir, { recursive: true });
        writeFileSync(`${debugDir}/source${si}-request.json`, JSON.stringify({ url: captured.url, postData: JSON.parse(captured.postData ?? '{}') }, null, 2));
      }
      let start = 0;
      let total = Infinity;
      let failures = 0;
      while (start < Math.min(total, MAX_PER_SOURCE)) {
        const res = await postFromPage(page, captured, buildPageBody(captured.postData, store, start, PAGE_SIZE)).catch((e) => ({ status: 0, text: e.message }));
        let json = null;
        try { json = JSON.parse(res.text); } catch {}
        if (debugDir && start === 0) writeFileSync(`${debugDir}/source${si}-page0.json`, res.text.slice(0, 500000));
        const items = parseProducts(json, store.id);
        if (res.status !== 200 || !json?.data?.searchModel) {
          failures++;
          log.push(`page @${start} of ${src}: HTTP ${res.status} ${json?.errors?.[0]?.message ?? res.text.slice(0, 120)}`);
          if (failures >= 3) { complete = false; break; }
          await sleep(5000);
          continue;
        }
        total = json.data.searchModel.searchReport?.totalProducts ?? 0;
        for (const it of items) if (it.clearance || (it.origPrice && it.origPrice > it.price)) byId.set(it.id, it);
        if (!items.length) break;
        start += PAGE_SIZE;
        await sleep(1200);
      }
      log.push(`${src}: total ${total === Infinity ? '?' : total}, kept ${byId.size} clearance items so far`);
    }
  } finally {
    await browser.close();
  }
  return { items: [...byId.values()], complete, log };
}
