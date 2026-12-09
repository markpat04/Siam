import { DEPOSIT_QUOTES_PATH, depositQuote } from '../src/lib/deposit.mjs';
import { checkoutInput, ready, reconcileBooking, rpc } from './checkout.mjs';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const code = /^[A-Za-z0-9-]{1,60}$/;

let cached;
/** The iTravels catalog deployed with this Worker version. Never a price sent by the browser. */
export async function depositCatalog(env) {
  if (cached) return cached;
  const response = await env.ASSETS.fetch(new Request(new URL(DEPOSIT_QUOTES_PATH, 'https://assets.invalid')));
  if (!response.ok) throw new Error('Deposit catalog unavailable');
  const catalog = await response.json();
  if (!catalog?.tours || !Number.isFinite(catalog.percent)) throw new Error('Deposit catalog invalid');
  cached = catalog;
  return catalog;
}

/** Validates a deposit request against the catalog and returns the booking snapshot, or null. */
export function depositSelection(catalog, input, email, today) {
  if (
    !code.test(input.tour ?? '') ||
    !code.test(input.period ?? '') ||
    !uuid.test(input.request_key ?? '') ||
    (input.locale !== undefined && !['en', 'th'].includes(input.locale)) ||
    !Number.isInteger(input.travellers)
  )
    return null;
  const tour = Object.hasOwn(catalog.tours, input.tour) ? catalog.tours[input.tour] : null;
  const period = tour && Object.hasOwn(tour.periods, input.period) ? tour.periods[input.period] : null;
  const quote = period && depositQuote(period, input.travellers, catalog.percent, today);
  if (!quote) return null;
  const locale = input.locale ?? 'th';
  return {
    locale,
    amount: quote.deposit_satang,
    snapshot: {
      tour_slug: `itravels-${input.tour.toLowerCase()}`,
      tour: { th: { title: tour.name }, en: { title: tour.name } },
      travel_date: period.start,
      customer_email: email.trim().toLowerCase(),
      deposit: {
        supplier: 'itravels',
        tour_code: input.tour,
        period_code: input.period,
        start: period.start,
        end: period.end,
        travellers: input.travellers,
        adult_satang: Math.round(period.adultPrice * 100),
        percent: catalog.percent,
        confirm_hours: catalog.confirm_hours,
        ...quote,
      },
    },
  };
}

async function customer(request, env) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return { status: 401 };
  const auth = await fetch(new URL('/auth/v1/user', env.SIAM_SUPABASE_URL), {
    headers: { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization },
  });
  if (!auth.ok) return { status: 401 };
  const user = await auth.json();
  if (
    !user ||
    typeof user.id !== 'string' ||
    !uuid.test(user.id) ||
    user.is_anonymous !== false ||
    typeof user.email !== 'string' ||
    !user.email.trim() ||
    typeof user.email_confirmed_at !== 'string' ||
    !Number.isFinite(Date.parse(user.email_confirmed_at))
  )
    return { status: 403 };
  return { user };
}

export async function depositRoute(request, env) {
  if (new URL(request.url).pathname !== '/api/itravels/deposit') return null;
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
  if (!ready(env)) return Response.json({ error: 'Booking temporarily unavailable' }, { status: 503, headers });
  try {
    const { user, status } = await customer(request, env);
    if (status) return new Response(null, { status, headers });
    const parsed = await checkoutInput(request);
    if (parsed.status) return new Response(null, { status: parsed.status, headers });
    const selection = depositSelection(await depositCatalog(env), parsed.input, user.email);
    if (!selection) return new Response(null, { status: 409, headers });
    if ((await rpc(env, 'allow_checkout_attempt', { p_customer: user.id })) !== true)
      return new Response(null, { status: 429, headers: { ...headers, 'Retry-After': '60' } });
    const b = await rpc(env, 'hold_itravels_deposit', {
      p_customer: user.id,
      p_key: parsed.input.request_key,
      p_adults: parsed.input.travellers,
      p_locale: selection.locale,
      p_amount: selection.amount,
      p_snapshot: selection.snapshot,
    });
    const s = await reconcileBooking(env, b);
    return Response.json(
      {
        booking_id: b.id,
        url: s.status === 'open' && Date.parse(b.hold_until) > Date.now() ? s.url : null,
        hold_until: b.hold_until,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { error: 'Deposit checkout could not complete. Retry the same request; your booking is preserved.' },
      { status: 503, headers },
    );
  }
}
