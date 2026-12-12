import 'server-only';
import { config } from './config';

/** Sends one text through Twilio, if a Twilio account is set up (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM). */
export async function sendSms(to: string, body: string): Promise<boolean> {
  const t = config.twilio;
  if (!t) return false;
  // Australian mobiles: 0412 345 678 → +61412345678
  const num = to.startsWith('+') ? to : to.replace(/^0/, '+61');
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${t.sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${t.sid}:${t.token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: num, From: t.from, Body: body.slice(0, 300) }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}
