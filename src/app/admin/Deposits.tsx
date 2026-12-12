'use client';
import { useCallback, useEffect, useState } from 'react';
import { post } from '../staff/PinLogin';

type Dep = {
  id: string; ref: string; url: string; amount_cents: number; booking_at: string; guests: number; note: string | null;
  customer_name: string | null; customer_email: string | null; customer_phone: string | null; status: string;
  created_at: string; paid_at: string | null; invoice_requested: boolean; company_name: string | null; company_abn: string | null;
  company_address: string | null; policy_agreed_at: string | null; closed_reason: string | null; refunded_at: string | null;
  history: { at: string; by: string; action: string; detail?: string }[];
};

const money = (c: number) => (c / 100).toLocaleString('en-AU', { style: 'currency', currency: 'AUD' });
const when = (s: string) => new Date(s).toLocaleString('en-AU', { timeZone: 'Australia/Sydney', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STATUS: Record<string, [string, string]> = {
  open: ['Waiting for payment', 'warn'], paid: ['Paid', 'ok'], used: ['Used on bill', 'mute'], forfeited: ['Forfeited', 'mute'],
  refunded: ['Refunded', 'mute'], cancelled: ['Link cancelled', 'mute'], disputed: ['Disputed', 'bad'],
};
const todayYmd = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
const sydYmdHm = (iso: string) => {
  const d = new Date(iso);
  return [d.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' }), d.toLocaleTimeString('en-GB', { timeZone: 'Australia/Sydney', hour: '2-digit', minute: '2-digit' })];
};

/** Copies text. Falls back to the old selection method where the clipboard API is blocked (some in-app browsers). */
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
  } catch { return false; }
}

export default function Deposits({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [rows, setRows] = useState<Dep[]>([]);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<Dep | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await fetch(`/api/admin/deposits?q=${encodeURIComponent(q)}&show=${all ? 'all' : 'active'}`).then(r => r.json()).catch(() => ({}));
    if (d.error === 'Please log in again') return onLoggedOut();
    if (d.ok) setRows(d.deposits);
  }, [q, all, onLoggedOut]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const waiting = rows.filter(r => r.status === 'open');
  const paid = rows.filter(r => r.status === 'paid');
  const cur = rows.find(r => r.id === open) ?? null;

  return (
    <>
      <div className="tiles">
        <div className="tile hl"><span className="eyebrow">Paid, still to come</span><span className="v">{money(paid.reduce((a, r) => a + r.amount_cents, 0))}</span><span className="muted xs">{paid.length} booking{paid.length === 1 ? '' : 's'} · take off the bill on the day</span></div>
        <div className="tile"><span className="eyebrow">Waiting for payment</span><span className="v">{waiting.length}</span><span className="muted xs">links sent, not paid yet</span></div>
      </div>

      <div className="bar">
        <input className="in grow" id="dep-search" placeholder="Search name, company, phone or reference" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn sm" onClick={() => { setCreating(!creating); setMade(null); }}>New deposit request</button>
        <label className="xs muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Show past and closed</label>
      </div>

      {creating && !made && <NewDeposit onMade={d => { setMade(d); load(); }} onCancel={() => setCreating(false)} />}
      {made && <LinkReady d={made} onClose={() => { setMade(null); setCreating(false); }} />}
      {cur && <DepositPanel d={cur} onClose={() => setOpen(null)} onChanged={load} />}

      <div className="scroll-x">
        <table className="t">
          <thead><tr><th>Booking</th><th>Customer</th><th className="r">Deposit</th><th>Status</th><th className="hide-sm">Ref</th></tr></thead>
          <tbody>
            {rows.map(r => {
              const [label, cls] = STATUS[r.status] ?? [r.status, 'mute'];
              return (
                <tr key={r.id} className="clickrow" onClick={() => setOpen(r.id)}>
                  <td><b>{when(r.booking_at)}</b><br /><span className="muted xs">{r.guests} guests{r.note ? ` · ${r.note}` : ''}</span></td>
                  <td>{r.customer_name ?? <span className="muted">Not filled in yet</span>}{r.company_name ? <><br /><span className="muted xs">{r.company_name}</span></> : null}</td>
                  <td className="r"><b>{money(r.amount_cents)}</b></td>
                  <td><span className={`pill ${cls}`}>{label}</span></td>
                  <td className="hide-sm muted">{r.ref}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={5} className="muted">No deposits yet. Press &ldquo;New deposit request&rdquo; to make a payment link for a group booking.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function NewDeposit({ onMade, onCancel }: { onMade: (d: Dep) => void; onCancel: () => void }) {
  const [f, setF] = useState({ amount: '', date: '', time: '18:30', guests: '', note: '', name: '', email: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    const d = await post('/api/admin/deposits', { ...f, amount: Number(f.amount), guests: Number(f.guests) });
    setBusy(false);
    if (d.ok) onMade(d.deposit); else setError(d.error || 'Could not create it');
  }
  return (
    <form className="sheet" onSubmit={go}>
      <h2>New deposit request</h2>
      <p className="muted small">Set the amount for this booking. You get a private link to send to the customer; they can only pay this amount.</p>
      <div className="g2">
        <label className="f" htmlFor="nd-amount">Deposit amount ($)<input id="nd-amount" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="300" /></label>
        <label className="f" htmlFor="nd-guests">Number of guests<input id="nd-guests" inputMode="numeric" value={f.guests} onChange={set('guests')} placeholder="20" /></label>
        <label className="f" htmlFor="nd-date">Booking date<input id="nd-date" type="date" min={todayYmd()} value={f.date} onChange={set('date')} /></label>
        <label className="f" htmlFor="nd-time">Booking time<input id="nd-time" type="time" value={f.time} onChange={set('time')} /></label>
      </div>
      <label className="f" htmlFor="nd-note">Details for the customer (optional)<input id="nd-note" value={f.note} onChange={set('note')} placeholder="Set menu B, private room" /></label>
      <p className="muted xs" style={{ margin: 0 }}>Optional: fill in the customer if you know them. They can change these before paying.</p>
      <div className="g2">
        <label className="f" htmlFor="nd-name">Customer name<input id="nd-name" value={f.name} onChange={set('name')} /></label>
        <label className="f" htmlFor="nd-phone">Mobile<input id="nd-phone" type="tel" value={f.phone} onChange={set('phone')} /></label>
      </div>
      <label className="f" htmlFor="nd-email">Email<input id="nd-email" type="email" value={f.email} onChange={set('email')} /></label>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="bar"><button className="btn sm" disabled={busy}>{busy ? 'Creating…' : 'Create payment link'}</button><button type="button" className="btn ghost sm" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function LinkReady({ d, onClose }: { d: Dep; onClose: () => void }) {
  const [copied, setCopied] = useState('');
  const msg = `Hi${d.customer_name ? ` ${d.customer_name}` : ''}, thank you for your group booking on ${when(d.booking_at)} for ${d.guests} guests. To secure it, please pay the ${money(d.amount_cents)} deposit here: ${d.url}`;
  const copy = async (text: string, what: string) => setCopied((await copyText(text)) ? what : 'Copy did not work here: press and hold the link to copy it, or tap Open link');
  return (
    <div className="sheet">
      <h2>Payment link ready · {d.ref}</h2>
      <p className="small">Send this to the customer by text, WhatsApp, WeChat or email.</p>
      <div className="reveal" style={{ wordBreak: 'break-all', userSelect: 'all' }}><a href={d.url} target="_blank" rel="noopener">{d.url}</a></div>
      <div className="bar">
        <button className="btn sm" onClick={() => copy(d.url, 'Link copied')}>Copy link</button>
        <button className="btn outline sm" onClick={() => copy(msg, 'Message copied')}>Copy message with link</button>
        {typeof navigator !== 'undefined' && 'share' in navigator && <button className="btn outline sm" onClick={() => navigator.share({ text: msg }).catch(() => {})}>Share…</button>}
        <a className="btn ghost sm" href={d.url} target="_blank" rel="noopener">Open link</a>
        <button className="btn ghost sm" onClick={onClose}>Done</button>
      </div>
      {copied && <p className="ok-msg small">{copied}</p>}
      <p className="muted xs" style={{ margin: 0 }}>{msg}</p>
    </div>
  );
}

function DepositPanel({ d, onClose, onChanged }: { d: Dep; onClose: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [mode, setMode] = useState<'none' | 'forfeit' | 'refund' | 'move' | 'cancel'>('none');
  const [reason, setReason] = useState('');
  const [ymd, hm] = sydYmdHm(d.booking_at);
  const [date, setDate] = useState(ymd);
  const [time, setTime] = useState(hm);
  const [guests, setGuests] = useState(String(d.guests));
  const [label, cls] = STATUS[d.status] ?? [d.status, 'mute'];

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true); setMsg('');
    const r = await post('/api/admin/deposits/action', { id: d.id, action, reason, ...extra });
    setBusy(false);
    if (r.ok) { setMode('none'); setReason(''); setMsg('Saved'); onChanged(); } else setMsg(r.error || 'Could not save');
  }
  const copy = async () => setMsg((await copyText(d.url)) ? 'Link copied' : d.url);

  return (
    <div className="sheet">
      <div className="bar"><h2 style={{ flex: 1 }}>{d.ref} · {money(d.amount_cents)}</h2><span className={`pill ${cls}`}>{label}</span><button className="lnk" onClick={onClose}>Close</button></div>
      <div className="g2 small">
        <div><span className="muted">Booking</span><br /><b>{when(d.booking_at)} · {d.guests} guests</b>{d.note && <><br />{d.note}</>}</div>
        <div><span className="muted">Customer</span><br /><b>{d.customer_name ?? '—'}</b><br />{d.customer_phone ?? ''}{d.customer_email ? <> · {d.customer_email}</> : null}</div>
        {d.invoice_requested && <div><span className="muted">Company on receipt</span><br /><b>{d.company_name}</b><br />ABN {d.company_abn}<br />{d.company_address}</div>}
        <div><span className="muted">Paid</span><br />{d.paid_at ? when(d.paid_at) : 'Not yet'}{d.policy_agreed_at && <><br /><span className="muted xs">Agreed to policy {when(d.policy_agreed_at)}</span></>}</div>
      </div>
      {d.closed_reason && <p className="small"><span className="muted">Reason:</span> {d.closed_reason}</p>}

      <div className="bar">
        {d.status === 'open' && <><button className="btn sm" onClick={copy}>Copy payment link</button><button className="btn ghost sm" onClick={() => setMode('cancel')}>Cancel link</button></>}
        {d.status === 'paid' && <><button className="btn sm" disabled={busy} onClick={() => act('used')}>Used on the bill</button><button className="btn outline sm" onClick={() => setMode('forfeit')}>Late cancel / no-show</button></>}
        {['open', 'paid'].includes(d.status) && <button className="btn ghost sm" onClick={() => setMode('move')}>Change date</button>}
        {['paid', 'forfeited'].includes(d.status) && <button className="btn ghost sm" onClick={() => setMode('refund')}>Refund</button>}
        {['used', 'forfeited'].includes(d.status) && <button className="btn ghost sm" disabled={busy} onClick={() => act('reopen')}>Undo</button>}
        {d.paid_at && <a className="btn ghost sm" href={`/api/admin/deposits/evidence?id=${d.id}`} target="_blank" rel="noopener">Dispute evidence</a>}
      </div>

      {mode === 'forfeit' && (
        <div className="stack">
          <label className="f" htmlFor="dp-reason">Reason (kept on record)<input id="dp-reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Cancelled by email 20 hours before" /></label>
          <div className="bar"><button className="btn sm" disabled={busy || !reason} onClick={() => act('forfeit')}>Keep the deposit</button><button className="btn ghost sm" onClick={() => setMode('none')}>Back</button></div>
        </div>
      )}
      {mode === 'refund' && (
        <div className="stack">
          <p className="note">This refunds the full {money(d.amount_cents)} to the customer&rsquo;s card through Stripe. It can&rsquo;t be undone.</p>
          <label className="f" htmlFor="dp-rr">Reason (optional)<input id="dp-rr" value={reason} onChange={e => setReason(e.target.value)} placeholder="Cancelled 3 days before" /></label>
          <div className="bar"><button className="btn sm" disabled={busy} onClick={() => act('refund')}>{busy ? 'Refunding…' : `Refund ${money(d.amount_cents)}`}</button><button className="btn ghost sm" onClick={() => setMode('none')}>Back</button></div>
        </div>
      )}
      {mode === 'cancel' && (
        <div className="stack">
          <p className="small">The customer will no longer be able to pay with this link.</p>
          <div className="bar"><button className="btn sm" disabled={busy} onClick={() => act('cancel')}>Cancel the link</button><button className="btn ghost sm" onClick={() => setMode('none')}>Back</button></div>
        </div>
      )}
      {mode === 'move' && (
        <div className="stack">
          <div className="g2">
            <label className="f" htmlFor="dp-date">New date<input id="dp-date" type="date" min={todayYmd()} value={date} onChange={e => setDate(e.target.value)} /></label>
            <label className="f" htmlFor="dp-time">Time<input id="dp-time" type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
            <label className="f" htmlFor="dp-guests">Guests<input id="dp-guests" inputMode="numeric" value={guests} onChange={e => setGuests(e.target.value)} /></label>
          </div>
          <div className="bar"><button className="btn sm" disabled={busy} onClick={() => act('move', { date, time, guests: Number(guests) })}>Save new date</button><button className="btn ghost sm" onClick={() => setMode('none')}>Back</button></div>
        </div>
      )}
      {msg && <p className="small ok-msg" style={{ wordBreak: 'break-all' }}>{msg}</p>}
      {d.history?.length > 0 && <p className="muted xs" style={{ margin: 0 }}>{d.history.map(h => `${when(h.at)} ${h.action} (${h.by})${h.detail ? `: ${h.detail}` : ''}`).join(' · ')}</p>}
    </div>
  );
}
