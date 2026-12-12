# Engineering notes

Rationale for a few non-obvious decisions in the codebase, kept here instead
of as long inline comments so the source stays skimmable. Source comments
should stay short and point back to a section here.

## Cloudflare gotchas (check these first if perf/behavior regresses)

This site is proxied through Cloudflare, and two of its automatic "Speed →
Optimization" features have silently fought against site behavior in the
past. If something in this doc stops working in production despite working
in a local build, check these before re-debugging the app code:

- **Rocket Loader** rewrites `<script type="module">` tags' `type`
  attribute, breaking Astro's `ClientRouter` - the `astro:page-load` event
  it dispatches (which the hero typewriter, dark-mode toggle, and blog
  iframe's `src` all wait on) stopped firing at all. Must stay **off** for
  this site (Speed → Optimization → Rocket Loader).
- **Cloudflare Fonts** self-hosts Google Fonts on Cloudflare's edge
  (`/cf-fonts/...`, fine) but **inlines the entire multi-language
  `@font-face` CSS directly into the HTML** as a blocking `<style>` tag -
  observed at 16KB / 61 rules (every Latin/Cyrillic/Greek/Vietnamese/etc.
  subset for every requested weight, though the site only ever renders
  Latin text), completely replacing the deferred `media="print"` `<link>`
  trick in `BaseLayout.astro`. It does correctly preserve whatever
  `display=` value the source URL requests, so that part of the font
  strategy below still works - but the inlining itself makes the CSS
  render-blocking on every page load, no matter what the source does.
  Needs the equivalent dashboard toggle turned off. (The site now
  self-hosts its fonts, see below, so there is nothing left for it to
  rewrite, but keep it off.)
- **Web Analytics (RUM beacon)** injects
  `static.cloudflareinsights.com/beacon.min.js`. It is the only source of
  PageSpeed's "efficient cache lifetimes" (1-day cache) and "legacy
  JavaScript" findings; nothing in the repo can fix those. Turn off automatic
  setup in the dashboard if the analytics aren't used.

## Font loading

Inter (body), JetBrains Mono (the big monospace headings) and Fira Code (small
labels) are configured with Astro's Fonts API in `astro.config.mjs`. At build
time Astro downloads the Latin woff2 files from Google and serves them from
`/_astro/fonts/` with hashed names; `<Font>` in `BaseLayout.astro` inlines the
`@font-face` rules and the preload links. CSS uses the variables
(`var(--font-inter)` etc.), never the family names, because the generated
family names are unique and include size-matched fallback faces.

Why: the earlier setup preloaded two hard-coded `fonts.gstatic.com` URLs. Google
rotated both files (`inter/v20` → `v21`, and a new JetBrains Mono file name),
so every page fetched two unused fonts at high priority, competing with the
hero photo, and then fetched the real ones. Self-hosting means preloads can't
go stale, the `/_astro/*` year-long cache rule covers the files, and there is
no third-party connection or `media="print"` stylesheet trick.

Preloads: each family resolves to a single variable woff2. Inter is preloaded
on every page; JetBrains Mono only on pages whose visible h1 uses it (home,
404). Don't filter the preload by `weight: 700`: Astro records the shared file
under the first weight (400), so that filter silently matches nothing.
`display: 'optional'` is kept from the old setup.

Do not go back to a render-blocking font stylesheet; see below.

**Fonts turned out to be unrelated to the site's CLS problem** - noted here
because it took three separate deploys to actually establish that, in case
the same red herring shows up again. `font-display` only governs behavior
*after* a `@font-face` is registered, so the theory was that deferring the
stylesheet (no `@font-face` yet at first paint) forced a swap+reflow once
it did load, regardless of `display` value. Ruled out by elimination, each
verified against a real PageSpeed mobile run (Slow 4G) - not local builds,
which never showed the shift at all: preload alone (CLS unchanged),
`swap`→`optional` (unchanged), and finally making the stylesheet fully
render-blocking so `@font-face` registers before first paint (still
unchanged - and cost ~1500ms of render-blocking time under throttling for
nothing, reverted). The actual cause, found on the fourth attempt, was
`Hero.astro`'s image loading `loading="lazy"` by Astro's `<Picture>`
default despite being permanently above the fold - see below (and the
second half of that story, the unsized `<picture>`).

## Hero image loading (`Hero.astro`)

`<Picture loading="eager" fetchpriority="high" .../>` - both attributes are
required. Astro's `<Picture>`/`<Image>` components default `loading` to
`"lazy"` when not specified, which silently fought the `fetchpriority="high"`
that was already set: an always-visible-on-load hero image was being
lazy-loaded. This was the actual cause of the site's persistent mobile CLS
(~0.3, entirely attributed to the hero block by Lighthouse) - not the font
loading strategy above, despite that being the obvious/documented suspect
and the thing four separate rounds of fixes targeted first.

**`loading="eager"` only hid the shift; the real fix is sizing the
`<picture>`.** By December mobile CLS was back at 0.31. On mobile the wrapper is
a centred flex container, and Astro's `<picture>` inside it had no width, so
the img's `width: 100%` resolved against an unsized flex item: about 20px wide
until the photo loaded, then 340px, pushing the text down. Eager loading made
the photo usually arrive before first paint, which is why CLS was 0 on some
runs and 0.31 on others. `.hero-image-wrapper :global(picture)` now has
`display: block; width: min(340px, 100%); aspect-ratio: 1`, so the box has its
final size before any image bytes arrive. Desktop is unaffected (the float
wrapper is 320px, so the picture resolves to 320px as before).

The source photo was downscaled from a 5.4MB 2394px PNG to a 1400px JPEG
(`src/assets/image.jpg`); the largest rendition is the 1200px social card.

## Blog iframe (`BlogEmbed.astro`)

The blog is a separately-hosted, cross-origin static site embedded via
iframe on the Resume & Blog page, theme-synced to this site's dark/light
toggle via a `?theme=` query param.

Two things require a matching listener on the **blog's own** side (it's a
different codebase/host) - without them the corresponding feature silently
no-ops:

