// iTravels deposit pricing. Shared by the static tour page (display) and the Worker (charge).
// The Worker only trusts the catalog built into the deployed assets, never a client price.

export const DEPOSIT_QUOTES_PATH = '/itravels/deposit-quotes.json';
export const MAX_DEPOSIT_TRAVELLERS = 20;
// Seats are confirmed with iTravels by phone; give the team time before the trip starts.
export const DEPOSIT_LEAD_DAYS = 3;

/** @param {unknown} value @param {number} fallback @param {number} min @param {number} max */
function bounded(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

/** Deposit percent of the trip total: SIAM_DEPOSIT_PERCENT, default 30. */
export function depositPercent(value) {
  return Math.round(bounded(value, 30, 1, 100));
}

/** Hours within which staff confirm seats by phone: SIAM_SUPPLIER_CONFIRM_HOURS, default 24. */
export function confirmHours(value) {
  return Math.round(bounded(value, 24, 1, 168));
}

export function bangkokDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Most travellers one deposit can cover on this period, or 0 when it cannot take a deposit. */
export function depositCapacity(period, today = bangkokDate()) {
  if (period?.status !== 'AVAILABLE' || !Number.isSafeInteger(period.available) || period.available < 1) return 0;
  if (typeof period.adultPrice !== 'number' || !Number.isFinite(period.adultPrice) || period.adultPrice <= 0) return 0;
  if (typeof period.start !== 'string' || period.start < addDays(today, DEPOSIT_LEAD_DAYS)) return 0;
  return Math.min(period.available, MAX_DEPOSIT_TRAVELLERS);
}

/**
 * Trip total and deposit in satang. The deposit is rounded up to a whole baht and never exceeds the total.
 * @returns {{ total_satang: number, deposit_satang: number, balance_satang: number } | null}
 */
export function depositQuote(period, travellers, percent, today = bangkokDate()) {
  if (!Number.isSafeInteger(travellers) || travellers < 1 || travellers > depositCapacity(period, today)) return null;
  const total = Math.round(period.adultPrice * 100) * travellers;
  const deposit = Math.min(total, Math.ceil((total * depositPercent(percent)) / 100 / 100) * 100);
  return { total_satang: total, deposit_satang: deposit, balance_satang: total - deposit };
}

/** The catalog the Worker prices from: only what a deposit needs. */
export function depositCatalog(tours, { percent, hours } = {}) {
  return {
    percent: depositPercent(percent),
    confirm_hours: confirmHours(hours),
    tours: Object.fromEntries(
      tours.map(tour => [
        tour.code,
        {
          name: tour.name,
          periods: Object.fromEntries(
            tour.periods.map(p => [
              p.code,
              {
                start: p.start,
                end: p.end,
                status: p.status,
                available: p.available,
                adultPrice: p.adultPrice,
              },
            ]),
          ),
        },
      ]),
    ),
  };
}
