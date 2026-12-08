# Penny Tracker

Watches Home Depot clearance at your store(s) and alerts your phone when items hit the late markdowns
that usually come right before $0.01.

- **Penny watch**: **75%+ off**, or the price ends in **.03** / **.02** (late or final clearance).
- **🔥 HOT**: **90%+ off**, or the price ends in .02, or it has sat at .03 for 14+ days.
- **Vanished**: a penny-watch item dropped off the store's listing while it still had stock.
  That often means it just went to a penny, or staff pulled it. Go look.

Home Depot never shows $0.01 online. **Always confirm by scanning the item at self-checkout in the store.**

## How it works
A GitHub Actions job (`.github/workflows/scan.yml`) runs every morning (~6:30am Eastern):
1. `scanner/apify-client.js` gets the store's in-store clearance list from the Apify actor
   `scrapebench/home-depot-clearance-finder-brickseek-alternative` (Home Depot blocks GitHub's servers directly).
   - Every 14 days: a **full** scan (all ~200 items, about $1 per store).
   - Other days: **changes only** (new items / new prices, a few cents).
   - Estimated cost: about $3–4/month for one store, inside Apify's free $5/month credit.
   - To force a full scan: Actions → "Scan store clearance" → Run workflow → tick "Full scan".
2. `scanner/history.js` merges the results into `data/<store>.json`, which keeps every item's price history.
3. `scanner/notify.js` sends one push summary when something new happens.
4. The web app in `web/` is published to GitHub Pages together with the data.

## Phone setup
1. Open the app's GitHub Pages link in **Safari** (iPhone) or **Chrome** (Android).
2. iPhone: tap **Share → Add to Home Screen**, then open **Pennies** from the home screen.
3. Tap **🔔 Alerts → Turn on alerts**, then copy the code it shows.
4. Send that code to Claude, or add it to the repo secret `PUSH_SUBSCRIPTIONS`
   (a JSON array: `[ {code from phone 1}, {code from phone 2} ]`).

## Adding stores
Each extra store adds about $3–4/month. Add entries to `config/stores.json`:
```json
{ "id": "4645", "name": "Harrisonburg, VA", "zip": "22801" }
```
Store numbers are on each store's page at homedepot.com (`/l/.../<number>`).

## Secrets (Settings → Secrets and variables → Actions)
- `APIFY_TOKEN`: Apify → Settings → API & Integrations → Personal API token.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: push-notification keys.
- `PUSH_SUBSCRIPTIONS`: JSON array of phone codes from the app's 🔔 Alerts button.

## If a scan fails
Open Actions → the latest run → "Scan stores" for the log. The app also shows "Last check failed".

## Development
```
npm ci
npm test               # unit tests
./scripts/build-site.sh && (cd _site && python3 -m http.server)   # preview the app
```
