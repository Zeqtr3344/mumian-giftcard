import { venue } from '@/lib/config';
import { db } from '@/lib/db';
import { requireStaff } from '@/lib/session';
import { dollars, escapeHtml, sydneyDateTime } from '@/lib/util';
import { depositRef, depositUrl, type Deposit } from '@/lib/deposits';

export const runtime = 'nodejs';

// GET /api/admin/deposits/evidence?id=… → one printable page with everything Stripe asks for in a dispute.
export async function GET(req: Request) {
  const s = await requireStaff('manager');
  if (s instanceof Response) return s;
  const id = new URL(req.url).searchParams.get('id') || '';
  const { data: d } = await db().from('deposits').select('*').eq('id', id).maybeSingle<Deposit>();
  if (!d) return new Response('Not found', { status: 404 });
  const e = (v: string | null | undefined) => escapeHtml(v ?? '—');
  const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Dispute evidence ${depositRef(d)}</title>
<style>body{font:15px/1.5 -apple-system,Segoe UI,Arial,sans-serif;max-width:780px;margin:30px auto;padding:0 18px;color:#111}h1{font-size:22px}h2{font-size:16px;margin-top:28px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:7px 4px;text-align:left;vertical-align:top}th{width:34%;color:#555;font-weight:600}pre{white-space:pre-wrap;background:#f6f6f6;padding:12px;border:1px solid #ddd;font:14px/1.5 inherit}.n{color:#555;font-size:13px}@media print{.noprint{display:none}}</style></head><body>
<p class="noprint"><button onclick="print()">Print or save as PDF</button></p>
<h1>${escapeHtml(venue.legalEntity)} · group booking deposit ${depositRef(d)}</h1>
<p class="n">${escapeHtml(venue.name)}, ${escapeHtml(venue.address)} · ABN ${venue.abn} · ${escapeHtml(venue.email)}</p>
<h2>Summary for the card issuer</h2>
<p>The cardholder paid a ${dollars(d.amount_cents)} holding deposit to secure a group booking for ${d.guests} guests on ${e(sydneyDateTime(d.booking_at))}. Before paying, the cardholder ticked a box confirming they had read and agreed to the deposit and cancellation policy below, which was shown in full on the payment page and again on the Stripe checkout page. The same policy was emailed to them with their ${d.invoice_requested ? 'tax invoice' : 'receipt'} straight after payment. Current status: <b>${e(d.status)}</b>${d.closed_reason ? ` (${e(d.closed_reason)})` : ''}.</p>
<h2>Payment</h2><table>
${row('Reference', depositRef(d))}
${row('Amount', dollars(d.amount_cents))}
${row('Paid at', e(d.paid_at && sydneyDateTime(d.paid_at)))}
${row('Stripe payment', e(d.stripe_payment_intent))}
${row('Payment page', e(depositUrl(d)))}
</table>
<h2>Customer</h2><table>
${row('Name', e(d.customer_name))}${row('Email', e(d.customer_email))}${row('Mobile', e(d.customer_phone))}
${d.invoice_requested ? row('Company', `${e(d.company_name)}<br>ABN ${e(d.company_abn)}<br>${e(d.company_address)}`) : ''}
</table>
<h2>Booking</h2><table>
${row('Date and time', e(sydneyDateTime(d.booking_at)))}${row('Guests', String(d.guests))}${row('Details', e(d.note))}
</table>
<h2>Agreement to the cancellation policy</h2><table>
${row('Agreed at', e(d.policy_agreed_at && sydneyDateTime(d.policy_agreed_at)))}
${row('Device fingerprint (hashed)', e(d.agree_client))}
</table>
<p>Exact policy text the cardholder agreed to:</p><pre>${e(d.policy_text)}</pre>
<h2>History</h2><table>${(d.history ?? []).map(h => row(e(sydneyDateTime(h.at)), `${e(h.action)} by ${e(h.by)}${h.detail ? ` · ${e(h.detail)}` : ''}`)).join('')}</table>
<p class="n">Add any cancellation emails from the customer (with the time received) when you upload this to Stripe → Payments → Disputes.</p>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
