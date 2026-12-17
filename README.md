# Unemployment Watch

Live unemployment rates of the 20 largest economies (the 19 G20 member countries plus Spain), taken straight from official statistics and updated as soon as new figures are published.

**Live site:** https://unemployment-watch-e7t.pages.dev

## What it does

- **Latest:** animated ranking of all 20 countries with the newest figure, change against a year earlier, a 3-year sparkline and a ring showing how close the next release is.
- **Time machine:** scrub or play 2000 to today; the bars race into their ranks year by year (IMF annual data, the same method for every country).
- **Country details:** tap a country for its full history chart (monthly or quarterly), the long view since 2000 with IMF forecasts, and a comparison with the OECD average.
- **Forecast to 2031:** the official IMF forecast plus a scenario explorer (AI and robots, global heating) that shows the extra people out of work per country.
- **Fresh releases / Coming up next:** which figures came out recently and which are expected soon.
- An open page re-checks for new data every 10 minutes and highlights a country when its new figure arrives.

## How the updating works

```
GitHub Actions (every 3 h) -> scripts/fetch-data.mjs -> public/data/*.json -> git commit -> Cloudflare Pages redeploys
```

1. `.github/workflows/update-data.yml` runs every 3 hours (and can be started by hand under **Actions > Update data > Run workflow**).
2. `scripts/fetch-data.mjs` asks every source for its newest figures and picks, for each country, the series with the most recent data.
3. Only when a figure actually changed is a commit made, so the git history doubles as a release log.
4. Cloudflare Pages is connected to this repo and deploys every push to `main`.

If a source is down, the last good figures are kept, so a failed check never makes the site worse.

Details on every source, country and definition: [docs/DATA.md](docs/DATA.md).
Forecast and AI / robots / heating scenarios: [docs/FORECAST.md](docs/FORECAST.md).
Hosting and setup: [docs/DEPLOY.md](docs/DEPLOY.md).

## Project layout

| Path | What it is |
|---|---|
| `public/` | The whole website (static, no build step). This is the Cloudflare Pages output folder. |
| `public/data/unemployment.json` | Generated data the site reads. Do not edit by hand. |
| `public/data/updates.json` | Log of new figures as they were detected. |
| `public/assets/` | `app.js` (all site logic) and `style.css`. |
| `public/shared/` | The shared KianFloppa footer (same as on the other sites). |
| `public/flags/` | Country flags as SVG images (from flag-icons, MIT licence). |
| `scripts/fetch-data.mjs` | The data updater (Node 22, no dependencies). |
| `.github/workflows/update-data.yml` | The schedule. |

## Run it locally

```
node scripts/fetch-data.mjs      # refresh the data
cd public && python -m http.server 8000
```

Then open http://localhost:8000.

## Credits

Data: OECD, ILO (ILOSTAT), IMF World Economic Outlook, IBGE (Brazil), INDEC (Argentina).
Flags: [flag-icons](https://github.com/lipis/flag-icons) (MIT). Fonts: Space Grotesk and Inter (SIL Open Font License).
