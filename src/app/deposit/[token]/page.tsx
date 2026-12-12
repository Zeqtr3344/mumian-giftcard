import { venue } from '@/lib/config';
import { db } from '@/lib/db';
import { dollars, sydneyDate, sydneyDateTime } from '@/lib/util';
import { depositRef, policyLines, type Deposit } from '@/lib/depositInfo';
import AutoRefresh from '../../success/AutoRefresh';
import DepositForm from './DepositForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Group booking deposit', robots: { index: false, follow: false } };

export default async function DepositPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string }> }) {
  const { token } = await params;
  const back = (await searchParams).paid === '1';
  const { data: d } = /^[A-Za-z0-9_-]{16,40}$/.test(token)
    ? await db().from('deposits').select('*').eq('token', token).maybeSingle<Deposit>()
    : { data: null };

  const done = d && ['paid', 'used', 'forfeited', 'disputed'].includes(d.status);
  const closed = d && ['cancelled', 'refunded'].includes(d.status);
  const past = d && d.status === 'open' && new Date(d.booking_at) < new Date();

  return (
    <>
      <header className="top"><div className="col">
        <a className="brand" href={venue.site} aria-label={venue.name}>
          <img src={venue.depositLogo} alt={venue.name} height={44} />
          <span>GROUP BOOKING DEPOSIT</span>
        </a>
      </div></header>
      <main className="col dep">
        {!d && <><h1>This link isn&rsquo;t valid</h1><p className="muted">Please check the link, or contact us at <a href={`mailto:${venue.email}`}>{venue.email}</a>.</p></>}

        {d && (
          <section className="sum" aria-label="Your booking">
            <div className="sum-top"><span className="eyebrow">Deposit</span><span className="sum-amt num">{dollars(d.amount_cents)}</span></div>
            <div className="rows">
              <div><span className="muted">Booking</span><b>{sydneyDateTime(d.booking_at)}</b></div>
              <div><span className="muted">Guests</span><b>{d.guests}</b></div>
              {d.note && <div><span className="muted">Details</span><b style={{ whiteSpace: 'normal', textAlign: 'right' }}>{d.note}</b></div>}
              <div><span className="muted">Reference</span><b>{depositRef(d)}</b></div>
            </div>
          </section>
        )}

        {d && d.status === 'open' && back && <><AutoRefresh seconds={3} /><h1>Confirming your payment&hellip;</h1><p className="muted">This page updates by itself in a moment.</p></>}
        {d && d.status === 'open' && !back && !past && (
          <DepositForm token={d.token} amount={dollars(d.amount_cents)} venueName={venue.name} policy={policyLines()}
            prefill={{ name: d.customer_name ?? '', email: d.customer_email ?? '', phone: d.customer_phone ?? '' }} />
        )}
        {past && <><h1>This booking time has passed</h1><p className="muted">Please contact us at <a href={`mailto:${venue.email}`}>{venue.email}</a>.</p></>}
        {done && (
          <>
            <h1>Thank you, your booking is secured</h1>
            <p className="lede">We received your {dollars(d.amount_cents)} deposit{d.paid_at ? ` on ${sydneyDate(d.paid_at)}` : ''}. It comes off your bill on the day.</p>
            <p className="muted">Your deposit receipt has gone to {d.customer_email}. GST is included in your tax invoice on the day, where the deposit is deducted. To change or cancel, email <a href={`mailto:${venue.email}`}>{venue.email}</a>.</p>
            <a className="btn outline" href={venue.site}>{venue.siteLabel}</a>
          </>
        )}
        {closed && <><h1>{d.status === 'refunded' ? 'This deposit has been refunded' : 'This deposit link has been cancelled'}</h1><p className="muted">Questions? Email <a href={`mailto:${venue.email}`}>{venue.email}</a>.</p></>}
      </main>
      <footer className="foot"><div className="col">{venue.legalEntity} · ABN {venue.abn} · {venue.address}<br />Card payments are processed securely by Stripe.</div></footer>
      <style>{`
        .dep { padding-block: 26px 10px; display: flex; flex-direction: column; gap: 18px; }
        .dep h1 { font-size: 30px; line-height: 1.12; }
        .lede { font-size: 18px; }
        .sum { background: #fff; border: 1px solid var(--rule); padding: 18px 18px 6px; }
        .sum-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding-bottom: 12px; }
        .sum-amt { font-size: 40px; font-weight: 700; line-height: 1; }
        .sum .rows > div:last-child { border-bottom: 0; }
      `}</style>
    </>
  );
}
