import { db } from '@/lib/db';
import { requireStaff } from '@/lib/session';
import { cleanText, isEmail, sydneyToday } from '@/lib/util';
import { depositRef, depositUrl, logAction, newDepositToken, sydneyDateTimeToUtc } from '@/lib/deposits';

export const runtime = 'nodejs';

// GET /api/admin/deposits?q=&show=active|all → the deposit list for admin.
export async function GET(req: Request) {
  const s = await requireStaff('manager');
  if (s instanceof Response) return s;
  const u = new URL(req.url);
  const q = cleanText(u.searchParams.get('q'), 80);
  let query = db().from('deposits').select('*').order('booking_at', { ascending: true }).limit(200);
  if (u.searchParams.get('show') !== 'all') {
    // Active: waiting or paid, plus anything from the last 2 days so nothing vanishes the moment it is used.
    query = query.or(`status.in.(open,paid,disputed),booking_at.gte.${new Date(Date.now() - 2 * 864e5).toISOString()}`);
  }
  if (q) {
    const n = Number(q.replace(/\D/g, ''));
    const like = `%${q.replace(/[%_,()]/g, ' ')}%`;
    query = query.or([`customer_name.ilike.${like}`, `customer_email.ilike.${like}`, `customer_phone.ilike.${like}`, `company_name.ilike.${like}`, `note.ilike.${like}`, ...(n ? [`deposit_no.eq.${n}`] : [])].join(','));
  }
  const { data, error } = await query;
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  return Response.json({ ok: true, deposits: (data ?? []).map(d => ({ ...d, ref: depositRef(d), url: depositUrl(d) })) });
}

// POST /api/admin/deposits → creates a deposit request and returns the link to send the customer.
export async function POST(req: Request) {
  const s = await requireStaff('manager');
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount < 10 || amount > 20000) return bad('Enter a deposit between $10 and $20,000.');
  const guests = Number(b.guests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 500) return bad('Enter the number of guests.');
  const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : '';
  const time = typeof b.time === 'string' && /^\d{2}:\d{2}$/.test(b.time) ? b.time : '';
  if (!date || !time) return bad('Enter the booking date and time.');
  if (date < sydneyToday()) return bad('The booking date is in the past.');
  const email = cleanText(b.email, 200).toLowerCase();
  if (email && !isEmail(email)) return bad('That email address does not look right.');

  const { data, error } = await db().from('deposits').insert({
    token: newDepositToken(),
    amount_cents: Math.round(amount * 100),
    booking_at: sydneyDateTimeToUtc(date, time).toISOString(),
    guests,
    note: cleanText(b.note, 200) || null,
    customer_name: cleanText(b.name, 80) || null,
    customer_email: email || null,
    customer_phone: cleanText(b.phone, 30) || null,
    created_by: s.id,
  }).select('*').single();
  if (error || !data) return bad('Could not create the deposit. Please try again.', 500);
  await logAction(data.id, s.name, 'created');
  return Response.json({ ok: true, deposit: { ...data, ref: depositRef(data), url: depositUrl(data) } });
}

function bad(error: string, status = 400) {
  return Response.json({ ok: false, error }, { status });
}
