import { db } from '@/lib/db';
import { requireStaff } from '@/lib/session';
import { stripe } from '@/lib/stripe';
import { cleanText, sydneyToday } from '@/lib/util';
import { logAction, sydneyDateTimeToUtc, type Deposit } from '@/lib/deposits';

export const runtime = 'nodejs';

// POST /api/admin/deposits/action { id, action, reason?, date?, time? }
// used: taken off the bill · forfeit: late cancel or no-show · refund: full refund to the card
// cancel: close a link that was never paid · move: change the booking date and time
export async function POST(req: Request) {
  const s = await requireStaff('manager');
  if (s instanceof Response) return s;
  const b = await req.json().catch(() => ({}));
  const { data: d } = await db().from('deposits').select('*').eq('id', String(b.id)).maybeSingle<Deposit>();
  if (!d) return bad('Deposit not found', 404);
  const reason = cleanText(b.reason, 200);
  const now = new Date().toISOString();

  const set = async (from: Deposit['status'][], patch: Record<string, unknown>, label: string) => {
    const { data, error } = await db().from('deposits').update(patch).eq('id', d.id).in('status', from).select('id').maybeSingle();
    if (error) return bad(error.message, 500);
    if (!data) return bad('This deposit has changed. Refresh and try again.', 409);
    await logAction(d.id, s.name, label, reason || undefined);
    return Response.json({ ok: true });
  };

  switch (b.action) {
    case 'used':
      return set(['paid'], { status: 'used', used_at: now, closed_by: s.id }, 'used on the bill');
    case 'forfeit':
      if (!reason) return bad('Add a short reason, for example "Cancelled by email 20 hours before".');
      return set(['paid'], { status: 'forfeited', closed_by: s.id, closed_reason: reason }, 'forfeited');
    case 'cancel':
      return set(['open'], { status: 'cancelled', closed_by: s.id, closed_reason: reason || null }, 'link cancelled');
    case 'reopen':
      return set(['used', 'forfeited'], { status: 'paid', used_at: null, closed_by: null, closed_reason: null }, 'put back to paid');
    case 'move': {
      const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : '';
      const time = typeof b.time === 'string' && /^\d{2}:\d{2}$/.test(b.time) ? b.time : '';
      if (!date || !time) return bad('Enter the new date and time.');
      if (date < sydneyToday()) return bad('The new date is in the past.');
      const guests = Number(b.guests) || d.guests;
      return set(['open', 'paid'], { booking_at: sydneyDateTimeToUtc(date, time).toISOString(), guests }, 'moved');
    }
    case 'refund': {
      if (!d.stripe_payment_intent) return bad('No card payment found for this deposit.');
      if (!['paid', 'forfeited'].includes(d.status)) return bad('Only paid deposits can be refunded.');
      try {
        await stripe().refunds.create({ payment_intent: d.stripe_payment_intent, metadata: { deposit_id: d.id, by: s.name } }, { idempotencyKey: `deposit-refund-${d.id}` });
      } catch (e) {
        return bad(`Stripe could not refund it: ${(e as Error).message}`, 502);
      }
      return set(['paid', 'forfeited'], { status: 'refunded', refunded_at: now, closed_by: s.id, closed_reason: reason || null }, 'refunded');
    }
  }
  return bad('Unknown action');
}

function bad(error: string, status = 400) {
  return Response.json({ ok: false, error }, { status });
}
