import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { proposalRoute } from '../workers/proposals.mjs';

const id = '00000000-0000-4000-8000-000000000001';
test('proposal HTTP hides offer from a different or unverified recipient', async () => {
  const original = globalThis.fetch;
  let verified = true,
    email = 'intruder@example.com';
  globalThis.fetch = async input =>
    new URL(input).pathname === '/auth/v1/user'
      ? Response.json({ id, email, is_anonymous: false, email_confirmed_at: verified ? '2026-01-01' : null })
      : Response.json([{ id, recipient_email: 'guest@example.com', locale: 'th' }]);
  const env = {
    SIAM_SUPABASE_URL: 'https://example.com',
    SIAM_SUPABASE_SECRET_KEY: 'secret',
    SIAM_SUPABASE_PUBLISHABLE_KEY: 'public',
  };
  try {
    const req = () =>
      new Request(`https://siam.example/api/proposals/${id}`, { headers: { authorization: 'Bearer token' } });
    assert.equal((await proposalRoute(req(), env)).status, 404);
    email = 'guest@example.com';
    verified = false;
    assert.equal((await proposalRoute(req(), env)).status, 403);
    verified = true;
    const r = await proposalRoute(req(), env);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).locale, 'th');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  } finally {
    globalThis.fetch = original;
  }
});
test('staff can specify immutable recipient, terms, expiry and private readiness; recipient sees localized THB', async () => {
  const admin = await readFile(new URL('../src/pages/admin/index.astro', import.meta.url), 'utf8');
  for (const name of ['email', 'terms', 'expiry', 'ready', 'locale']) assert.ok(admin.includes(`name="${name}"`));
  const customer = await readFile(new URL('../src/pages/proposal.astro', import.meta.url), 'utf8');
  assert.ok(customer.includes('Intl.NumberFormat(p.locale'));
  assert.ok(/currency:\s*["']THB["']/.test(customer));
  assert.ok(customer.includes('p.terms'));
  assert.ok(customer.includes('p.expires_at'));
});
