import 'server-only';
import { config, venue } from './config';
import { db } from './db';
import { sendDepositAlert, sendDepositReceipt } from './email';
import { sendSms } from './sms';
import { dollars } from './util';
import { bookingLabel, depositRef, type Deposit } from './depositInfo';

export * from './depositInfo';

export async function logAction(id: string, by: string, action: string, detail?: string) {
  const { data } = await db().from('deposits').select('history').eq('id', id).maybeSingle();
  const history = [...((data?.history as Deposit['history']) ?? []), { at: new Date().toISOString(), by, action, ...(detail ? { detail } : {}) }];
  await db().from('deposits').update({ history }).eq('id', id);
}

/** Runs once when Stripe confirms the payment: customer deposit receipt, team emails and texts. */
export async function onDepositPaid(depositId: string, paymentIntent: string, amountTotal: number | null) {
  const { data: d } = await db().from('deposits')
    .update({ status: 'paid', paid_at: new Date().toISOString(), stripe_payment_intent: paymentIntent })
    .eq('id', depositId).eq('status', 'open')
    .select('*').maybeSingle<Deposit>();
  if (!d) {
    // Already handled (Stripe sends events more than once), or the link was cancelled while the customer was paying.
    const { data: cur } = await db().from('deposits').select('status, deposit_no').eq('id', depositId).maybeSingle();
    if (cur && cur.status === 'cancelled') {
      await safe(() => sendDepositAlert(`CHECK: payment received on a cancelled deposit link (${venue.depositPrefix}-D${cur.deposit_no})`, [
        'A customer paid a deposit link after it had been cancelled in the admin portal. Please refund it in the portal or Stripe if it is not wanted.',
      ]), 'late payment alert');
    }
    return;
  }
  if (amountTotal != null && amountTotal !== d.amount_cents) console.error('Deposit amount mismatch', depositId, amountTotal, d.amount_cents);
  await logAction(d.id, 'Stripe', 'paid');

  await safe(() => sendDepositReceipt(d), 'deposit receipt');

  const who = `${d.customer_name ?? 'Customer'}${d.invoice_requested && d.company_name ? ` (${d.company_name})` : ''}`;
  await safe(() => sendDepositAlert(`Deposit paid: ${dollars(d.amount_cents)}, ${who}`, [
    `${who} paid a ${dollars(d.amount_cents)} deposit (${depositRef(d)}).`,
    `Booking: ${bookingLabel(d)}.${d.note ? ` Note: ${d.note}.` : ''}`,
    `Contact: ${d.customer_phone ?? 'no phone'} · ${d.customer_email ?? 'no email'}.`,
    d.invoice_requested ? `Receipt sent with company details: ${d.company_name}${d.company_abn ? `, ABN ${d.company_abn}` : ''}. Their tax invoice is the final bill on the day.` : 'Receipt sent to the customer.',
  ]), 'deposit alert');

  if (config.depositAlertSms.length) {
    const text = `${venue.short} deposit PAID ${dollars(d.amount_cents)} – ${who}, ${bookingLabel(d)}. Ref ${depositRef(d)}`;
    await Promise.all(config.depositAlertSms.map(n => safe(() => sendSms(n, text), 'deposit sms')));
  }
}

async function safe(fn: () => Promise<unknown>, what: string) {
  try { await fn(); } catch (e) { console.error(`${what} failed`, (e as Error).message); }
}
