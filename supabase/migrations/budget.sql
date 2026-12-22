create table budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  income numeric(14,2) not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (user_id, month)
);

create table budget_envelopes (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null references budgets(id) on delete cascade,
  category text not null,
  kind text not null default 'flexible' check (kind in ('fixed','flexible')),
  limit_amount numeric(14,2) not null default 0 check (limit_amount >= 0),
  unique (budget_id, category)
);

create table budget_adjustments (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null references budgets(id) on delete cascade,
  from_category text not null,
  to_category text not null,
  amount numeric(14,2) not null check (amount > 0),
  reason text,
  created_at timestamptz default now()
);

create or replace function move_envelope_funds(p_budget uuid, p_from text, p_to text, p_amount numeric, p_reason text)
returns void language plpgsql as $$
begin
  update budget_envelopes set limit_amount = limit_amount - p_amount
    where budget_id = p_budget and category = p_from and limit_amount >= p_amount;
  if not found then raise exception 'Insufficient funds in source envelope'; end if;
  update budget_envelopes set limit_amount = limit_amount + p_amount
    where budget_id = p_budget and category = p_to;
  insert into budget_adjustments (budget_id, from_category, to_category, amount, reason)
    values (p_budget, p_from, p_to, p_amount, p_reason);
end $$;

alter table budgets enable row level security;
alter table budget_envelopes enable row level security;
alter table budget_adjustments enable row level security;
create policy "own budgets" on budgets for all using (auth.uid() = user_id);
create policy "own envelopes" on budget_envelopes for all
  using (exists (select 1 from budgets b where b.id = budget_id and b.user_id = auth.uid()));
create policy "own adjustments" on budget_adjustments for all
  using (exists (select 1 from budgets b where b.id = budget_id and b.user_id = auth.uid()));