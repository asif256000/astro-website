# Static Astro Portfolio

Source of [asifiqbal.xyz](https://asifiqbal.xyz): a statically generated portfolio built with **Astro**.

All content lives in a local SQLite database (`profile.db`) that is read at build time, so every page is pre-rendered HTML with no runtime API. The site was originally a dynamic FastAPI application and was ported to Astro for static deployment.

## Features
- **Pre-rendered from SQLite**: pages read `profile.db` through `better-sqlite3` at build time. A missing or broken database fails the production build instead of deploying an empty site.
- **Small amount of client-side JavaScript**: Astro's `ClientRouter` for page transitions, plus small scripts for the theme toggle, the hero typewriter and the photo gallery lightbox. No framework runtime.
- **Light/dark theme** that follows the system preference, with a manual override saved to `localStorage`.
- **Self-hosted fonts and optimised images** through Astro's Fonts API and `astro:assets`.
- **SEO and AI-crawler metadata** (canonical URLs, JSON-LD, `robots.txt`, `llms.txt`) generated from the same database as the pages.

## Local development
1. **Install dependencies**: `npm install`
2. **Start the dev server**: `npm run dev`
3. **Type-check**: `npm run check`
4. **Build the static site**: `npm run build` (output in `dist/`)

`profile.db` must be present at the project root. The dev server only warns if it is missing; a production build fails.

## Deployment
- Cloudflare Pages builds and deploys every push to `main`. A GitHub Action type-checks and builds the same commits.
- Response headers (caching, security) are set in `public/_headers`.
- In the Cloudflare dashboard, **Rocket Loader** and **Cloudflare Fonts** must stay **off**: both have broken this site before. See [docs/notes.md](docs/notes.md#cloudflare-gotchas-check-these-first-if-perfbehavior-regresses).

## Notes
Reasons behind the non-obvious decisions (font loading, hero image sizing, the blog embed, SEO, gallery image sizes, card ordering) are in [docs/notes.md](docs/notes.md).