1. **Back/forward buttons** - cross-origin means `contentWindow.history` is
   unreachable, so the buttons `postMessage({type:'blog-nav', action})`
   into the frame. The blog must listen for this and navigate itself. Do
   **not** implement that listener with `history.back()/forward()` - an
   iframe has no isolated history stack, it's part of the tab's single
   joint session history, so once the iframe's own entries run out a
   further `back()` call falls through and starts navigating the *outer*
   site backward (confirmed live). Track the blog's own visited-page stack
   in `sessionStorage` instead and navigate via `location.assign`, never
   touching real browser history:

   ```js
   (function () {
     const KEY = 'blog-nav-stack';
     const read = () => JSON.parse(sessionStorage.getItem(KEY) || '{"stack":[],"ptr":-1}');
     const write = (s) => sessionStorage.setItem(KEY, JSON.stringify(s));
     const here = location.pathname + location.search;

     let { stack, ptr } = read();
     if (stack[ptr] !== here) {
       stack = stack.slice(0, ptr + 1).concat(here); // drop any stale "forward" branch
       ptr = stack.length - 1;
       write({ stack, ptr });
     }

     window.addEventListener('message', (event) => {
       const allowed = ['https://asifiqbal.xyz', 'http://localhost:4321'];
       if (!allowed.includes(event.origin)) return;
       if (event.data?.type !== 'blog-nav') return;

       let { stack, ptr } = read();
       if (event.data.action === 'back' && ptr > 0) ptr--;
       else if (event.data.action === 'forward' && ptr < stack.length - 1) ptr++;
       else return; // at the edge of our own stack - no-op, never fall through

       write({ stack, ptr });
       location.assign(stack[ptr]);
     });
   })();
   ```

2. **Reporting current location back to the parent** - the parent has no
   way to know where the iframe navigated to on its own (regular link
   clicks, or the back/forward listener above), since `<iframe src>` only
   ever reflects what the parent last set it to. Without this, every theme
   toggle resets the embed back to the blog's homepage instead of staying
   on the current page. The blog should post its path on every real page
   load:

   ```js
   (function () {
     if (window.parent === window) return; // not framed, nothing to report
     const url = new URL(location.href);
     url.searchParams.delete('theme'); // parent manages this param itself
     window.parent.postMessage(
       { type: 'blog-nav-state', path: url.pathname + url.search },
       '*' // payload is just our own path - not sensitive enough to need a fixed target origin
     );
   })();
   ```

Both confirmed implemented and working end-to-end as of 2026-09-03.

## SEO & AI-crawler surface (`utils/seo.ts`, `pages/*.txt.ts`)

All head metadata, titles, descriptions and structured data come from one
module: `src/utils/seo.ts`. Page templates no longer pass a `title` - they
pass `current_page`, which keys into `PAGE_META`. To reword a title or
description, edit that map and nothing else.

Facts are read from `profile.db` wherever the DB models them, so the JSON-LD,
`/llms.txt` and `/llms-full.txt` cannot drift from what the pages render. Only
things the DB does not model live as constants in `seo.ts`: `ROLE`,
`RESEARCH_AREAS`, `SCHOLAR_URL`, `ORCID_URL`.

