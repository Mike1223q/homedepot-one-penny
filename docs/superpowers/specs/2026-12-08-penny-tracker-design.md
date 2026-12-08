# Home Depot Penny Tracker: Design

## Intent
Watch the Harrisonburg, VA Home Depot (store #4645, 121 Burgess Rd), and later up to 3 stores,
for clearance items that are close to going to $0.01. Alert Mike's phone so he can go scan and buy them.
It should run on its own with nothing to keep running.

## Facts that shape it
- Home Depot never shows $0.01 online. The final confirmation is always a scan in the store
  (self-checkout or a price scanner).
- Clearance prices move down in steps. Endings of .03 and .02 mean late clearance, and the next step is usually a penny.
  An item that disappears from the store's listing after sitting at .03 may have gone to a penny or been pulled.
- homedepot.com uses bot protection (PerimeterX). Plain HTTP calls get a 403, so a real browser session is needed.

## Goals
- A web app Mike saves to his phone's home screen, with push notifications.
- Lists the store's clearance items with price, % off, stock count and aisle/bay where available,
  and how long each item has sat at its current price.
- Flags "penny watch" items (.03/.02 endings, long stalls) and items that vanish after .03.
- Adding a store = adding a store number to a config file.

## Non-goals
- Claiming an item IS a penny. We can only say "likely".
- Crowdsourcing or sharing with other users.
- Other retailers.

## Anti-goals
- Spammy notifications. Alert only on changes: new penny-watch items, price drops into .03/.02, vanished items.
- Hammering homedepot.com. A few scans a day, polite pacing.

## Approaches considered
- **A. GitHub Actions + web app on GitHub (picked).** Free, nothing to keep running. Risk: Home Depot blocks GitHub's servers.
- B. Scanner on Mike's computer. Least likely to be blocked, but only works while the computer is on.
- C. Paid Apify scraper as the data source. Reliable, but costs a few $/mo and needs an account. **Fallback if A gets blocked.**

## How it works
1. **Scanner** (Node + Playwright, run by GitHub Actions on a schedule, about every 4 hours, 6am-10pm Eastern):
   opens homedepot.com in headless Chromium, sets the store, and then from inside the page calls Home Depot's
   own product-search data endpoint to page through the store's clearance results across departments.
   Collects: item ID, name, image, link, current price, original price, clearance flag, store stock, aisle/bay.
2. **History**: `data/<store>/items.json` keeps every item's price history (date + price). Committed by the workflow.
3. **Scoring**: each item gets a stage from its price ending (.06/.04/.03/.02, per the community-known markdown
   pattern) and the number of days at that price. "Penny watch" = .03 or .02. "Hot" = .02, or .03 for 14+ days.
   "Vanished" = was penny-watch, now gone from the store's listing while stock was > 0.
4. **Notifications**: standard Web Push (works on iPhone and Android home-screen web apps). After each scan the
   workflow sends one summary push if anything new happened.
5. **Web app**: static page + service worker. Tabs: Penny watch / All clearance / Vanished. Search, sort and
   department filter. Each item links to its homedepot.com page. Reads the JSON the scanner commits.

## Open decision (Mike's)
The repo is private, and GitHub Pages on a private repo needs a paid GitHub plan. Options:
- make this repo public (data is public store prices anyway; nothing secret is stored in it), or
- host the web app on Cloudflare Pages (free, needs a Cloudflare account; the repo stays private).

## Left to the builder
- The exact Home Depot query and fields (discovered on the first live run; this container can't reach homedepot.com,
  so the first real test happens in GitHub Actions).
- Push subscription storage: the app shows a one-time code; Mike saves it as a GitHub secret (guided).
- Visual design details.
