// First: zod decides whether to compile parsers with Function() when tours.mjs builds its schemas.
import './zod-jitless.mjs';
import { createClient } from '@supabase/supabase-js';
import { imageUrl, localeSchema, tourContent, tourFields, tourSlug } from './tours.mjs';

const element = id => document.getElementById(id);
const signIn = element('signin');
const verify = element('verify');
const signOut = element('signout');
const status = element('status');
const workspace = element('workspace');
const editor = element('editor');
const selection = element('tour-select');
const photos = element('photos');
const preview = element('preview');
const supplierTours = JSON.parse(element('itravels-data')?.textContent || '[]');
let client;
let factor;
let tours = [];
let busy = false;

const supplierSelect = element('itravels-tour');
const supplierPeriod = element('itravels-period');
supplierSelect.addEventListener('change', () => {
  const tour = supplierTours.find(item => item.code === supplierSelect.value);
  supplierPeriod.replaceChildren(new Option('Choose departure', ''));
  for (const period of tour?.periods ?? []) {
    if (
      period.status === 'AVAILABLE' &&
      period.available > 0 &&
      period.start >= new Date().toISOString().slice(0, 10)
    ) {
      supplierPeriod.add(new Option(`${period.start} · ${period.code} · ${period.available} seats shown`, period.code));
    }
  }
});
element('itravels-prepare').addEventListener(
  'click',
  () =>
    void run(async () => {
      const tour = supplierTours.find(item => item.code === supplierSelect.value);
      const period = tour?.periods.find(item => item.code === supplierPeriod.value);
      const reference = element('itravels-reference').value.trim();
      if (!tour || !period || !reference || period.status !== 'AVAILABLE' || period.available <= 0)
        throw new Error('Select an available iTravels departure and enter a phone confirmation note.');
      const record = await supplierTourRecord(tour);
      const form = element('proposal-form');
      form.elements.tour.value = record.id;
      form.elements.departure.value = '';
      form.elements.date.value = period.start;
      form.elements.locale.value = 'th';
      form.elements.ready.checked = true;
      form.elements.terms.value = `iTravels ${tour.code} · รอบ ${period.code} · เลขยืนยัน ${reference}\nกรุณากรอกราคา เงื่อนไขยกเลิก และเวลาหมดอายุตามที่ยืนยันทางโทรศัพท์`;
      form.elements.amount.value = '';
      status.textContent =
        'Proposal prepared. Enter verified total, full terms and expiry, then issue it to the customer.';
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
);

async function supplierTourRecord(tour) {
  const slug = `itravels-${tour.code.toLowerCase()}`;
  let record = tours.find(item => item.slug === slug);
  if (!record) {
    const text = tour.highlight || tour.name;
    const itinerary = tour.itinerary.map(day => `วันที่ ${day.day}: ${day.highlight}`).join('\n') || text;
    const common = {
      title: tour.name,
      destination: tour.countries.join(', ') || 'ต่างประเทศ',
      description: text,
      itinerary,
      pickup: 'จุดนัดพบตามข้อเสนอที่ทีมยืนยัน',
      inclusions: 'รายการที่รวมตามโปรแกรมและข้อเสนอที่ทีมยืนยัน',
      cancellation: 'ตามเงื่อนไขในข้อเสนอที่ทีมยืนยัน',
      seoTitle: tour.name,
      seoDescription: text,
    };
    const content = tourContent.parse({
      th: common,
      en: common,
      photos: [{ url: tour.image, alt: { th: tour.name, en: tour.name } }],
    });
    record = checked(
      await client
        .from('tours')
        .insert({ slug, draft: content, published: content })
        .select('id,slug,draft,published,revision')
        .single(),
    );
    await refreshTours(slug);
  }
  return record;
}

async function run(action) {
  if (busy) return;
  busy = true;
  workspace.inert = true;
  workspace.setAttribute('aria-busy', 'true');
  status.textContent = '';
  try {
    await action();
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'The request failed. Try again.';
  } finally {
    workspace.inert = false;
    workspace.removeAttribute('aria-busy');
    busy = false;
  }
}

function checked(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

function onSubmit(form, handler) {
  form.addEventListener('submit', event => {
    event.preventDefault();
    void run(() => handler(new FormData(form), event.submitter?.value));
  });
}

async function connect() {
  const config = await fetch('/api/admin/config');
  if (!config.ok) throw new Error('Tour Admin is unavailable.');
  const { url, key } = await config.json();
  client = createClient(url, key, { auth: { persistSession: false, detectSessionInUrl: false } });
  signIn.hidden = false;
}

async function openWorkspace() {
  if (!checked(await client.rpc('can_manage_tours'))) {
    throw new Error('An MFA-verified staff account is required.');
  }
  await refreshPaymentAlerts();
  await refreshTours();
  await refreshDeposits();
  await loadEditor();
  verify.hidden = true;
  workspace.hidden = false;
  await refreshAnalytics();
}

async function refreshAnalytics() {
  const session = checked(await client.auth.getSession()).session;
  const response = await fetch('/api/admin/analytics', {
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!response.ok) throw new Error('Analytics report is unavailable.');
  const report = await response.json();
  element('analytics-updated').textContent =
    `Refreshed ${new Date(report.refreshed_at).toLocaleString()} · 30-day window`;
  const lines = Object.entries(report.funnel).map(([name, count]) => `${name}: ${count}`);
  for (const [name, source] of [
    ['GA4', report.ga4],
    ['Search Console', report.search_console],
  ]) {
    lines.push(`${name}: ${source.status}${source.refreshed_at ? ` (${source.refreshed_at})` : ''}`);
    if (source.status === 'ok') lines.push(JSON.stringify(source.data, null, 2));
    if (source.status === 'error') lines.push(source.message);
  }
  if (report.event_limit_reached) lines.push('First-party event limit reached; counts may be incomplete.');
  element('analytics-report').textContent = lines.join('\n');
}

element('analytics-refresh').addEventListener('click', () => void run(refreshAnalytics));

onSubmit(signIn, async fields => {
  const password = String(fields.get('password'));
  signIn.reset();
  checked(await client.auth.signInWithPassword({ email: String(fields.get('email')), password }));
  signIn.hidden = true;
  signOut.hidden = false;
  const factors = checked(await client.auth.mfa.listFactors());
  factor = factors.totp.find(entry => entry.status === 'verified');
  if (!factor) throw new Error('Enroll and verify an authenticator with your administrator before editing tours.');
  verify.hidden = false;
  element('code').focus();
});

onSubmit(verify, async fields => {
  const code = String(fields.get('code'));
  verify.reset();
  checked(await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code }));
  await openWorkspace();
});

signOut.addEventListener(
  'click',
  () =>
    void run(async () => {
      await client.auth.signOut();
      workspace.hidden = true;
      verify.hidden = true;
      signOut.hidden = true;
      tours = [];
      await connect();
    }),
);

async function refreshTours(slug = '') {
  tours = checked(await client.from('tours').select('id,slug,draft,published,revision').order('slug'));
  selection.replaceChildren(new Option('New tour', ''));
  for (const row of tours) {
    const name = row.draft.en?.title || row.draft.th?.title || row.slug;
    selection.add(new Option(`${name} · ${row.published ? 'Publication requested' : 'Draft or hidden'}`, row.slug));
  }
  selection.value = slug;
}

function addPhoto(photo = {}) {
  if (photos.childElementCount >= 6) return;
  const image = element('photo-template').content.firstElementChild.cloneNode(true);
  for (const [key, value] of Object.entries({
    'image-url': photo.url,
    'image-small-url': photo.smallUrl,
    'image-th': photo.alt?.th,
    'image-en': photo.alt?.en,
  })) {
    const input = image.querySelector(`[name="${key}"]`);
    input.value = value ?? '';
    input.id = `${key}-${crypto.randomUUID()}`;
    input.parentElement.htmlFor = input.id;
  }
  image.querySelector('[data-remove]').addEventListener('click', () => {
    image.remove();
    element('add-photo').disabled = false;
  });
  photos.append(image);
  element('add-photo').disabled = photos.childElementCount >= 6;
}

async function loadEditor() {
  const row = tours.find(tour => tour.slug === selection.value);
  editor.reset();
  const slug = element('slug');
  slug.value = row?.slug ?? '';
  slug.readOnly = Boolean(row);
  editor.querySelector('[value="hide"]').disabled = !row?.published;
  preview.hidden = true;
  for (const locale of localeSchema.options) {
    for (const key of Object.keys(tourFields)) {
      element(`${locale}-${key}`).value = row?.draft[locale]?.[key] ?? '';
    }
  }
  photos.replaceChildren();
  element('add-photo').disabled = false;
  for (const photo of row?.draft.photos ?? []) addPhoto(photo);
  await loadDepartures(row);
}

const departureForm = element('departure-editor');
const inputs = departureForm.elements;
let departures = [];
async function loadDepartures(tour, selected = '') {
  departureForm.hidden = true;
  if (!tour) return;
  departures = checked(await client.from('departures').select('*').eq('tour_id', tour.id).order('travel_date'));
  inputs.departure.replaceChildren(new Option('New departure', ''));
  for (const row of departures) inputs.departure.add(new Option(row.travel_date, row.id));
  inputs.departure.value = selected;
  displayDeparture();
  departureForm.hidden = false;
}
function displayDeparture() {
  const row = departures.find(entry => entry.id === inputs.departure.value);
  inputs.travel_date.value = row?.travel_date ?? '';
  inputs.travel_date.readOnly = Boolean(row);
  inputs.capacity.min = row?.committed_seats ?? 0;
  inputs.capacity.value = row?.capacity ?? '';
  element('committed-seats').textContent = `Seats held or booked: ${row?.committed_seats ?? 0}`;
  inputs.adult.value = row ? row.adult_satang / 100 : '';
  inputs.child.value = row ? row.child_satang / 100 : '';
  inputs.is_open.checked = row?.is_open ?? false;
}
inputs.departure.addEventListener('change', displayDeparture);
onSubmit(departureForm, async fields => {
  const tour = tours.find(row => row.slug === selection.value);
  const settings = {
    capacity: Number(fields.get('capacity')),
    is_open: fields.has('is_open'),
    adult_satang: Math.round(Number(fields.get('adult')) * 100),
    child_satang: Math.round(Number(fields.get('child')) * 100),
  };
  const id = fields.get('departure');
  const table = client.from('departures');
  const query = id
    ? table.update(settings).eq('id', id).eq('tour_id', tour.id)
    : table.insert({ ...settings, tour_id: tour.id, travel_date: fields.get('travel_date') });
  const saved = checked(await query.select('id').single());
  await loadDepartures(tour, saved.id);
  status.textContent = 'Departure saved.';
});
selection.addEventListener('change', () => void run(loadEditor));
element('add-photo').addEventListener('click', () => addPhoto());

function readDraft(fields) {
  const translation = locale =>
    Object.fromEntries(Object.keys(tourFields).map(key => [key, String(fields.get(`${locale}-${key}`) ?? '').trim()]));
  const th = fields.getAll('image-th');
  const en = fields.getAll('image-en');
  const smallUrls = fields.getAll('image-small-url');
  const images = fields
    .getAll('image-url')
    .map((url, index) => ({
      url: String(url).trim(),
      smallUrl: String(smallUrls[index]).trim() || undefined,
      alt: { th: String(th[index]).trim(), en: String(en[index]).trim() },
    }))
    .filter(photo => photo.url || photo.smallUrl || photo.alt.th || photo.alt.en);
  return { th: translation('th'), en: translation('en'), photos: images };
}

function text(parent, tag, value) {
  const child = document.createElement(tag);
  child.textContent = value;
  parent.append(child);
}

element('preview-button').addEventListener('click', () => {
  const draft = readDraft(new FormData(editor));
  const content = element('preview-content');
  content.replaceChildren();
  for (const locale of localeSchema.options) {
    const article = document.createElement('article');
    article.lang = locale;
    text(article, 'h3', locale === 'th' ? 'ฉบับภาษาไทย' : 'English version');
    text(article, 'h4', draft[locale].title);
    for (const [key, label] of Object.entries(tourFields)) {
      if (key !== 'title' && draft[locale][key]) {
        text(article, 'h5', label);
        text(article, 'p', draft[locale][key]);
      }
    }
    for (const photo of draft.photos) {
      if (!imageUrl.safeParse(photo.url).success) continue;
      const image = document.createElement('img');
      image.src = photo.url;
      image.alt = photo.alt[locale];
      article.append(image);
    }
    content.append(article);
  }
  preview.hidden = false;
  element('preview-title').focus();
});

async function queueBuild() {
  const session = checked(await client.auth.getSession()).session;
  const response = await fetch('/api/admin/tour-release', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!response.ok) throw new Error('Changes saved. Deployment could not be queued. Use Rebuild storefront to retry.');
  status.textContent = 'Storefront build queued. The live site updates after the staging deploy succeeds.';
}

element('retry-build').addEventListener('click', () => void run(queueBuild));
onSubmit(editor, async (fields, action) => {
  const row = tours.find(tour => tour.slug === selection.value);
  const slug = tourSlug.parse(String(fields.get('slug')).trim());
  const draft = readDraft(fields);
  const changes = { draft };
  if (action === 'publish') {
    const result = tourContent.safeParse(draft);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new Error(`Complete both languages and add a valid image before publishing (${issue.path.join('.')} ).`);
    }
    changes.published = result.data;
  }
  if (action === 'hide') {
    if (!row?.published) return;
    changes.published = null;
    delete changes.draft;
  }
  if (row) {
    const updated = checked(
      await client
        .from('tours')
        .update(changes)
        .eq('slug', slug)
        .eq('revision', row.revision)
        .select('slug')
        .maybeSingle(),
    );
    if (!updated) throw new Error('This tour changed in another session. Reopen Admin before saving again.');
  } else {
    checked(await client.from('tours').insert({ slug, ...changes }));
  }
  await refreshTours(slug);
  await loadEditor();
  if (action === 'publish' || action === 'hide') await queueBuild();
  else status.textContent = 'Draft saved.';
});

void run(connect);
async function refreshPaymentAlerts() {
  const alerts = checked(
    await client
      .from('booking_alerts')
      .select('booking_id,reason,created_at')
      .is('resolved_at', null)
      .order('created_at'),
  );
  const list = element('payment-alerts');
  list.replaceChildren();
  for (const alert of alerts) text(list, 'li', `${alert.booking_id} · ${alert.reason} · ${alert.created_at}`);
  if (!alerts.length) text(list, 'li', 'No unresolved payment alerts.');
}
element('refresh-alerts').addEventListener('click', () => void run(refreshPaymentAlerts));
element('sales-filter').addEventListener('submit', event => {
  event.preventDefault();
  void run(async () => {
    const session = checked(await client.auth.getSession()).session;
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget))
      if (String(value).trim()) params.set(key, String(value).trim());
    const response = await fetch(`/api/admin/sales?${params}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!response.ok) throw new Error('Sales reconciliation is unavailable.');
    const { rows, discrepancies, payouts } = await response.json();
    const result = element('sales-result');
    result.replaceChildren();
    const table = document.createElement('table');
    const head = document.createElement('tr');
    for (const label of [
      'Tour',
      'Departure',
      'Channel',
      'Payments',
      'Refunds',
      'After refunds',
      'Fees',
      'Net',
      'Payouts',
    ]) {
      const cell = document.createElement('th');
      cell.textContent = label;
      head.append(cell);
    }
    table.append(head);
    for (const row of rows) {
      const tr = document.createElement('tr');
      const thb = satang =>
        new Intl.NumberFormat('en-US', { style: 'currency', currency: 'THB' }).format(Number(satang) / 100);
      const short = id => (id ? String(id).slice(0, 8) : 'Private');
      for (const [value, title] of [
        [short(row.tour_id), row.tour_id],
        [short(row.departure_id), row.departure_id],
        [row.channel],
        [thb(row.payments_satang)],
        [thb(row.refunds_satang)],
        [thb(row.after_refunds_satang)],
        [thb(row.fees_satang)],
        [thb(row.net_satang)],
        [row.payout_count],
      ]) {
        const cell = document.createElement('td');
        cell.textContent = String(value ?? '');
        if (title) cell.title = title;
        tr.append(cell);
      }
      table.append(tr);
    }
    result.append(table);
    const payoutTitle = document.createElement('h3');
    payoutTitle.textContent = 'Payouts';
    result.append(payoutTitle);
    const payoutList = document.createElement('ul');
    for (const payout of payouts) {
      const li = document.createElement('li');
      li.textContent = `${payout.stripe_payout_id}: ${payout.amount_satang} ${payout.currency} (${payout.status})`;
      payoutList.append(li);
    }
    result.append(payoutList);
    const alerts = element('sales-discrepancies');
    alerts.replaceChildren();
    for (const alert of discrepancies) {
      const li = document.createElement('li');
      li.textContent = `${alert.booking_id}: ${alert.reason}`;
      alerts.append(li);
    }
  });
});

element('booking-search').addEventListener('submit', event => {
  event.preventDefault();
  void run(async () => {
    const { data } = await client.auth.getSession();
    const headers = { Authorization: `Bearer ${data.session.access_token}` };
    const response = await fetch(
      `/api/admin/bookings?reference=${encodeURIComponent(element('booking-reference').value)}`,
      { headers },
    );
    if (!response.ok) throw new Error('Booking search unavailable. Verify your staff access.');
    const rows = await response.json(),
      result = element('booking-result');
    result.replaceChildren();
    if (!rows.length) text(result, 'p', 'Booking not found.');
    for (const b of rows) {
      text(
        result,
        'p',
        b.id +
          ' · ' +
          b.state +
          ' · ' +
          b.snapshot.travel_date +
          ' · ' +
          b.snapshot.pickup +
          ' · Paid ' +
          new Intl.NumberFormat('en', { style: 'currency', currency: b.currency }).format(b.paid_satang / 100),
      );
      if (b.delivery)
        text(
          result,
          'p',
          b.delivery.delivered_at
            ? `Confirmation accepted by provider: ${b.delivery.delivered_at}`
            : 'Confirmation attempts: ' +
                b.delivery.attempts +
                ' · ' +
                (b.delivery.last_error ?? 'queued') +
                (b.delivery.attempts >= 12 ? ' · Staff review required' : ''),
        );
      if (b.cancelled_at) text(result, 'p', `Booking canceled: ${b.cancelled_at}`);
      if (b.cancellation)
        text(
          result,
          'p',
          'Cancellation request: ' +
            b.cancellation.reason +
            ' · Recorded terms: ' +
            JSON.stringify(b.cancellation.terms_snapshot),
        );
      for (const refund of b.refunds ?? [])
        text(
          result,
          'p',
          'Refund ' +
            refund.id +
            ' · ' +
            refund.amount_satang +
            ' satang · ' +
            refund.status +
            (refund.failure ? ` · ${refund.failure}` : ''),
        );
      const permission = checked(await client.rpc('can_refund_bookings'));
      if (permission && b.paid_satang > 0) {
        const form = document.createElement('form');
        const reason = document.createElement('textarea');
        reason.required = true;
        reason.maxLength = 2000;
        reason.placeholder = 'Approval reason under recorded terms';
        reason.setAttribute('aria-label', reason.placeholder);
        const amount = document.createElement('input');
        amount.type = 'number';
        amount.min = '1';
        amount.step = '1';
        amount.placeholder = 'Refund amount (satang)';
        amount.setAttribute('aria-label', amount.placeholder);
        const organizerLabel = document.createElement('label');
        const organizer = document.createElement('input');
        organizer.type = 'checkbox';
        organizerLabel.append(
          organizer,
          document.createTextNode(' Organizer cancellation (blank amount refunds full remaining payment)'),
        );
        const approve = document.createElement('button');
        approve.type = 'submit';
        approve.textContent = 'Approve cancellation and refund';
        form.append(reason, amount, organizerLabel, approve);
        // Keep the request identity while retrying an ambiguous HTTP result.
        const key = crypto.randomUUID();
        form.addEventListener('submit', event => {
          event.preventDefault();
          void run(async () => {
            approve.disabled = true;
            try {
              const { data } = await client.auth.getSession();
              const response = await fetch(`/api/admin/bookings/${b.id}/refunds`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  request_key: key,
                  amount_satang: amount.value ? Number(amount.value) : null,
                  organizer: organizer.checked,
                  reason: reason.value,
                }),
              });
              if (!response.ok)
                throw new Error(
                  'Refund approval unavailable. Verify amount and authority. Retry the same request if uncertain.',
                );
              status.textContent =
                'Cancellation approved. Refund is queued; refresh booking search to inspect settlement.';
              reason.disabled = true;
              amount.disabled = true;
              organizer.disabled = true;
            } catch (error) {
              approve.disabled = false;
              throw error;
            }
          });
        });
        result.append(form);
      }
      if (b.state === 'confirmed' && !b.cancelled_at) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Resend confirmation email';
        button.addEventListener(
          'click',
          () =>
            void run(async () => {
              const { data } = await client.auth.getSession();
              const r = await fetch(`/api/admin/bookings/${b.id}/resend`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${data.session.access_token}` },
              });
              if (!r.ok) throw new Error('Unable to queue confirmation.');
              status.textContent = 'Confirmation queued. Delivery may take a few minutes.';
            }),
        );
        result.append(button);
      }
    }
  });
});
onSubmit(element('proposal-form'), async data => {
  const offer = checked(
    await client.rpc('issue_proposal', {
      p_email: data.get('email'),
      p_tour: data.get('tour'),
      p_departure: data.get('departure') || null,
      p_date: data.get('date'),
      p_adults: Number(data.get('adults')),
      p_children: Number(data.get('children')),
      p_amount: Number(data.get('amount')),
      p_terms: data.get('terms'),
      p_expiry: new Date(`${String(data.get('expiry'))}+07:00`).toISOString(),
      p_locale: data.get('locale'),
      p_ready: data.get('ready') === 'on',
    }),
  );
  element('proposal-link').textContent = `${location.origin}/proposal?proposal=${offer.id}`;
});

