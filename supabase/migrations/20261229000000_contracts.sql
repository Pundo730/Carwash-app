-- Contract reader: the owner uploads a contract, Claude reads it and lists the risks,
-- and the owner is told ahead of the end date and the last day to give notice.
-- Contracts are private to the owner. Supervisors can see other alerts, but not these.

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  counterparty text,
  file_paths text[] not null check (cardinality(file_paths) between 1 and 20),
  status text not null default 'reading' check (status in ('reading', 'done', 'failed')),
  error text,
  read_started_at timestamptz not null default now(),
  start_date date,
  end_date date,
  notice_count int check (notice_count between 1 and 1000),
  notice_unit text check (notice_unit in ('days', 'weeks', 'months')),
  -- Last day to give notice, worked out here so it always follows the dates above.
  notice_by date generated always as ((end_date - case notice_unit
    when 'days' then make_interval(days => notice_count)
    when 'weeks' then make_interval(weeks => notice_count)
    when 'months' then make_interval(months => notice_count) end)::date) stored,
  auto_renews boolean not null default false,
  dates_confirmed boolean not null default false,  -- the owner has checked the dates against the paper
  report jsonb,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  check ((notice_count is null) = (notice_unit is null))
);

-- One row per notice sent, so the same one never goes out twice. If a date is corrected, notices start again.
create table public.contract_notices (
  contract_id uuid not null references public.contracts(id),
  event text not null check (event in ('end', 'notice')),
  event_date date not null,
  days_before int not null,
  sent_at timestamptz not null default now(),
  primary key (contract_id, event, event_date, days_before)
);

create trigger audit_contracts after insert or update of title, end_date, notice_count, notice_unit, dates_confirmed, archived_at
  on public.contracts for each row execute function public.audit();
create trigger no_delete_contracts before delete on public.contracts for each row execute function public.no_delete();

