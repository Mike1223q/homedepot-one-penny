# Penny Tracker

Watches Home Depot clearance at your store(s) and alerts your phone when items hit the late markdowns
that usually come right before $0.01.

- **Penny watch**: the price ends in **.03** or **.02** (late or final clearance).
- **🔥 HOT**: the price ends in .02, or it has sat at .03 for 14+ days.
- **Vanished**: a penny-watch item dropped off the store's listing while it still had stock.
  That often means it just went to a penny, or staff pulled it. Go look.

Home Depot never shows $0.01 online. **Always confirm by scanning the item at self-checkout in the store.**

## How it works
A GitHub Actions job (`.github/workflows/scan.yml`) runs about every 4 hours from 6am to 10pm Eastern:
1. `scanner/hd-client.js` opens homedepot.com in a headless browser and reads the store's clearance listing.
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
Add entries to `config/stores.json`:
```json
{ "id": "4645", "name": "Harrisonburg, VA", "zip": "22801" }
```
Store numbers are on each store's page at homedepot.com (`/l/.../<number>`).

## If the scanner finds nothing
Each run uploads a `debug` artifact (Actions → the run → Artifacts). It holds the captured request and the
first page of the response for each listing URL in `config/stores.json` → `sources`. If Home Depot blocks
GitHub's servers, the fallback is a paid scraping service (Apify); only `scanner/hd-client.js` changes.

## Development
```
npm ci
npm test               # unit tests
./scripts/build-site.sh && (cd _site && python3 -m http.server)   # preview the app
```
