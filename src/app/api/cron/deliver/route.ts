import { config } from '@/lib/config';
import { db } from '@/lib/db';
import { deliverIfDue } from '@/lib/email';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Runs every morning (vercel.json) and sends gift cards scheduled for today.
export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${config.cronSecret}`) return new Response('Unauthorised', { status: 401 });
  // Keep-alive (Shawn 8 Dec): Supabase's free plan pauses projects with no activity for 7 days.
  // Ask MuMian questions usually keep it busy; this daily heartbeat row in ask_log is the safety net for quiet weeks.
  const beat = await db().from('ask_log').insert({ client_hash: 'keepalive', question: 'daily keep-alive', answered_by: 'system' });
  if (beat.error) console.error('keepalive', beat.error.message); else console.log('keepalive ok');
  await db().from('ask_log').delete().eq('client_hash', 'keepalive').lt('at', new Date(Date.now() - 2 * 864e5).toISOString());
  const { data } = await db().from('gift_cards').select('id')
    .is('delivered_at', null).eq('status', 'active').not('recipient_email', 'is', null)
    .lte('deliver_at', new Date().toISOString()).limit(200);
  const results: Record<string, number> = {};
  for (const c of data ?? []) {
    const r = await deliverIfDue(c.id);
    results[r] = (results[r] ?? 0) + 1;
  }
  return Response.json({ ok: true, results });
}
