-- Group booking deposits (Shawn, 12 Dec 2026).
-- Admin creates a request with the amount, booking time and guests; the app makes a private link;
-- the customer pays by card through Stripe and can ask for a tax invoice with their company details.
create sequence if not exists deposit_no_seq start 1001;

create table if not exists deposits (
  id uuid primary key default gen_random_uuid(),
  deposit_no bigint not null unique default nextval('deposit_no_seq'),
  token text not null unique,                       -- secret part of the customer's link
  amount_cents integer not null check (amount_cents between 1000 and 2000000),
  booking_at timestamptz not null,
  guests integer not null check (guests between 1 and 500),
  note text,                                        -- e.g. "Set menu B, private room"
  customer_name text,
  customer_email text,
  customer_phone text,
  status text not null default 'open' check (status in ('open', 'paid', 'used', 'forfeited', 'refunded', 'cancelled', 'disputed')),
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  -- payment
  stripe_session_id text,
  stripe_payment_intent text,
  paid_at timestamptz,
  -- tax invoice (optional, chosen by the customer)
  invoice_requested boolean not null default false,
  company_name text,
  company_abn text,
  company_address text,
  -- proof the customer agreed to the cancellation policy before paying
  policy_text text,
  policy_agreed_at timestamptz,
  agree_client text,                                -- hashed IP and browser, not the raw values
  -- what happened afterwards
  used_at timestamptz,
  closed_by uuid references staff(id),
  closed_reason text,
  refunded_at timestamptz,
  history jsonb not null default '[]'::jsonb        -- admin actions: [{at, by, action, detail}]
);
create index if not exists deposits_status_idx on deposits (status, booking_at);
create index if not exists deposits_pi_idx on deposits (stripe_payment_intent);
alter table deposits enable row level security;
