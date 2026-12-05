import { writeFile } from "node:fs/promises";

const names = [
  "SIAM_SUPABASE_URL",
  "SIAM_SUPABASE_PUBLISHABLE_KEY",
  "SIAM_RELEASE_TOKEN",
  "SIAM_RELEASE_REF",
];
const pairs = names.map((name) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing Worker setting ${name}.`);
  return [name, value];
});
for (const name of [
  "SIAM_SUPABASE_SECRET_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "SIAM_EMAIL_PROVIDER",
  "SIAM_EMAIL_FROM",
  "SIAM_EMAIL_API_KEY",
]) {
  if (process.env[name]) pairs.push([name, process.env[name]]);
}
if (process.env.SIAM_SITE_URL)
  pairs.push(["SIAM_PUBLIC_ORIGIN", new URL(process.env.SIAM_SITE_URL).origin]);
await writeFile(process.argv[2], JSON.stringify(Object.fromEntries(pairs)), {
  mode: 0o600,
});
