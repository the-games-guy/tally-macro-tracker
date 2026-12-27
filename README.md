# Tally: personal macro coach

A phone web app for logging food and weight. Your calorie and macro targets adapt every week.

## How it works
- **Starting targets** come from the Mifflin-St Jeor formula × your activity level, plus your goal and pace.
- **Trend weight** smooths out daily scale swings. Weigh in most mornings.
- **Weekly check-in**: compares the last 3 weeks of intake with how your weight moved, to estimate how much you actually burn. Targets move gradually: at most ±250 kcal of expenditure per week, weighted by how complete your data is.
- **Weekly balancing**: if you eat over or under on one day, the remaining days of the week shift (capped at ±15%) so the weekly total stays on plan. Protein stays fixed; only carbs and fat move.
- Days marked "not fully logged" are left out of the maths.

## Install on a phone
1. Host the folder on any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages).
2. Open the URL on the phone:
   - **iPhone (Safari)**: Share → Add to Home Screen.
   - **Android (Chrome)**: menu → Install app.
3. Your wife opens the same URL on her phone and creates her own profile. Data is stored per phone, in that browser only.
   You can also run several profiles on one phone (Profile → Add another person).

## Backups
Profile → Export backup saves a JSON file. Import merges it back in, which is also how you move to a new phone.

## Files
- `index.html`: the whole app (no build step, no dependencies)
- `sw.js`: offline caching
- `manifest.webmanifest`, `icons/`: home-screen install

Food search uses the free [Open Food Facts](https://openfoodfacts.org) database. Barcode scanning uses the camera on Android Chrome. On iPhone, type the barcode digits into search instead.

## Recipe import
`worker/` is a small Cloudflare Worker that reads the recipe data a page publishes and returns the title, servings, ingredients and per-serving nutrition. It only answers requests from this app's address and stores nothing.

It runs at the address in `RECIPE_API` in `index.html`. After changing it, redeploy with `npx wrangler deploy` from the `worker` folder; pushing to GitHub does not update it.
