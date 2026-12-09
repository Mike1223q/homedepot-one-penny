# Settings Screen: Design

## Intent
Mike wants to control what the tracker checks from his phone, mainly so he doesn't pay for items he doesn't care
about. He also wants to add his other stores (up to 3) himself, without asking Claude.

## Decided with Mike
- Approach A: a Settings screen with two kinds of switches.
  - **Money savers** (change what Apify fetches, so they cut the bill): minimum % off, in-stock only.
  - **Filters** (free, change what he sees and gets alerted about): minimum **original/retail** price (e.g. $50).
- Add and remove stores in Settings.
- Choose how many checks run each day.
- Rejected: approximating the price filter inside the paid scan (B), because it can silently miss items.
  Rejected: settings only through Claude (C).

## Facts that shape it
- The Apify actor can filter only by % off, in-stock, departments and keywords; it has no price filter, and it charges per item returned.
- Apify returns no department for an item, so "hide departments" is dropped.
- Store data on 2026-12-09: 196 items; 60 with original price >= $50; 51 at 60%+ off; 29 at 75%+ off.
- The app is a static site. To save settings it must write to the GitHub repo, which needs a GitHub key.

## Design
- **Settings file** `config/settings.json` replaces `config/stores.json`:
  `{ "stores": [{ "id", "name", "zip" }], "scan": { "minPercentOff": 0, "inStockOnly": false }, "show": { "minOrigPrice": 0 }, "checksPerDay": 1 }`
  Defaults match today's behaviour, so nothing changes until Mike changes something.
- **Scanner** reads it every run:
  - passes `minPercentOff` and `inStockOnly` to Apify (`minPercentOff` → actor `minPercentOff`, `inStockOnly` → `inStockOnly`);
  - scans every store in the list. A new store has no history, so its first run is a full scan automatically;
  - sends alerts only for items whose original price >= `minOrigPrice` (items with unknown original price still alert);
  - **no false "vanished"**: when filters are on, an item can be missing simply because it no longer passes them.
    Vanished is decided only for items that would pass the current scan filters.
  - A removed store stops being scanned. Its data file stays, but the app stops listing it.
- **Checks per day** (1, 2, 3, 4 or 6), spread evenly from 6am to 10pm US Eastern (1 = 6am; 2 = 6am, 10pm;
  3 = 6am, 2pm, 10pm; 4 = every ~5h20m; 6 = every ~3h12m). The workflow runs hourly (free on a public repo);
  the scanner checks whether a slot has passed since the last check. If not, it exits in seconds with no
  commit and no deploy. Each extra daily check costs about $0.30/month per store ($0.01 store fee x 30).
  GitHub can start hourly jobs late, so a check may run up to about an hour after its slot.
- **App: Settings screen** (⚙️ button in the header):
  - Stores: list with remove buttons; "Add store" form with store number, name and ZIP, plus a hint on where
    to find the number (homedepot.com store page link ends in the number).
  - Money savers: "Only items at least X% off" (0–90), "Only items in stock".
  - Filters: "Hide items that were under $X originally" (0 = show all).
  - Checks per day: 1 / 2 / 3 / 4 / 6, with the times shown.
  - An estimated monthly cost, worked out from the latest data for each store and the current settings:
    (items passing the scan filters × $0.005 + $0.01) × about 2 full scans a month, plus checks per day x 30 x $0.01 per store,
    plus changed items at $0.005 each. Labelled "estimate".
  - Save button → writes `config/settings.json` through the GitHub API. Shows "Saved, applies from the next
    morning check" or a clear error.
  - The list also applies the original-price filter right away on the phone; a "show hidden" toggle reveals the rest.
- **GitHub key**: a one-time fine-grained token, limited to this repo with Contents read/write. Mike creates it
  (step-by-step instructions shown in Settings) and pastes it once. It is kept only on the phone (localStorage),
  never committed. Settings can be read without the key; saving needs it.

## Goals / non-goals / anti-goals
- Goal: real savings through % off and in-stock; the $50 rule exactly as Mike described it; stores editable from the phone.
- Non-goal: per-store settings (one set of settings for all stores for now).
- Anti-goal: a setting change that makes the tracker silently miss an item or raise false "vanished" alerts.

## Left to the builder
- Exact layout of the settings screen, following the existing app style.
- How "applies tomorrow" is shown.
