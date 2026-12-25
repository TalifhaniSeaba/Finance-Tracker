create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default timezone('utc', now()),
  actor_id uuid,
  target_user_id uuid,
  action text not null check (action ~ '^[a-z][a-z0-9_]{1,79}$'),
  result text not null check (result in ('success', 'failure', 'denied')),
  request_id text,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists admin_audit_logs_target_time_idx
  on public.admin_audit_logs(target_user_id, occurred_at desc);
create index if not exists admin_audit_logs_action_time_idx
  on public.admin_audit_logs(action, occurred_at desc);

alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from anon, authenticated;
grant select, insert on public.admin_audit_logs to service_role;

create or replace function public.prevent_admin_audit_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'admin audit logs are append-only';
end;
$$;

drop trigger if exists admin_audit_logs_append_only on public.admin_audit_logs;
create trigger admin_audit_logs_append_only
before update or delete on public.admin_audit_logs
for each row execute function public.prevent_admin_audit_log_mutation();

create table if not exists public.admin_support_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists admin_support_notes_user_time_idx
  on public.admin_support_notes(user_id, created_at desc);

alter table public.admin_support_notes enable row level security;
revoke all on public.admin_support_notes from anon, authenticated;
grant select, insert on public.admin_support_notes to service_role;

comment on table public.admin_audit_logs is
  'Append-only security and account activity metadata. Never store credentials, statement content, or transaction details.';

create table if not exists public.admin_user_controls (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_suspended boolean not null default false,
  revoked_before timestamptz,
  updated_at timestamptz not null default timezone('utc', now()),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.admin_user_controls enable row level security;
revoke all on public.admin_user_controls from anon, authenticated;
grant select, insert, update on public.admin_user_controls to service_role;
