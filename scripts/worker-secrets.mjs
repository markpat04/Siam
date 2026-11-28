import { writeFile } from 'node:fs/promises';

const names = [
  'SIAM_SUPABASE_URL', 'SIAM_SUPABASE_PUBLISHABLE_KEY', 'SIAM_RELEASE_TOKEN', 'SIAM_RELEASE_REF',
];
const pairs = names.map(name => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing Worker setting ${name}.`);
  return [name, value];
});
await writeFile(process.argv[2], JSON.stringify(Object.fromEntries(pairs)), { mode: 0o600 });
