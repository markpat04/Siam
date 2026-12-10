import { customerClient } from './customer.mjs';

const el = id => document.getElementById(id),
  th = document.querySelector('main').dataset.locale === 'th';
const say = (en, thai) => {
  el('status').textContent = th ? thai : en;
};
let client,
  email = '',
  version = 0,
  busy = false;
async function run(action) {
  if (busy) return;
  busy = true;
  try {
    await action();
  } catch {
    say('Unable to complete the request. Try again.', 'ไม่สามารถทำรายการได้ กรุณาลองอีกครั้ง');
  } finally {
    busy = false;
  }
}
// iTravels deposit: payment first, then staff confirm seats by phone or refund in full.
function depositLines(b, d, money) {
  const refunded = (b.refunds ?? [])
    .filter(r => r.status === 'succeeded')
    .reduce((sum, r) => sum + Number(r.amount_satang), 0);
  const status =
    b.state === 'held'
      ? th
        ? 'รอชำระเงินมัดจำ'
        : 'Deposit payment pending'
      : b.state !== 'confirmed'
        ? null
        : b.supplier_status === 'supplier_confirmed'
          ? th
            ? 'ยืนยันที่นั่งแล้ว · รอชำระยอดคงเหลือ'
            : 'Seats confirmed · balance due'
          : b.supplier_status === 'supplier_unavailable'
            ? refunded >= b.amount_satang
              ? th
                ? 'ที่นั่งเต็ม · คืนเงินมัดจำเต็มจำนวนแล้ว'
                : 'Seats unavailable · deposit refunded in full'
              : th
                ? 'ที่นั่งเต็ม · กำลังคืนเงินมัดจำเต็มจำนวน'
                : 'Seats unavailable · full deposit refund in progress'
            : th
              ? 'ชำระมัดจำแล้ว · รอยืนยันที่นั่ง'
              : 'Deposit paid · awaiting seat confirmation';
  const lines = [
    (th ? 'ผู้เดินทาง: ' : 'Travellers: ') + d.travellers,
    (th ? 'ยอดรวมทริป: ' : 'Trip total: ') + money(d.total_satang),
    (th ? `มัดจำ ${d.percent}%: ` : `Deposit ${d.percent}%: `) + money(d.deposit_satang),
    (th ? 'ยอดคงเหลือ: ' : 'Balance: ') + money(d.balance_satang),
  ];
  if (b.state === 'confirmed' && b.supplier_status === 'awaiting_supplier_confirmation')
    lines.push(
      th
        ? `ทีมงานจะโทรยืนยันที่นั่งกับผู้จัดภายใน ${d.confirm_hours} ชั่วโมง หากที่นั่งเต็มจะคืนเงินมัดจำเต็มจำนวน`
        : `We confirm seats with the operator by phone within ${d.confirm_hours} hours. If seats are unavailable, your deposit is refunded in full.`,
    );
  if (b.supplier_status === 'supplier_confirmed')
    lines.push(th ? 'เราจะส่งลิงก์ชำระยอดคงเหลือทางอีเมล' : 'We will email you a link to pay the balance.');
  return { status, lines };
}
// Visual tone for the status badge: ok (green), wait (amber), bad (red).
function tone(b) {
  if (b.state === 'expired' || b.supplier_status === 'supplier_unavailable' || b.cancelled_at) return 'bad';
  if (b.state === 'confirmed' && (!b.supplier_status || b.supplier_status === 'supplier_confirmed')) return 'ok';
  return 'wait';
}
// Deposit journey: pay deposit → seats confirmed → pay balance.
function tracker(b) {
  const done = b.state === 'held' ? 0 : b.supplier_status === 'supplier_confirmed' ? 2 : 1;
  const list = document.createElement('ol');
  list.className = 'tracker';
  list.setAttribute('aria-label', th ? 'ความคืบหน้า' : 'Progress');
  const names = th ? ['ชำระมัดจำ', 'ยืนยันที่นั่ง', 'ชำระยอดคงเหลือ'] : ['Deposit paid', 'Seats confirmed', 'Balance paid'];
  names.forEach((name, i) => {
    const li = document.createElement('li');
    li.textContent = name;
    if (i < done) li.dataset.state = 'done';
    else if (i === done) {
      li.dataset.state = 'current';
      li.setAttribute('aria-current', 'step');
    }
    list.append(li);
  });
  return list;
}
async function refresh() {
  const current = ++version;
  el('bookings').replaceChildren();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const session = data.session;
  el('email-form').hidden = !!session;
  el('code-form').hidden = true;
  el('refresh').hidden = !session;
  el('signout').hidden = !session;
  if (!session) {
    say('Sign in with the email used for your booking.', 'เข้าสู่ระบบด้วยอีเมลที่ใช้จอง');
    return;
  }
  say('Checking bookings…', 'กำลังตรวจสอบการจอง…');
  const response = await fetch('/api/bookings', {
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Unavailable');
  const rows = await response.json();
  if (current !== version) return;
  const states = th
    ? {
        held: 'รอตรวจสอบการชำระเงิน',
        confirmed: 'ยืนยันแล้ว',
        expired: 'หมดเวลาชำระเงิน',
        review: 'เจ้าหน้าที่กำลังตรวจสอบ',
      }
    : {
        held: 'Payment pending',
        confirmed: 'Confirmed',
        expired: 'Payment window expired',
        review: 'Staff review required',
      };
  for (const b of rows) {
    const item = document.createElement('li'),
      s = b.snapshot;
    if (
      /^(?:\/en)?\/booking-status\/?$/.test(location.pathname) &&
      new URL(location.href).searchParams.get('booking') === b.id
    ) {
      item.classList.add('selected');
      item.setAttribute('aria-current', 'true');
    }
    const money = satang =>
      new Intl.NumberFormat(th ? 'th' : 'en', { style: 'currency', currency: b.currency }).format(satang / 100);
    const deposit = s.deposit && b.supplier_status ? depositLines(b, s.deposit, money) : null;
    const fields = [
      s.tour?.[th ? 'th' : 'en']?.title ?? 'Siam',
      (th ? 'หมายเลขการจอง: ' : 'Reference: ') + b.id,
      (th ? 'สถานะ: ' : 'Status: ') + (deposit?.status || states[b.state] || b.state),
      ...(deposit?.lines ?? []),
      (th ? 'วันเดินทาง: ' : 'Travel date: ') + s.travel_date,
      (th ? 'จุดรับ: ' : 'Pickup: ') + (s.pickup ?? ''),
      (th ? 'ยอดชำระ: ' : 'Paid: ') +
        new Intl.NumberFormat(th ? 'th' : 'en', {
          style: 'currency',
          currency: b.currency,
        }).format(b.paid_satang / 100),
    ];
    const [title, reference, statusLine, ...rest] = fields;
    const heading = document.createElement('h3');
    heading.className = 'booking-title';
    heading.textContent = title;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.dataset.tone = tone(b);
    badge.textContent = statusLine.replace(/^(?:สถานะ|Status): /, '');
    const ref = document.createElement('p');
    ref.className = 'booking-ref';
    ref.textContent = reference;
    item.append(heading, badge, ref);
    if (deposit && b.supplier_status !== 'supplier_unavailable') item.append(tracker(b));
    for (const value of rest) {
      const p = document.createElement('p');
      p.textContent = value;
      item.append(p);
    }
    if (/^(?:\/en)?\/booking-status\/?$/.test(location.pathname)) {
      const link = document.createElement('a');
      link.href = `${th ? '/booking-status' : '/en/booking-status/'}?booking=${encodeURIComponent(b.id)}`;
      link.textContent = th ? 'ดูรายละเอียดการจอง' : 'View booking details';
      item.append(link);
    }
    if (b.cancelled_at) {
      const canceled = document.createElement('p');
      canceled.textContent = th ? 'ยกเลิกการจองแล้ว' : 'Booking canceled';
      item.append(canceled);
    }
    for (const refund of b.refunds ?? []) {
      const line = document.createElement('p');
      const label = th
        ? {
            reserved: 'กำลังดำเนินการ',
            pending: 'รอคืนเงิน',
            succeeded: 'คืนเงินแล้ว',
            failed: 'คืนเงินไม่สำเร็จ',
            canceled: 'ยกเลิกการคืนเงิน',
            review: 'เจ้าหน้าที่กำลังตรวจสอบ',
            requires_action: 'ต้องดำเนินการเพิ่มเติม',
          }
        : {};
      line.textContent =
        (th ? 'คืนเงิน: ' : 'Refund: ') +
        new Intl.NumberFormat(th ? 'th' : 'en', { style: 'currency', currency: refund.currency }).format(
          refund.amount_satang / 100,
        ) +
        ' · ' +
        (label[refund.status] ?? refund.status);
      item.append(line);
    }
    if (b.cancellation) {
      const requested = document.createElement('p');
      requested.textContent = th
        ? 'ได้รับคำขอยกเลิกแล้ว เจ้าหน้าที่จะตรวจสอบเงื่อนไข'
        : 'Cancellation requested. Staff will review the recorded terms.';
      item.append(requested);
    } else if (b.paid_satang > 0 && !b.cancelled_at) {
      const reason = document.createElement('textarea');
      reason.placeholder = th ? 'เหตุผลการยกเลิก' : 'Cancellation reason';
      reason.setAttribute('aria-label', reason.placeholder);
      reason.maxLength = 2000;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = th ? 'ขอยกเลิกการจอง' : 'Request cancellation';
      button.addEventListener('click', async () => {
        if (!reason.value.trim()) return;
        button.disabled = true;
        try {
          const response = await fetch(`/api/bookings/${b.id}/cancellation`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: reason.value }),
          });
          if (!response.ok) throw new Error('Unavailable');
          await refresh();
        } catch {
          say('Unable to request cancellation. Please try again.', 'ไม่สามารถขอยกเลิกได้ โปรดลองอีกครั้ง');
          button.disabled = false;
        }
      });
      item.append(reason, button);
    }
    el('bookings').append(item);
  }
  const requested =
    /^(?:\/en)?\/booking-status\/?$/.test(location.pathname) && new URL(location.href).searchParams.get('booking');
  const missing = requested && !rows.some(booking => booking.id === requested);
  say(
    missing ? 'Booking unavailable for this account.' : rows.length ? 'Bookings updated.' : 'No bookings yet.',
    missing ? 'ไม่พบการจองนี้ในบัญชีของคุณ' : rows.length ? 'อัปเดตการจองแล้ว' : 'ยังไม่มีการจอง',
  );
}
el('email-form').addEventListener('submit', e => {
  e.preventDefault();
  void run(async () => {
    email = el('email').value.trim();
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (error) throw error;
    el('email-form').hidden = true;
    el('code-form').hidden = false;
    el('code').focus();
    say('Enter the code from your email.', 'กรอกรหัสจากอีเมล');
  });
});
el('code-form').addEventListener('submit', e => {
  e.preventDefault();
  void run(async () => {
    const { error } = await client.auth.verifyOtp({
      email,
      token: el('code').value,
      type: 'email',
    });
    if (error) throw error;
    el('code').value = '';
    await refresh();
  });
});
el('change').addEventListener('click', () => {
  el('code-form').hidden = true;
  el('email-form').hidden = false;
  el('code').value = '';
  el('email').focus();
});
el('refresh').addEventListener('click', () => void run(refresh));
el('signout').addEventListener(
  'click',
  () =>
    void run(async () => {
      ++version;
      el('bookings').replaceChildren();
      const { error } = await client.auth.signOut();
      if (error) throw error;
      await refresh();
    }),
);
void run(async () => {
  client = await customerClient();
  client.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') {
      ++version;
      el('bookings').replaceChildren();
      el('email-form').hidden = false;
      el('code-form').hidden = true;
      el('refresh').hidden = true;
      el('signout').hidden = true;
      say('Sign in with the email used for your booking.', 'เข้าสู่ระบบด้วยอีเมลที่ใช้จอง');
    }
  });
  await refresh();
});
