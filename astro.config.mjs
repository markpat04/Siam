import { cp } from 'node:fs/promises';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.SIAM_SITE_URL ?? 'http://localhost:8787',
  build: { format: 'preserve' },
  // iTravels catalogue photos are resized at build time (src/lib/remote-image.ts).
  image: { remotePatterns: [{ protocol: 'https', hostname: 'itravels.center' }, { protocol: 'https', hostname: '**.itravels.center' }] },
  integrations: [{
    name: 'siamburi-v5-assets',
    hooks: {
      'astro:build:done': ({ dir }) =>
        cp(new URL('./siamburi-v5/assets/', import.meta.url), new URL('./assets/', dir), { recursive: true }),
    },
  }],
});
