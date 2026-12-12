import { createHash } from 'crypto';
import { config, venue } from '@/lib/config';
import { db } from '@/lib/db';
import { clientId } from '@/lib/session';
import { stripe } from '@/lib/stripe';
import { cleanText, isEmail, sydneyDateTime } from '@/lib/util';
import { depositRef, policyText, type Deposit } from '@/lib/deposits';

export const runtime = 'nodejs';

/** Australian Business Number check digit (ATO algorithm). */
function validAbn(abn: string): boolean {
  const d = abn.replace(/\D/g, '').split('').map(Number);
  if (d.length !== 11) return false;
  d[0] -= 1;
  const w = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  return d.reduce((s, x, i) => s + x * w[i], 0) % 89 === 0;
}

// POST /api/deposit/checkout → saves the customer's details and agreement, then opens Stripe's payment page.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const { data: d } = await db().from('deposits').select('*').eq('token', String(b.token || '')).maybeSingle<Deposit>();
  if (!d) return bad('This deposit link is not valid. Please contact the restaurant.', 404);
  if (d.status !== 'open') return bad(d.status === 'cancelled' ? 'This deposit link has been cancelled. Please contact the restaurant.' : 'This deposit has already been paid.', 409);
  if (new Date(d.booking_at) < new Date()) return bad('This booking time has passed. Please contact the restaurant.', 409);

  const name = cleanText(b.name, 80);
  const email = cleanText(b.email, 200).toLowerCase();
  const phone = cleanText(b.phone, 30);
  if (!name) return bad('Add your name.');
  if (!isEmail(email)) return bad('Add a valid email for your receipt.');
  if (phone.replace(/\D/g, '').length < 8) return bad('Add a mobile number so we can reach you about the booking.');
  const invoice = b.invoice === true;
  const company = invoice ? cleanText(b.company, 120) : '';
  const abn = invoice ? cleanText(b.abn, 20).replace(/\D/g, '') : '';
  const address = invoice ? cleanText(b.address, 200) : '';
  if (invoice) {
    if (!company) return bad('Add the company name for the receipt.');
    if (!validAbn(abn)) return bad('That ABN is not a valid Australian Business Number. Please check it (11 digits, e.g. 51 824 753 556).');
    if (!address) return bad('Add the company address for the receipt.');
  }
  if (b.agree !== true) return bad('Please read and agree to the deposit and cancellation policy.');

  const ua = (req.headers.get('user-agent') || '').slice(0, 300);
  const agreeClient = createHash('sha256').update(`${await clientId()}|${ua}`).digest('hex').slice(0, 24);
  const fmtAbn = abn ? `${abn.slice(0, 2)} ${abn.slice(2, 5)} ${abn.slice(5, 8)} ${abn.slice(8)}` : null;

  const { error } = await db().from('deposits').update({
    customer_name: name, customer_email: email, customer_phone: phone,
    invoice_requested: invoice, company_name: company || null, company_abn: fmtAbn, company_address: address || null,
    policy_text: policyText(), policy_agreed_at: new Date().toISOString(), agree_client: agreeClient,
  }).eq('id', d.id).eq('status', 'open');
  if (error) return bad('Something went wrong. Please try again.', 500);

  const ref = depositRef(d);
  let session;
  try {
    session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: email,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'aud',
          unit_amount: d.amount_cents,
          product_data: {
            name: `Group booking deposit · ${venue.name}`,
            description: `${sydneyDateTime(d.booking_at)} · ${d.guests} guests · Ref ${ref}`,
          },
        },
      }],
      metadata: { kind: 'deposit', deposit_id: d.id, ref },
      payment_intent_data: { metadata: { kind: 'deposit', deposit_id: d.id, ref }, description: `${venue.short} group booking deposit ${ref}` },
      // Bank verification (3D Secure) where available: fraud chargebacks on verified payments usually fall on the bank.
      payment_method_options: { card: { request_three_d_secure: 'any' } },
      custom_text: { submit: { message: 'Holding deposit, deducted from your bill on the day. Full refund or a new date with 48 hours\' notice; forfeited for cancellations within 48 hours or no-shows. You agreed to the full policy on the previous page.' } },
      success_url: `${config.appUrl}/deposit/${d.token}?paid=1`,
      cancel_url: `${config.appUrl}/deposit/${d.token}`,
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
    });
  } catch (e) {
    console.error('deposit checkout: stripe failed', (e as Error).message);
    return bad('We could not open the payment page. Please try again.', 500);
  }
  await db().from('deposits').update({ stripe_session_id: session.id }).eq('id', d.id);
  return Response.json({ ok: true, url: session.url });
}

function bad(error: string, status = 400) {
  return Response.json({ ok: false, error }, { status });
}
