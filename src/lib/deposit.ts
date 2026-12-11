// iTravels deposit pricing. Shared by the static tour page (display) and the Worker (charge).
// The Worker only trusts the catalog built into the deployed assets, never a client price.

export const DEPOSIT_QUOTES_PATH = '/itravels/deposit-quotes.json';
export const MAX_DEPOSIT_TRAVELLERS = 20;
// Seats are confirmed with iTravels by phone; give the team time before the trip starts.
export const DEPOSIT_LEAD_DAYS = 3;

/** What pricing reads from a departure. Loose on purpose: the Worker reads it back from JSON. */
export interface DepositPeriod {
  start?: string;
  status?: string;
  available?: number | null;
  adultPrice?: number | null;
}

/** Amounts in satang (1/100 baht). */
export interface DepositQuote {
  total_satang: number;
  deposit_satang: number;
  balance_satang: number;
}

/** A departure as the catalog stores it. */
export interface CatalogPeriod {
  start: string;
  end: string;
  status: string;
  available: number | null;
  adultPrice: number | null;
}

/** The shape served at DEPOSIT_QUOTES_PATH. */
export interface DepositCatalog {
  percent: number;
  confirm_hours: number;
  tours: Record<string, { name: string; periods: Record<string, CatalogPeriod> }>;
}

/** The fields of an imported iTravels tour that the catalog keeps. */
export interface CatalogSource {
  code: string;
  name: string;
  periods: (CatalogPeriod & { code: string })[];
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

/** Deposit percent of the trip total: SIAM_DEPOSIT_PERCENT, default 30. */
export function depositPercent(value: unknown): number {
  return Math.round(bounded(value, 30, 1, 100));
}

/** Hours within which staff confirm seats by phone: SIAM_SUPPLIER_CONFIRM_HOURS, default 24. */
export function confirmHours(value: unknown): number {
  return Math.round(bounded(value, 24, 1, 168));
}

/** Today in Bangkok as YYYY-MM-DD. */
export function bangkokDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Most travellers one deposit can cover on this period, or 0 when it cannot take a deposit. */
export function depositCapacity(period: DepositPeriod | null | undefined, today: string = bangkokDate()): number {
  if (period?.status !== 'AVAILABLE' || !Number.isSafeInteger(period.available) || (period.available as number) < 1)
    return 0;
  if (typeof period.adultPrice !== 'number' || !Number.isFinite(period.adultPrice) || period.adultPrice <= 0) return 0;
  if (typeof period.start !== 'string' || period.start < addDays(today, DEPOSIT_LEAD_DAYS)) return 0;
  return Math.min(period.available as number, MAX_DEPOSIT_TRAVELLERS);
}

/** Trip total and deposit in satang. The deposit is rounded up to a whole baht and never exceeds the total. */
export function depositQuote(
  period: DepositPeriod | null | undefined,
  travellers: number,
  percent: unknown,
  today: string = bangkokDate(),
): DepositQuote | null {
  if (!period || !Number.isSafeInteger(travellers) || travellers < 1 || travellers > depositCapacity(period, today))
    return null;
  // depositCapacity > 0 guarantees a positive finite adultPrice.
  const total = Math.round((period.adultPrice as number) * 100) * travellers;
  const deposit = Math.min(total, Math.ceil((total * depositPercent(percent)) / 100 / 100) * 100);
  return { total_satang: total, deposit_satang: deposit, balance_satang: total - deposit };
}

/** The catalog the Worker prices from: only what a deposit needs. */
export function depositCatalog(
  tours: readonly CatalogSource[],
  { percent, hours }: { percent?: unknown; hours?: unknown } = {},
): DepositCatalog {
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