-- ---------------------------------------------------------------- owner's actions
create function public.add_contract(p_title text, p_paths text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner(); v_id uuid; p text;
begin
  if coalesce(cardinality(p_paths), 0) not between 1 and 20 then raise exception 'Add one PDF, or up to 20 photos.'; end if;
  foreach p in array p_paths loop
    if not exists (select 1 from storage.objects where bucket_id = 'contracts' and name = p) then
      raise exception 'The file didn''t upload. Try again.';
    end if;
  end loop;
  insert into public.contracts (title, file_paths, created_by, read_started_at)
  values (left(coalesce(nullif(trim(p_title), ''), 'Contract'), 80), p_paths, me, '-infinity')
  returning id into v_id;
  return v_id;
end $$;

-- Claims a contract for reading, so two taps don't pay for two readings.
-- A reading that stopped without finishing can be started again after 7 minutes.
create function public.start_contract_reading(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner();
  update public.contracts set status = 'reading', error = null, read_started_at = now()
  where id = p_id and (status <> 'reading' or read_started_at < now() - interval '7 minutes');
  if not found then raise exception 'This contract is already being read.'; end if;
end $$;

create function public.save_contract_dates(p_id uuid, p_title text, p_end date, p_notice_count int, p_notice_unit text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner();
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'Enter a name for the contract.'; end if;
  if p_notice_count is not null and p_notice_count not between 1 and 1000 then raise exception 'Check the notice period.'; end if;
  update public.contracts set title = left(trim(p_title), 80), end_date = p_end, notice_count = p_notice_count,
    notice_unit = case when p_notice_count is not null then p_notice_unit end, dates_confirmed = true
  where id = p_id;
  if not found then raise exception 'Contract not found.'; end if;
end $$;

create function public.archive_contract(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_owner();
  update public.contracts set archived_at = case when p_archived then now() end where id = p_id;
  if not found then raise exception 'Contract not found.'; end if;
end $$;

-- ---------------------------------------------------------------- internal
-- Called by the read-contract function with the service key. Dates the owner has checked are never overwritten.
create function public.finish_contract_reading(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c public.contracts; v_high int;
begin
  update public.contracts set
    status = 'done', error = null, report = p, counterparty = left(p->>'counterparty', 120),
    start_date = (p->>'start_date')::date, auto_renews = coalesce((p->>'auto_renews')::boolean, false),
    title = case when dates_confirmed then title else left(coalesce(nullif(trim(p->>'title'), ''), title), 80) end,
    end_date = case when dates_confirmed then end_date else (p->>'end_date')::date end,
    notice_count = case when dates_confirmed then notice_count else (p->>'notice_count')::int end,
    notice_unit = case when dates_confirmed then notice_unit else p->>'notice_unit' end
  where id = p_id returning * into c;
  if not found then raise exception 'Contract not found.'; end if;
  select count(*) into v_high from jsonb_array_elements(p->'findings') f where f->>'severity' = 'high';
  -- In the app only: the owner is usually watching the screen, so this one isn't texted.
  insert into public.alerts (kind, body) values ('contract', c.title || ' has been read. Points to look at: '
    || jsonb_array_length(p->'findings') || ', serious: ' || v_high || '. '
    || case when c.end_date is null then 'No end date was found, so set one if you want reminders.'
       else 'It ends on ' || to_char(c.end_date, 'FMDD Mon YYYY') || '. Check that date against the contract.' end);
end $$;

-- Runs every morning. Notices go out 90, 60, 30, 14, 7 and 1 days ahead, and on the day.
-- If a morning is missed, or a contract is added late, the owner gets one notice, not a backlog.
create function public.queue_contract_notices() returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_left int; v_step int; v_when text; v_day text;
begin
  for r in
    select c.*, e.event, e.event_date from public.contracts c
    cross join lateral (values ('notice', c.notice_by), ('end', c.end_date)) e(event, event_date)
    where c.archived_at is null and e.event_date is not null
    order by e.event_date
  loop
    v_left := r.event_date - public.local_now()::date;
    continue when v_left < 0 and r.event = 'notice';
    select min(d) into v_step from unnest(array[0, 1, 7, 14, 30, 60, 90]) d where d >= v_left;
    continue when v_step is null;
    insert into public.contract_notices (contract_id, event, event_date, days_before)
    values (r.id, r.event, r.event_date, v_step) on conflict do nothing;
    continue when not found;

    v_day := to_char(r.event_date, 'FMDD Mon YYYY');
    v_when := case when v_left = 0 then 'today' when v_left = 1 then 'tomorrow' else 'in ' || v_left || ' days' end;
    perform public.owner_alert('contract', case
      when r.event = 'notice' then 'Contract "' || r.title || '": the last day to give notice is ' || v_when || ' (' || v_day || ').'
        || case when r.auto_renews then ' It renews by itself if you do nothing.' else '' end
      when v_left < 0 then 'Contract "' || r.title || '" reached its end date on ' || v_day || '.'
        || case when r.auto_renews then ' It may have renewed by itself.' else '' end
      else 'Contract "' || r.title || '" ' || case when r.auto_renews then 'renews by itself ' else 'expires ' end || v_when || ' (' || v_day || ').'
      end || case when r.dates_confirmed then '' else ' You haven''t checked this date yet: open Contracts in the app.' end);
  end loop;
end $$;

-- ---------------------------------------------------------------- keep contracts private to the owner
drop policy alerts_read on public.alerts;
create policy alerts_read on public.alerts for select to authenticated
  using (public.is_manager() and (kind <> 'contract' or public.is_owner()));
drop policy outbox_read on public.outbox;
create policy outbox_read on public.outbox for select to authenticated
  using (public.is_manager() and (purpose <> 'owner_contract' or public.is_owner()));

-- A supervisor opening Alerts must not mark the owner's contract alerts as seen.
create or replace function public.mark_alerts_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_manager();
  update public.alerts set seen = true where not seen and kind <> 'approval' and (kind <> 'contract' or public.is_owner());
end $$;

alter table public.contracts enable row level security;
alter table public.contract_notices enable row level security;
create policy contracts_read on public.contracts for select to authenticated using (public.is_owner());
revoke all on public.contracts, public.contract_notices from anon, authenticated;
grant select on public.contracts to authenticated;
grant all on public.contracts, public.contract_notices to service_role;

revoke execute on function public.add_contract(text, text[]), public.start_contract_reading(uuid),
  public.save_contract_dates(uuid, text, date, int, text), public.archive_contract(uuid, boolean),
  public.finish_contract_reading(uuid, jsonb), public.queue_contract_notices() from public, anon, authenticated;
grant execute on function public.add_contract(text, text[]), public.start_contract_reading(uuid),
  public.save_contract_dates(uuid, text, date, int, text), public.archive_contract(uuid, boolean) to authenticated;
grant execute on function public.finish_contract_reading(uuid, jsonb), public.queue_contract_notices() to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contracts', 'contracts', false, 10485760, array['application/pdf', 'image/jpeg']) on conflict (id) do nothing;
create policy contracts_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'contracts' and public.is_owner());
create policy contracts_files_read on storage.objects for select to authenticated
  using (bucket_id = 'contracts' and public.is_owner());

-- ---------------------------------------------------------------- run the check every day at 8 AM Nairobi time (05:00 UTC)
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('carwash-contract-notices', '0 5 * * *', 'select public.queue_contract_notices()');
exception when others then
  raise warning 'Contract notices are not scheduled (%). Follow the contracts step in SETUP.md.', sqlerrm;
end $$;
