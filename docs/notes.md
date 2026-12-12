# Engineering notes

Lessons learned while building this site that the code itself doesn't show:
mostly things that failed, or failed silently, before the current approach.

## Cloudflare settings

The site is proxied through Cloudflare. Some automatic dashboard features
rewrite the HTML at the edge, so production can behave differently from a
local build of the same commit.

- **Rocket Loader** rewrote the `type` of `<script type="module">` tags. That
  broke Astro's `ClientRouter`: `astro:page-load` never fired, so the hero
  typewriter, the dark-mode toggle and the blog iframe's `src` were all dead
  in production only. It is turned off.
- **Cloudflare Fonts** replaced the old deferred Google Fonts stylesheet with
  16 KB of inlined, render-blocking `@font-face` CSS (every language subset of
  every weight, for a Latin-only site). It is turned off. The site now
  self-hosts its fonts, so there is nothing left for it to rewrite.
- **Web Analytics** injects `static.cloudflareinsights.com/beacon.min.js`. It
  is the only source of PageSpeed's "efficient cache lifetimes" and "legacy
  JavaScript" findings; no change in the repo affects them.

## Mobile layout shift

Mobile CLS sat around 0.3, attributed entirely to the hero block, and took
five attempts to fix.

1. **Fonts, three times, no effect.** The theory was that a deferred font
   stylesheet caused a swap reflow. Preloading the font files, switching
   `display=swap` to `optional`, and finally making the stylesheet fully
   render-blocking all left CLS unchanged; the last one also added ~1.5 s of
   blocking time under throttling. Fonts were never the cause.
2. **Lazy-loaded hero photo, partial fix.** Astro's `<Picture>` and `<Image>`
   default to `loading="lazy"` even when `fetchpriority="high"` is set, so the
   always-visible hero photo was being lazy-loaded. `loading="eager"` brought
   CLS to 0 on some runs, but it came back to 0.31 later.
3. **Unsized `<picture>`, the real cause.** On mobile the photo sits in a
   centred flex container. Astro's `<picture>` wrapper had no width, so the
   img's `width: 100%` resolved against an unsized flex item: about 20px wide
   until the photo loaded, then 340px, pushing all the text down. Eager
   loading only made the photo usually arrive before first paint, which is
   why results varied between runs. Giving the `<picture>` its own width and
   aspect ratio fixed it whether or not the photo has loaded. Desktop never
   had the problem because its wrapper has a fixed width.

Local builds never showed the shift; only real PageSpeed mobile runs (Slow 4G)
did. The `width`/`height` attributes on the img didn't help, because CSS
overrode them.

## Fonts

- Hard-coded preloads of `fonts.gstatic.com` URLs went stale without any
  error: Google renamed both files, so every page downloaded two unused fonts
  at high priority, then the real ones. Self-hosting through Astro's Fonts API
  generates the preload URLs at build time instead.
- Each family resolves to one variable woff2 file, but Astro records the
  preload under the first weight only (400). A preload filtered to
  `weight: 700` therefore matched nothing and silently emitted no preload.
- The generated `font-family` names are unique (with size-matched fallback
  faces), so CSS refers to the `--font-*` variables, not the family names.

## Blog embed

The blog is a separate, cross-origin site shown in an iframe. Two features
need matching code on the blog's side, and without it they fail silently:

- **Back/forward buttons.** The parent can't touch a cross-origin iframe's
  history, so it posts a `blog-nav` message and the blog navigates itself.
  Using `history.back()` there was a mistake: an iframe has no history of its
  own, it shares the tab's, so once the blog's entries ran out, "back" started
  navigating the outer site. The blog now keeps its own page stack in
  `sessionStorage` and navigates with `location.assign`.
- **Current page.** `<iframe src>` only reflects what the parent last set, so
  the parent can't know where the reader has clicked to. Without the blog
  posting its path back (`blog-nav-state`) on every load, each theme toggle
  reset the embed to the blog's home page.

## EXIF orientation

The first downscale of the gallery photos stripped metadata without rotating
the pixels. Six phone photos were stored sideways with an EXIF orientation tag
(five rotated 90°, one upside down), so they rendered sideways, and their
masonry tiles had the wrong aspect ratio because it comes from the stored
width and height.

`sharp(src).rotate()` with no argument applies the orientation to the pixels
and clears the tag, so it is correct whether or not metadata survives. With
`.resize({ width: MAX, height: MAX, fit: 'inside' })` there's no need to know
which axis is longer after rotation. Comparing output dimensions with the raw
original doesn't catch this mistake; comparing with the rotated original does.

## Gallery media

- `getImage()` with no `width` emits the source at full resolution, which is
  how one page once shipped 29 MB of images into 200px tiles.
- The full-resolution photo originals are still in git history, so a fresh
  clone downloads them even though the working tree only has downscaled
  copies.
- `.mov` playback in Firefox depends on the codec inside, so gallery videos
  are H.264 `.mp4`. Re-encoding the one clip at gallery size took it from
  7.3 MB to 1.6 MB.

## Duplicate skills

The `skills` table once held exact duplicate rows (and one skill filed under
two categories), so badges rendered twice on `/overview` but not on the home
page or in the JSON-LD, whose queries already deduplicated. All three queries
now deduplicate.

`getData()` binds exactly one `?` parameter (the user id). A dedupe written
as `id IN (SELECT MIN(id) ... WHERE fk_user = ?)` needs a second one and
fails; the correlated subquery in `overview.astro` keeps it to one.
