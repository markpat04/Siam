import { readFileSync } from 'node:fs';
import { releasedTours } from './tours.mjs';

export const publishedTours = releasedTours.parse(
  process.env.SIAM_TOURS_FILE ? JSON.parse(readFileSync(process.env.SIAM_TOURS_FILE, 'utf8')) : [],
);

export const release = process.env.SIAM_RELEASE_ID ?? 'local';
export const siteUrl = process.env.SIAM_SITE_URL ?? 'http://localhost:8787';
