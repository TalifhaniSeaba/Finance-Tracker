alter table public.savings_goals
  add column if not exists category text not null default 'other',
  add column if not exists icon text not null default '.',
  add column if not exists priority text not null default 'medium',
  add column if not exists initial_amount numeric not null default 0,
  add column if not exists contribution_frequency text not null default 'monthly',
  add column if not exists custom_interval_days integer,
  add column if not exists contribution_amount numeric,
  add column if not exists reminder_enabled boolean not null default true,
  add column if not exists auto_enabled boolean not null default false,
  add column if not exists auto_amount numeric,
  add column if not exists auto_synced_through date,
  add column if not exists completed_at timestamptz,
  add column if not exists paused_at timestamptz;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.savings_goals'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.savings_goals drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.savings_goals
  add constraint savings_goals_status_check
    check (status = any (array['active','completed','paused','archived'])),
  add constraint savings_goals_category_check
    check (category = any (array['education','travel','technology','personal','other'])),
  add constraint savings_goals_priority_check
    check (priority = any (array['low','medium','high'])),
  add constraint savings_goals_frequency_check
    check (contribution_frequency = any (array['weekly','monthly','custom'])),
  add constraint savings_goals_contribution_amount_check
    check (contribution_amount is null or contribution_amount > 0),
  add constraint savings_goals_custom_interval_check
    check (custom_interval_days is null or custom_interval_days between 1 and 365);

create table if not exists public.goal_contributions (
  id uuid not null default gen_random_uuid(),
  goal_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind = any (array['initial','deposit','withdrawal','adjustment'])),
  source text not null default 'manual' check (source = any (array['manual','bank','auto'])),
  amount numeric not null check (amount <> 0),
  contribution_date date not null,
  note text,
  transaction_id uuid,
  created_at timestamptz not null default timezone('utc'::text, now()),
  constraint goal_contributions_pkey primary key (id),
  constraint goal_contributions_goal_id_fkey foreign key (goal_id) references public.savings_goals(id) on delete cascade,
  constraint goal_contributions_user_id_fkey foreign key (user_id) references auth.users(id),
  constraint goal_contributions_transaction_id_fkey foreign key (transaction_id) references public.transactions(id) on delete set null
);
create index if not exists goal_contributions_goal_idx on public.goal_contributions (goal_id, contribution_date desc);
create index if not exists goal_contributions_user_idx on public.goal_contributions (user_id);
create unique index if not exists goal_contributions_goal_tx_uniq
  on public.goal_contributions (goal_id, transaction_id) where transaction_id is not null;

create table if not exists public.goal_milestones (
  id uuid not null default gen_random_uuid(),
  goal_id uuid not null,
  user_id uuid not null,
  percent integer not null check (percent between 1 and 100),
  amount numeric not null check (amount >= 0),
  reached_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now()),
  constraint goal_milestones_pkey primary key (id),
  constraint goal_milestones_goal_id_fkey foreign key (goal_id) references public.savings_goals(id) on delete cascade,
  constraint goal_milestones_user_id_fkey foreign key (user_id) references auth.users(id),
  constraint goal_milestones_goal_percent_uniq unique (goal_id, percent)
);
create index if not exists goal_milestones_goal_idx on public.goal_milestones (goal_id);


alter table public.goal_contributions enable row level security;
alter table public.goal_milestones enable row level security;

create policy "own contributions" on public.goal_contributions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own milestones" on public.goal_milestones
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());