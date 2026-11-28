import { writeFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { releasedTours } from '../src/lib/tours.mjs';

const { SIAM_SUPABASE_URL, SIAM_SUPABASE_SECRET_KEY, SIAM_TOURS_FILE } = process.env;
if (!SIAM_SUPABASE_URL || !SIAM_SUPABASE_SECRET_KEY || !SIAM_TOURS_FILE) {
  throw new Error('Configure SIAM_SUPABASE_URL, SIAM_SUPABASE_SECRET_KEY and SIAM_TOURS_FILE.');
}
const client = createClient(SIAM_SUPABASE_URL, SIAM_SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data, error } = await client.rpc('tour_publication_snapshot');
if (error) throw new Error(`Could not export the publication snapshot (${error.code}).`);
await writeFile(SIAM_TOURS_FILE, JSON.stringify(releasedTours.parse(data), null, 2));
