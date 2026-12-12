'use client';
import { useState } from 'react';

type Props = { token: string; amount: string; venueName: string; policy: string[]; prefill: { name: string; email: string; phone: string } };

export default function DepositForm({ token, amount, venueName, policy, prefill }: Props) {
  const [name, setName] = useState(prefill.name);
  const [email, setEmail] = useState(prefill.email);
  const [phone, setPhone] = useState(prefill.phone);
  const [invoice, setInvoice] = useState(false);
  const [company, setCompany] = useState('');
  const [abn, setAbn] = useState('');
  const [address, setAddress] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!agree) return setError('Please read and agree to the deposit and cancellation policy.');
    setBusy(true);
    try {
      const res = await fetch('/api/deposit/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, name, email, phone, invoice, company, abn, address, agree }),
      });
      const data = await res.json();
      if (data.ok && data.url) { window.location.href = data.url; return; }
      setError(data.error || 'Something went wrong. Please try again.');
    } catch { setError('No connection. Please try again.'); }
    setBusy(false);
  }

  return (
    <form className="stack dform" onSubmit={submit} noValidate>
      <h2>Your details</h2>
      <label className="f" htmlFor="d-name">Full name<input id="d-name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} required /></label>
      <label className="f" htmlFor="d-email">Email for your receipt<input id="d-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label className="f" htmlFor="d-phone">Mobile<input id="d-phone" type="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} required /></label>

      <label className="check" htmlFor="d-inv"><input id="d-inv" type="checkbox" checked={invoice} onChange={e => setInvoice(e.target.checked)} /><span>Add my company details to the receipt (for business bookings)</span></label>
      {invoice && (
        <div className="stack inv">
          <label className="f" htmlFor="d-co">Company name<input id="d-co" autoComplete="organization" value={company} onChange={e => setCompany(e.target.value)} /></label>
          <label className="f" htmlFor="d-abn">ABN<input id="d-abn" inputMode="numeric" placeholder="11 digits" value={abn} onChange={e => setAbn(e.target.value)} /></label>
          <label className="f" htmlFor="d-addr">Company address<input id="d-addr" autoComplete="street-address" value={address} onChange={e => setAddress(e.target.value)} /></label>
        </div>
      )}

      <h2>Deposit and cancellation policy</h2>
      <div className="policy">{policy.map((l, i) => <p key={i}>{l}</p>)}</div>
      <label className="check strong" htmlFor="d-agree"><input id="d-agree" type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>I have read and agree to the deposit and cancellation policy of {venueName}.</span></label>

      {error && <p className="err" role="alert">{error}</p>}
      <button className="btn" type="submit" disabled={busy || !agree}>{busy ? 'Opening secure payment…' : `Pay ${amount} deposit by card`}</button>
      <p className="muted small center">Card, Apple Pay or Google Pay through Stripe&rsquo;s secure payment page.</p>
      <style>{`
        .dform { gap: 14px; margin-top: 4px; }
        .dform h2 { font-size: 20px; margin-top: 8px; }
        .check { display: flex; gap: 12px; align-items: flex-start; font-size: 16px; line-height: 1.4; cursor: pointer; }
        .check input { width: 22px; height: 22px; margin: 0; flex: none; accent-color: var(--red); }
        .check.strong { font-weight: 700; background: #fff; border: 1px solid var(--rule); padding: 14px; }
        .inv { background: var(--blush); padding: 14px; }
        .policy { background: #fff; border: 1px solid var(--rule); padding: 14px 16px; font-size: 15px; line-height: 1.55; color: var(--soft); display: flex; flex-direction: column; gap: 8px; }
      `}</style>
    </form>
  );
}