### Canonical URLs are built from `site`, never from the request host

`getPageSeo()` composes the canonical as `Astro.site.origin + pathname`. This is
deliberate and load-bearing: the same build is served from both `asifiqbal.xyz`
and the Cloudflare Pages project's `*.pages.dev` subdomain, which cannot be
deleted without deleting the project (and the custom domain attached to it).
Because the canonical is hostname-independent, the `.pages.dev` twin tells
search engines that `asifiqbal.xyz` is authoritative instead of competing with
it for the same content. Cloudflare Rules can't fix this - `pages.dev` is not a
zone you own - so the canonical tag is the only lever.

### Schema.org choices worth not "fixing" later

- One `@graph` per page with stable `@id`s, so every page references the same
  `#person` node rather than declaring a new identity each time.
- `worksFor` is emitted **only** for roles with no end date (or one in the
  future). schema.org treats it as the current employer; listing the full
  history (down to a 2018 internship) misrepresents it. Past roles are conveyed
  by `/experience_education` and `/llms-full.txt`.
- `alumniOf` de-duplicates by institution - the PhD and MS rows are both
  Virginia Tech and would otherwise read as two organisations.
- `telephone` is intentionally omitted. The number is already a `tel:` link on
  `/overview`; there's no reason to also hand it to bulk scrapers in structured
  form. Add it only if inbound recruiter calls are wanted.
- `/404` is the one page with `noindex, follow`.

### Every page needs exactly one h1

Five of seven pages had none (they opened at `h2`), because this design signals
page identity through the navbar rather than a visible page title. `BaseLayout`
now injects `<h1 class="sr-only">` from `PAGE_META[...].heading`. Pages that
render their own h1 - `index.astro` via `Hero`, and `404.astro` - pass
`has_own_h1`. The default is the safe one, so a new page gets a correct heading
for free. `.sr-only` is clip-based, not `display:none`, so it stays in the
accessibility tree.

### robots.txt / llms.txt are endpoints, not static files

`public/robots.txt` and `public/llms.txt` were deleted in favour of
`src/pages/robots.txt.ts`, `llms.txt.ts` and `llms-full.txt.ts`. The static
`llms.txt` had already drifted - it still advertised an embedded resume on the
home page months after that was removed. Generating them means the sitemap URL
and every page description are derived from the same source as the pages.

`robots.txt` names the AI crawlers explicitly (GPTBot, ClaudeBot, PerplexityBot,
Google-Extended, CCBot, Applebot-Extended, …) and allows them. That is an
on-the-record choice for a portfolio that exists to be found and cited, not an
accident of the `*` wildcard. To opt out of AI training while staying in search
results, move an agent out of `AI_AGENTS` into a `Disallow` block.

### Sitemap URLs

Astro's directory build emits trailing-slash URLs (`/overview/`) and Cloudflare
Pages 308-redirects the slash-free form to them, so the sitemap keeps the URLs
exactly as generated; they match the canonical tags. `/404` is filtered out.
There is no `lastmod`: a build timestamp on every page carries no information,
and search engines learn to ignore unreliable `lastmod` values.

## Hobby gallery image sizes (`awards_interests.astro`)

`getImage()` with no `width` emits the source at its **full resolution**. That is
how this page ended up serving 3MB+ webp files (4032px wide) into masonry tiles
displayed at 160-200px, and shipping 29MB of images on one page load.

Two renditions are now generated per photo:

- `THUMB_WIDTH = 600` for the grid tile. Columns are 160-200px, so 600 covers 3x
  DPR with headroom.
- `FULL_WIDTH = 2560` for the lightbox, which caps at `min(92vw, 960px)`. That
  matches the downscaled source cap, so the lightbox serves the highest
  resolution the repo holds.

The tile `<img>` uses `item.src` (thumb); the lightbox reads `item.full`. GIFs and
videos carry `full === src` so every gallery item has the same shape and the
lightbox needs no type narrowing. Initial page load dropped from ~29MB to 1.29MB,
and tiles are lazy-loaded on top of that.

Source files were also downscaled: the originals were full camera resolution (up
to 5712x4284, 24MB PNGs, 264MB total) which Astro copied into `dist/` as
unreferenced dead weight. They are now max 2560px JPEG q88, about 16.5MB total.
Full-resolution originals are backed up outside the repo. Note that `.git` still
contains the original PNG blobs in its history, so a fresh clone still pays for
them; only a history rewrite would reclaim that.

### Videos

