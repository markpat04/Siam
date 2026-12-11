import { cp } from 'node:fs/promises';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.SIAM_SITE_URL ?? 'http://localhost:8787',
  build: { format: 'preserve' },
  // iTravels catalogue photos are resized at build time (src/lib/remote-image.ts).
  image: {
    remotePatterns: [
      { protocol: 'https', hostname: 'itravels.center' },
      { protocol: 'https', hostname: '**.itravels.center' },
    ],
  },
  integrations: [
    {
      name: 'siamburi-v5-assets',
      hooks: {
        'astro:build:done': ({ dir }) =>
          // Template photos are served as resized AVIF from /_astro (SiamburiV5.astro), so the source JPG/PNG files stay out of the deploy.
          cp(new URL('./siamburi-v5/assets/', import.meta.url), new URL('./assets/', dir), {
            recursive: true,
            filter: source => !/[\\/]img[\\/][^\\/]+\.(?:jpe?g|png)$/i.test(source),
          }),
      },
    },
  ],
});
