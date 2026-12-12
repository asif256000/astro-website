import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Fonts are downloaded from Google at build time and served from /_astro/
// with hashed names, so preloads can't go stale and the year-long /_astro/*
// cache rule covers them. `display: 'optional'` keeps the behaviour the site
// already had; see docs/notes.md#font-loading.
const fontDefaults = {
  provider: fontProviders.google(),
  styles: /** @type {['normal']} */ (['normal']),
  subsets: /** @type {['latin']} */ (['latin']),
  display: /** @type {'optional'} */ ('optional'),
};

// https://astro.build/config
export default defineConfig({
  site: 'https://asifiqbal.xyz',
  outDir: 'dist',
  build: {
    // Every page's CSS is small (a few KiB), so put it directly into the HTML
    // rather than costing a render-blocking request before first paint.
    inlineStylesheets: 'always',
  },
  fonts: [
    {
      ...fontDefaults,
      name: 'Inter',
      cssVariable: '--font-inter',
      weights: ['400 800'],
      fallbacks: ['sans-serif'],
    },
    {
      ...fontDefaults,
      name: 'JetBrains Mono',
      cssVariable: '--font-jetbrains-mono',
      weights: [400, 700],
      fallbacks: ['Courier New', 'monospace'],
    },
    {
      ...fontDefaults,
      name: 'Fira Code',
      cssVariable: '--font-fira-code',
      weights: [400, 500],
      fallbacks: ['monospace'],
    },
  ],
  integrations: [
    sitemap({
      // /404 must not advertise itself for indexing.
      filter: (page) => !page.includes('/404'),
      changefreq: 'monthly',
      // No `lastmod`: stamping every page with the build time on every build
      // tells search engines nothing, and they learn to ignore it.
      // Astro's directory build emits trailing-slash URLs, and Cloudflare Pages
      // 308-redirects the slash-free form to them, so these URLs are left
      // exactly as generated - they already match the canonical tags.
      serialize(item) {
        // Home is the entry point; the rest are equal siblings.
        item.priority = item.url === 'https://asifiqbal.xyz/' ? 1.0 : 0.8;
        return item;
      },
    }),
  ],
});