// iTravels deposits: confirm seats by phone, then send the balance as a proposal, or refund in full.
const thb = satang =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'THB' }).format(Number(satang) / 100);
async function refreshDeposits() {
  const rows = checked(
    await client
      .from('bookings')
      .select('id,created_at,snapshot,supplier_status')
      .eq('supplier_status', 'awaiting_supplier_confirmation')
      .eq('state', 'confirmed')
      .is('cancelled_at', null)
      .order('created_at')
      .limit(100),
  );
  const refunder = checked(await client.rpc('can_refund_bookings'));
  const list = element('deposit-queue');
  list.replaceChildren();
  if (!rows.length) text(list, 'li', 'No paid deposits awaiting supplier confirmation.');
  for (const b of rows) {
    const d = b.snapshot.deposit,
      item = document.createElement('li');
    const due = new Date(Date.parse(b.created_at) + d.confirm_hours * 3600000);
    text(item, 'p', `${d.tour_code} · period ${d.period_code} · ${d.start} – ${d.end} · ${d.travellers} traveller(s)`);
    text(item, 'p', `${b.snapshot.customer_email} · booking ${b.id}`);
    text(
      item,
      'p',
      `Total ${thb(d.total_satang)} · deposit paid ${thb(d.deposit_satang)} · balance ${thb(d.balance_satang)} · confirm by ${due.toLocaleString('en-GB', { timeZone: 'Asia/Bangkok' })}${due < new Date() ? ' · OVERDUE' : ''}`,
    );
    const note = document.createElement('input');
    note.placeholder = 'Phone confirmation note or reason';
    note.setAttribute('aria-label', note.placeholder);
    note.maxLength = 500;
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = 'Seats confirmed → prepare balance proposal';
    confirm.addEventListener(
      'click',
      () =>
        void run(async () => {
          if (!note.value.trim()) throw new Error('Enter the phone confirmation note.');
          const tour = supplierTours.find(t => t.code === d.tour_code);
          if (!tour)
            throw new Error('This iTravels tour is no longer in the catalog. Prepare the balance proposal manually.');
          // Prepare the proposal's tour first: once confirmed, the booking leaves this queue.
          const record = d.balance_satang > 0 ? await supplierTourRecord(tour) : null;
          checked(await client.rpc('confirm_itravels_deposit', { p_booking: b.id, p_note: note.value.trim() }));
          if (!record) {
            status.textContent = 'Seats confirmed. The deposit covers the full price.';
            await refreshDeposits();
            return;
          }
          const form = element('proposal-form');
          form.elements.email.value = b.snapshot.customer_email;
          form.elements.tour.value = record.id;
          form.elements.departure.value = '';
          form.elements.date.value = d.start;
          form.elements.adults.value = String(d.travellers);
          form.elements.children.value = '0';
          form.elements.amount.value = String(d.balance_satang);
          form.elements.locale.value = b.snapshot.locale;
          form.elements.ready.checked = true;
          form.elements.terms.value = `ยอดคงเหลือ iTravels ${d.tour_code} · รอบ ${d.period_code} · มัดจำแล้ว ${thb(d.deposit_satang)} (การจอง ${b.id}) · ยืนยันทางโทรศัพท์: ${note.value.trim()}
กรุณาเพิ่มเงื่อนไขยกเลิกและกำหนดชำระตามที่ยืนยัน`;
          status.textContent = 'Seats confirmed. Check the balance proposal, set the expiry, then issue it.';
          await refreshDeposits();
          form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }),
    );
    item.append(note, confirm);
    if (refunder) {
      const key = crypto.randomUUID();
      const unavailable = document.createElement('button');
      unavailable.type = 'button';
      unavailable.textContent = 'Seats unavailable → refund deposit in full';
      unavailable.addEventListener(
        'click',
        () =>
          void run(async () => {
            if (!note.value.trim())
              throw new Error('Enter the reason (for example, the supplier said the period is full).');
            const session = checked(await client.auth.getSession()).session;
            const response = await fetch(`/api/admin/bookings/${b.id}/unavailable`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ request_key: key, reason: note.value.trim() }),
            });
            if (!response.ok) throw new Error('Refund unavailable. Retry the same request if uncertain.');
            status.textContent = 'Marked unavailable. Full deposit refund is queued.';
            await refreshDeposits();
          }),
      );
      item.append(unavailable);
    } else text(item, 'p', 'Refund authority with MFA is required to refund an unavailable deposit.');
    list.append(item);
  }
}
element('refresh-deposits').addEventListener('click', () => void run(refreshDeposits));
