import { randomBytes } from 'crypto';
import { config, venue } from './config';
import { sydneyDateTime, sydneyMidnight } from './util';

// Facts and wording for group booking deposits, shared by the pages, the emails and the API.
export type Deposit = {
  id: string;
  deposit_no: number;
  token: string;
  amount_cents: number;
  booking_at: string;
  guests: number;
  note: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  status: 'open' | 'paid' | 'used' | 'forfeited' | 'refunded' | 'cancelled' | 'disputed';
  created_at: string;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  paid_at: string | null;
  invoice_requested: boolean;
  company_name: string | null;
  company_abn: string | null;
  company_address: string | null;
  policy_text: string | null;
  policy_agreed_at: string | null;
  agree_client: string | null;
  used_at: string | null;
  closed_reason: string | null;
  refunded_at: string | null;
  history: { at: string; by: string; action: string; detail?: string }[];
};

/** Shawn, 12 Dec 2026. Shown on the payment page, saved with each deposit, and repeated in the receipt. */
export function policyLines(): string[] {
  return [
    `This is a holding deposit to secure your group booking at ${venue.name}. It is deducted in full from your bill on the day.`,
    '48 hours or more before your booking time: cancel for a full refund, or move your deposit to a new date.',
    'Less than 48 hours before, or if you do not arrive: the deposit is forfeited, as we have already rostered staff and ordered stock for your group. If we are able to fill your booking, we may refund or move the deposit at our discretion.',
    'Fewer guests on the day: no extra charge. The full deposit still comes off your bill.',
    'If we need to cancel your booking, you receive a full refund.',
    `To cancel or change, email ${venue.email}. The time we receive your email is the time used.`,
    `Refunds go to the original card within 5 business days. Deposits are for ${venue.short} only and can't be used at other venues.`,
  ];
}

export const policyText = () => policyLines().join('\n');

export const depositRef = (d: { deposit_no: number }) => `${venue.depositPrefix}-D${d.deposit_no}`;
export const depositUrl = (d: { token: string }) => `${config.appUrl}/deposit/${d.token}`;
export const newDepositToken = () => randomBytes(15).toString('base64url');

/** Booking date (YYYY-MM-DD) and time (HH:MM) in Sydney → the UTC instant. */
export function sydneyDateTimeToUtc(ymd: string, hm: string): Date {
  const [h, m] = hm.split(':').map(Number);
  return new Date(sydneyMidnight(ymd).getTime() + (h * 60 + m) * 60_000);
}

/** GST included in a GST-inclusive amount (1/11), in cents. */
export const gstOf = (cents: number) => Math.round(cents / 11);

export function bookingLabel(d: Pick<Deposit, 'booking_at' | 'guests'>) {
  return `${sydneyDateTime(d.booking_at)} · ${d.guests} guests`;
}
