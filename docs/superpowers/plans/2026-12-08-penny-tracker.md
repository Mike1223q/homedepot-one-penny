# Penny Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scheduled scanner of Home Depot store clearance + home-screen web app with push alerts for likely-penny items.

**Architecture:** Node scripts run in GitHub Actions on a cron. Playwright opens homedepot.com (to pass bot protection) and calls HD's GraphQL search from inside the page. Results merge into committed JSON history; scoring flags items; Web Push sends a summary. A static PWA (deployed to GitHub Pages by the same workflow) reads the JSON.

**Tech Stack:** Node 20 (ESM), Playwright (Chromium), `web-push`, `node:test`, vanilla HTML/CSS/JS PWA, GitHub Actions + Pages.

**Spec:** `docs/superpowers/specs/2026-12-08-penny-tracker-design.md`

## Global Constraints
- Store config: `config/stores.json`, first entry `{ "id": "4645", "name": "Harrisonburg, VA", "zip": "22801" }`.
- Schedule: every 4 hours, 6am-10pm US Eastern (cron in UTC: `0 11,15,19,23,3 * * *`), plus manual `workflow_dispatch`.
- Penny watch = price ends .03 or .02. Hot = ends .02, or ends .03 for >= 14 days. Vanished = was penny watch, missing from latest scan, last known stock > 0.
- One push per scan max, only when events exist. No push secrets in the repo: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SUBSCRIPTIONS` (JSON array) are GitHub secrets.
- Polite scanning: <= 1 request/sec, stop on repeated 403s.

## Review Focus
- A scan that fails or is blocked (0 items) must NOT mark every item vanished. `mergeScan` skips vanish detection when the scan is empty or flagged incomplete. Test in Task 2.
- Prices as floats (19.03 stored as 19.029999): stage must use integer cents. Test in Task 2.
- Item reappearing after vanishing: clears vanished flag, no duplicate alert. Test in Task 2.
- Push subscription expired (410): log and continue, don't fail the job. Test in Task 3.
- Empty data file / first run: app shows "No scan yet", not a blank screen. Check in Task 5.

---

## File structure
```
config/stores.json
scanner/hd-client.js     browser session + GraphQL calls + parseProducts
scanner/score.js         price stage / flags
scanner/history.js       mergeScan → {items, events}
scanner/notify.js        buildSummary, sendPushes
scanner/run.js           main: for each store → scan, merge, write, notify
data/<storeId>.json      { store, lastScan, scanOk, items: {[itemId]: Item} }
web/                     index.html, app.js, styles.css, sw.js, manifest.webmanifest, icon.svg
tests/*.test.js
.github/workflows/scan.yml
```
`Item = { id, name, url, image, dept, price, origPrice, stock, aisle, firstSeen, priceSince, history: [{date, price}], lastSeen, vanished: bool, stage, flags: string[] }`

### Task 1: Scoring
**Files:** `scanner/score.js`, `tests/score.test.js`, `package.json`
**Produces:** `priceStage(price:number) -> 'penny'|'final'|'late'|'mid'|'early'|'other'` (.01 penny, .02 final, .03 late, .04 mid, .06 early); `scoreItem(item, now:Date) -> {stage, flags}` where flags ⊂ `['watch','hot','vanished']`.
- [ ] Tests: `priceStage(19.03)==='late'`, `priceStage(0.1+0.2+18.73)` uses cents, `priceStage(5.02)==='final'`, `priceStage(12.97)==='other'`; `.03` for 13 days → `['watch']`, 14 days → `['watch','hot']`; `.02` → `['watch','hot']`.
- [ ] Run `node --test` → FAIL. Implement. Run → PASS. Commit.

### Task 2: History merge
**Files:** `scanner/history.js`, `tests/history.test.js`
**Consumes:** `scoreItem`. **Produces:** `mergeScan(prev: Record<id,Item>, scanned: ScannedItem[], now: Date, {complete:boolean}) -> {items, events: [{type:'new_watch'|'drop'|'vanished'|'back', item}]}`.
- [ ] Tests: new item gets `firstSeen=priceSince=now`; price change appends history and resets `priceSince`; drop into .03 emits `new_watch`; .03 → .02 emits `drop`; watch item missing with stock>0 and complete scan → `vanished` once (second missing scan emits nothing); `complete:false` or empty scan → no vanished events; vanished item reappears → `back`, `vanished=false`.
- [ ] Fail → implement → pass → commit.

### Task 3: Notifications
**Files:** `scanner/notify.js`, `tests/notify.test.js`
**Produces:** `buildSummary(events, storeName) -> {title, body, url} | null`; `sendPushes(subs, payload, sender=webpush.sendNotification) -> {sent, failed}`.
- [ ] Tests: no events → null; 2 new_watch + 1 vanished → title `"Harrisonburg, VA: 3 penny alerts"`, body lists up to 3 item names; sender throwing `{statusCode:410}` counts as failed, does not throw.
- [ ] Fail → implement → pass → commit.

### Task 4: Home Depot client + runner
**Files:** `scanner/hd-client.js`, `scanner/run.js`, `tests/fixtures/search.json`, `tests/hd-client.test.js`, `config/stores.json`
**Produces:** `parseProducts(json) -> ScannedItem[]` (ScannedItem = Item fields from HD: id, name, url, image, dept, price, origPrice, stock, aisle); `scanStore(store) -> {items, complete}`.
- [ ] Fixture shaped like HD `searchModel` response (products[].identifiers, pricing.value/original/clearance, fulfillment store inventory, aisle/bay). Test parseProducts maps fields; product with no price is skipped.
- [ ] Implement scanStore: launch Chromium, open `https://www.homedepot.com/`, set localization cookie for store, POST `/federation-gateway/graphql?opname=searchModel` via `page.evaluate(fetch)` with clearance nav param + storeId, page 48 at a time until exhausted. Log response shape on failure (first live run will refine the query).
- [ ] run.js: load stores, scan, merge, write `data/<id>.json`, send summary. Exit 0 even if a store fails (record `scanOk:false`).
- [ ] Tests pass → commit.

### Task 5: Web app
**Files:** `web/*`
- [ ] Tabs Penny watch / All clearance / Vanished; search box; sort (days at price, % off, price); item card: image, name, price, was-price, % off, stock, aisle, days at price, stage badge, link. Store picker when >1 store. "Last checked" time. Empty state.
- [ ] Notifications button: registers SW, subscribes with VAPID public key (`web/config.js`), shows the subscription JSON with a Copy button + instructions to add it to the `PUSH_SUBSCRIPTIONS` secret. iPhone hint: must be added to home screen first.
- [ ] `sw.js`: cache app shell, network-first for data, handle `push` → showNotification, `notificationclick` → open app.
- [ ] Verify with Playwright locally against sample data: screenshot, no console errors. Commit.

### Task 6: Workflow + Pages + go live
**Files:** `.github/workflows/scan.yml`, `README.md`
- [ ] Workflow: cron + dispatch; install deps + Chromium; `node scanner/run.js`; commit `data/` if changed; build `_site` (web/ + data/) and deploy with `actions/deploy-pages`. Permissions: contents/pages/id-token write. concurrency group.
- [ ] Generate VAPID keys, set secrets, make repo public, enable Pages (build_type workflow) — after user OK'd option 1.
- [ ] Trigger run, read logs, iterate on HD query until real items appear. README: how to install on phone, enable notifications, add stores.
