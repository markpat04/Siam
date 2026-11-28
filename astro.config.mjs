import { copyFile, cp, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { defineConfig } from 'astro/config';

const storefront = fileURLToPath(new URL('./siamburi-v5/', import.meta.url));

export default defineConfig({
  site: process.env.SIAM_SITE_URL ?? 'http://localhost:8787',
  trailingSlash: 'always',
  integrations: [{
    name: 'siamburi-v5',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const output = fileURLToPath(dir);
        const pages = (await readdir(storefront)).filter(name => name.endsWith('.html'));
        await Promise.all([
          ...pages.map(name => copyFile(join(storefront, name), join(output, name))),
          cp(join(storefront, 'assets'), join(output, 'assets'), { recursive: true }),
        ]);
      },
    },
  }],
});
