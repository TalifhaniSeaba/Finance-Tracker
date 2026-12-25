-- Statement objects are private and scoped to the owning user and account.
drop policy if exists statements_select_own on storage.objects;
drop policy if exists statements_insert_own on storage.objects;
drop policy if exists statements_update_own on storage.objects;
drop policy if exists statements_delete_own on storage.objects;

create policy statements_select_own on storage.objects for select
using (
  bucket_id = 'statements'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.bank_accounts a
    where a.id::text = (storage.foldername(name))[2]
      and a.user_id = (select auth.uid())
  )
);

create policy statements_insert_own on storage.objects for insert
with check (
  bucket_id = 'statements'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.bank_accounts a
    where a.id::text = (storage.foldername(name))[2]
      and a.user_id = (select auth.uid())
  )
);

create policy statements_update_own on storage.objects for update
using (
  bucket_id = 'statements'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.bank_accounts a
    where a.id::text = (storage.foldername(name))[2]
      and a.user_id = (select auth.uid())
  )
)
with check (
  bucket_id = 'statements'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.bank_accounts a
    where a.id::text = (storage.foldername(name))[2]
      and a.user_id = (select auth.uid())
  )
);

create policy statements_delete_own on storage.objects for delete
using (
  bucket_id = 'statements'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.bank_accounts a
    where a.id::text = (storage.foldername(name))[2]
      and a.user_id = (select auth.uid())
  )
);