Gallery videos must be H.264 `.mp4` (or `.webm`): `.mov` playback in Firefox
depends on the codec inside, so the glob no longer picks `.mov` up. Encode at
gallery size and a modest bitrate; the table-tennis clip went from a 7.3MB
`.mov` to a 1.6MB `.mp4` (720p, 1.6 Mbps, no audio track, since tiles play
muted). A poster frame goes in `hobbies/posters/<same name>.jpg`; it is shown
before playback and gives the tile its aspect ratio before the video's
metadata loads.

### EXIF orientation: `.rotate()` is mandatory when stripping metadata

The first downscale pass stripped EXIF (no `.withMetadata()`) but did not call
`.rotate()`. Those two choices are only safe together if the source has no
orientation tag.

Six of the 24 originals were shot on a phone and stored sideways with an EXIF
orientation tag telling the renderer to turn them:

| photo | EXIF | stored | correct |
|---|---|---|---|
| Burrus VT | 6 (rot 90cw) | 4032x3024 | portrait |
| Cayman Islands | 6 | 4032x3024 | portrait |
| Miami Jetski | 6 | 4032x3024 | portrait |
| Miami Stormy Sunset | 6 | 4032x3024 | portrait |
| Winston-Salem Church | 6 | 5712x4284 | portrait |
| Fall Trail | 3 (rot 180) | 4032x3024 | landscape, upside down |

Dropping the tag without rotating the pixels left browsers rendering the stored
orientation, so five appeared rotated 90 degrees and Fall Trail upside down.
It also broke the masonry tiles, because `aspect-ratio` is derived from the
file's stored width/height, which was the un-rotated ratio.

Fix: `sharp(src).rotate()` with no argument applies the EXIF orientation to the
pixel data and clears the tag, so the result is correct whether or not metadata
survives. Pair it with `.resize({ width: MAX, height: MAX, fit: 'inside' })`
rather than branching on which axis is longer - after rotation the long axis may
have swapped, and `fit: 'inside'` constrains whichever one it is.

Verification that actually catches this: compare each output's aspect ratio
against the original *with* `.rotate()` applied, and assert no residual
orientation tag. Checking dimensions against the raw original passes while the
image is visibly wrong.

## Skills duplicates (`profile.db`, `overview.astro`)

The `skills` table had four duplicated names, which rendered the same badge
twice in the `/overview` grid:

- `Git`, `Postman`, `Jupyter Notebook` were exact copies (same skill,
  subcategory and proficiency, different ids), so each appeared twice inside
  Tools.
- `Supervisor` was filed under **both** Frameworks and Tools, so it appeared
  once in each. It is a process-control daemon, so Tools is the right home,
  next to Docker, Kubernetes, Terraform and Jenkins.

Fixed on both sides, deliberately:

1. The duplicate rows are gone. Lowest id kept for the exact copies; the Tools
   row kept for Supervisor.
2. The `/overview` query now returns one row per skill name, so a future
   duplicate cannot render twice even if it gets into the table:

   ```sql
   SELECT skill, subcategory, proficiency FROM skills s
   WHERE fk_user = ? AND id = (SELECT MIN(id) FROM skills t WHERE t.skill = s.skill)
   ```

   `index.astro` already deduped via `GROUP BY skill` and `utils/seo.ts` via
   `SELECT DISTINCT`, so `/overview` was the only query without a guard. That
   is why the duplicates were visible on the skills grid but not in the home
   page highlight box or the JSON-LD `knowsAbout` list.

Note `getData()` binds exactly one parameter, so a dedupe written as
`id IN (SELECT MIN(id) ... WHERE fk_user = ?)` with a second placeholder would
fail. The correlated subquery above keeps it to a single `?`.

Verification: badge count on `/overview` should equal
`SELECT count(DISTINCT skill) FROM skills` (75 at the time of writing).

## Card grid balancing (`utils/balance.ts`, `projects_certificates.astro`)

The Projects and Certifications grids are two columns, and a grid row is as
tall as its taller card, so a short card beside a long one was mostly blank.
`balanceRows()` keeps the recency order as a baseline but lets each card move
at most two places, choosing (by exhaustive search, at build time) the order
whose rows pair cards of similar estimated height. Heights are estimated from
title and description length with rough desktop metrics; they only need to be
right relative to each other. Moving a card costs a small penalty, so a card
only moves when it noticeably evens out a row.

Baseline order: projects use table order (`ORDER BY id`; there is no date
column, so ids are the curated order); certifications sort by
`achievement_date` newest first, undated last.

## Build fails on a broken `profile.db`

`getData()` used to swallow "can't open" and "query failed" errors and return
empty results, so a missing or broken DB would have deployed a blank site with
a green build. Production builds (and any run with `CI` set) now throw;
`astro dev` still only warns.
