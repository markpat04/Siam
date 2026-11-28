import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.SIAM_SITE_URL ?? 'http://localhost:8787',
  trailingSlash: 'always',
});
