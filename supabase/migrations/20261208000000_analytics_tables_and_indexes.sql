
create table if not exists public.ai_analytics_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.bank_accounts(id) on delete cascade,
  period_key text not null,
  report_data jsonb not null,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.ai_analytics_reports
  add column if not exists account_id uuid references public.bank_accounts(id) on delete cascade;

create index if not exists ai_analytics_reports_lookup_idx
  on public.ai_analytics_reports (user_id, period_key, created_at desc);

create table if not exists public.dismissed_anomalies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  dismissed_at timestamptz not null default timezone('utc', now())
);

-- Deduplicate before adding the unique index needed for upsert(onConflict: 'user_id,transaction_id').
delete from public.dismissed_anomalies a
using public.dismissed_anomalies b
where a.ctid < b.ctid
  and a.user_id = b.user_id
  and a.transaction_id = b.transaction_id;

create unique index if not exists dismissed_anomalies_user_tx_uidx
  on public.dismissed_anomalies (user_id, transaction_id);

create table if not exists public.anomalies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  anomaly_type text not null check (anomaly_type in ('large_expense', 'new_subscription', 'subscription_increase', 'unusual_frequency')),
  severity numeric not null check (severity >= 0 and severity <= 1),
  score numeric,
  explanation text,
  detected_at timestamptz not null default timezone('utc', now())
);

delete from public.anomalies a
using public.anomalies b
where a.ctid < b.ctid
  and a.user_id = b.user_id
  and a.transaction_id = b.transaction_id
  and a.anomaly_type = b.anomaly_type;

create unique index if not exists anomalies_user_tx_type_uidx
  on public.anomalies (user_id, transaction_id, anomaly_type);

create index if not exists anomalies_user_severity_idx
  on public.anomalies (user_id, severity desc);

create index if not exists transactions_user_account_date_idx
  on public.transactions (user_id, account_id, transaction_date desc);

-- Upgrade existing foreign keys to cascade cleanly when an account or transaction is deleted.
alter table public.dismissed_anomalies
  drop constraint if exists dismissed_anomalies_transaction_id_fkey,
  add constraint dismissed_anomalies_transaction_id_fkey
    foreign key (transaction_id) references public.transactions(id) on delete cascade;

alter table public.anomalies
  drop constraint if exists anomalies_transaction_id_fkey,
  add constraint anomalies_transaction_id_fkey
    foreign key (transaction_id) references public.transactions(id) on delete cascade;


alter table public.ai_analytics_reports enable row level security;
alter table public.dismissed_anomalies enable row level security;
alter table public.anomalies enable row level security;

drop policy if exists ai_analytics_reports_select_own on public.ai_analytics_reports;
create policy ai_analytics_reports_select_own on public.ai_analytics_reports
  for select using (auth.uid() = user_id);
drop policy if exists ai_analytics_reports_insert_own on public.ai_analytics_reports;
create policy ai_analytics_reports_insert_own on public.ai_analytics_reports
  for insert with check (auth.uid() = user_id);
drop policy if exists ai_analytics_reports_delete_own on public.ai_analytics_reports;
create policy ai_analytics_reports_delete_own on public.ai_analytics_reports
  for delete using (auth.uid() = user_id);

drop policy if exists dismissed_anomalies_select_own on public.dismissed_anomalies;
create policy dismissed_anomalies_select_own on public.dismissed_anomalies
  for select using (auth.uid() = user_id);
drop policy if exists dismissed_anomalies_insert_own on public.dismissed_anomalies;
create policy dismissed_anomalies_insert_own on public.dismissed_anomalies
  for insert with check (
    auth.uid() = user_id
    and exists (select 1 from public.transactions t where t.id = transaction_id and t.user_id = auth.uid())
  );
drop policy if exists dismissed_anomalies_delete_own on public.dismissed_anomalies;
create policy dismissed_anomalies_delete_own on public.dismissed_anomalies
  for delete using (auth.uid() = user_id);

drop policy if exists anomalies_select_own on public.anomalies;
create policy anomalies_select_own on public.anomalies
  for select using (auth.uid() = user_id);
drop policy if exists anomalies_insert_own on public.anomalies;
create policy anomalies_insert_own on public.anomalies
  for insert with check (
    auth.uid() = user_id
    and exists (select 1 from public.transactions t where t.id = transaction_id and t.user_id = auth.uid())
  );
drop policy if exists anomalies_delete_own on public.anomalies;
create policy anomalies_delete_own on public.anomalies
  for delete using (auth.uid() = user_id);
