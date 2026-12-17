# Hosting and setup

## Cloudflare Pages

| Setting | Value |
|---|---|
| Project name | `unemployment-watch` |
| Connected repo | `KianFloppa/unemployment-watch`, branch `main` |
| Framework preset | None |
| Build command | (empty) |
| Build output directory | `public` |
| URL | https://unemployment-watch-e7t.pages.dev (the plain name was taken on pages.dev) |

Every push to `main` (including the automatic data commits) deploys the site. `public/_headers` sets caching (data files are cached for 5 minutes only) and a strict Content Security Policy.

## GitHub Actions

- Workflow: `.github/workflows/update-data.yml`, every 3 hours at minute 17 (UTC).
- Needs **Settings > Actions > General > Workflow permissions: Read and write** (the workflow also asks for `contents: write` itself).
- No secrets are needed: all data sources are public and Cloudflare deploys from git.
- GitHub pauses scheduled workflows in a repo with no activity for 60 days. The data commits (OECD alone publishes monthly) keep it active; if it ever pauses, re-enable it under Actions.

## Manual check

Actions > Update data > Run workflow. The log lists every source with `ok` or `FAIL`.

## Custom domain (optional)

Cloudflare dashboard > Workers & Pages > unemployment-watch > Custom domains. Then update the canonical URL in `public/index.html`, `public/robots.txt` and `public/sitemap.xml`.
