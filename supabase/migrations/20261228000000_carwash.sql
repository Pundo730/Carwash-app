-- Carwash system: database, security rules and business logic.
-- Every change to money, prices, jobs and stock goes through the functions below,
-- so staff phones can read data but cannot edit or delete records directly.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- types
create type public.staff_role as enum ('owner', 'supervisor', 'cashier', 'washer');
create type public.job_status as enum ('received', 'ready', 'paid', 'cancelled');
create type public.pay_method as enum ('cash', 'mpesa');

-- ---------------------------------------------------------------- tables
create table public.staff (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null check (length(trim(full_name)) > 1),
  phone text not null unique,
  role public.staff_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  business_name text not null default 'Our Carwash',
  commission_pct numeric(5,2) not null default 30 check (commission_pct between 0 and 100),
  owner_alert_phone text,
  owner_sms_per_car boolean not null default true,
  owner_daily_summary boolean not null default true,
  customer_sms boolean not null default true,
  mpesa_auto boolean not null default false,
  open_hour int not null default 7 check (open_hour between 0 and 23),
  close_hour int not null default 19 check (close_hour between 1 and 24),
  timezone text not null default 'Africa/Nairobi'
);
insert into public.settings default values;

create table public.vehicle_types (
  id serial primary key,
  name text not null unique,
  sort int not null default 0,
  active boolean not null default true
);
insert into public.vehicle_types (name, sort) values ('Saloon', 1), ('SUV', 2), ('Van / Matatu', 3), ('Pickup', 4), ('Lorry', 5);

create table public.services (
  id serial primary key,
  name text not null unique,
  sort int not null default 0,
  active boolean not null default true
);

create table public.service_prices (
  service_id int not null references public.services(id),
  vehicle_type_id int not null references public.vehicle_types(id),
  price numeric(10,2) not null check (price >= 0),
  primary key (service_id, vehicle_type_id)
);

create table public.price_changes (
  id bigserial primary key,
  service_id int not null references public.services(id),
  vehicle_type_id int references public.vehicle_types(id),
  old_price numeric(10,2),
  new_price numeric(10,2),
  note text,
  changed_by uuid references public.staff(id),
  changed_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  plate text not null unique,          -- normalised: upper case, no spaces
  plate_display text not null,
  name text not null,
  phone text not null,
  vehicle_type_id int references public.vehicle_types(id),
  visits int not null default 0,
  total_spent numeric(12,2) not null default 0,
  first_visit timestamptz not null default now(),
  last_visit timestamptz
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  job_no bigint generated always as identity unique,
  customer_id uuid not null references public.customers(id),
  plate text not null,
  customer_name text not null,
  customer_phone text not null,
  vehicle_type_id int not null references public.vehicle_types(id),
  service_id int not null references public.services(id),
  list_price numeric(10,2) not null,
  price numeric(10,2) not null,
  status public.job_status not null default 'received',
  key_location text,
  washers text,                         -- first names, for showing on the car's card
  photo_in text not null,
  photo_out text,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  ready_by uuid references public.staff(id),
  ready_at timestamptz,
  paid_by uuid references public.staff(id),
  paid_at timestamptz,
  payment_method public.pay_method,
  mpesa_code text unique,
  cancelled_by uuid references public.staff(id),
  cancelled_at timestamptz,
  cancel_reason text,
  discount_amount numeric(10,2),
  discount_reason text,
  discount_status text check (discount_status in ('pending', 'approved', 'declined')),
  discount_decided_by uuid references public.staff(id),
  discount_decided_at timestamptz
);
create index jobs_created_at_idx on public.jobs (created_at desc);
create index jobs_status_idx on public.jobs (status);

create table public.job_workers (
  job_id uuid not null references public.jobs(id),
  staff_id uuid not null references public.staff(id),
  commission numeric(10,2),
  primary key (job_id, staff_id)
);

create table public.commission_payouts (
  id bigserial primary key,
  staff_id uuid not null references public.staff(id),
  amount numeric(10,2) not null check (amount > 0),
  method public.pay_method not null,
  note text,
  paid_by uuid not null references public.staff(id),
  paid_at timestamptz not null default now()
);

create table public.cash_ups (
  id bigserial primary key,
  staff_id uuid not null references public.staff(id),
  expected numeric(12,2) not null,
  counted numeric(12,2) not null,
  created_at timestamptz not null default now()
);

create table public.mpesa_transactions (
  id uuid primary key default gen_random_uuid(),
  trans_id text not null unique,
  amount numeric(12,2) not null,
  msisdn text,
  first_name text,
  bill_ref text,
  trans_time timestamptz,
  raw jsonb,
  received_at timestamptz not null default now(),
  job_id uuid unique references public.jobs(id)
);

create table public.alerts (
  id bigserial primary key,
  kind text not null,  -- car, approval, warning, stock, cash, price, cancel, payment, staff
  body text not null,
  job_id uuid references public.jobs(id),
  created_at timestamptz not null default now(),
  seen boolean not null default false
);
create index alerts_created_at_idx on public.alerts (created_at desc);

create table public.outbox (
  id bigserial primary key,
  channel text not null default 'sms' check (channel in ('sms', 'whatsapp')),
  to_phone text not null,
  body text not null,
  purpose text not null,
  job_id uuid references public.jobs(id),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  attempts int not null default 0,
  provider_ref text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_status_idx on public.outbox (status, created_at);

-- stock
create table public.stock_items (
  id serial primary key,
  name text not null unique,
  unit text not null,
  qty numeric(12,2) not null default 0,
  reorder_level numeric(12,2) not null default 0,
  active boolean not null default true
);

create table public.service_usage (
  service_id int not null references public.services(id),
  stock_item_id int not null references public.stock_items(id),
  amount numeric(10,2) not null check (amount > 0),
  primary key (service_id, stock_item_id)
);

create table public.stock_movements (
  id bigserial primary key,
  stock_item_id int not null references public.stock_items(id),
  kind text not null check (kind in ('delivery', 'usage', 'count_adjust')),
  qty numeric(12,2) not null,  -- positive adds stock, negative removes it
  job_id uuid references public.jobs(id),
  note text,
  created_by uuid references public.staff(id),
  created_at timestamptz not null default now()
);
create index stock_movements_item_time_idx on public.stock_movements (stock_item_id, created_at desc);

create table public.stock_counts (
  id bigserial primary key,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
create table public.stock_count_lines (
  count_id bigint not null references public.stock_counts(id),
  stock_item_id int not null references public.stock_items(id),
  expected numeric(12,2) not null,
  counted numeric(12,2) not null,
  primary key (count_id, stock_item_id)
);

-- ---------------------------------------------------------------- helpers
create function public.my_role() returns public.staff_role
language sql stable security definer set search_path = public as $$
  select role from public.staff where id = auth.uid() and active
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null
$$;

create function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'owner', false)
$$;

create function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('owner', 'supervisor'), false)
$$;

create function public.require_staff() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Please sign in with an active staff account.'; end if;
  return auth.uid();
end $$;

create function public.require_owner() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the owner can do this.'; end if;
  return auth.uid();
end $$;

create function public.require_manager() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Only the owner or a supervisor can do this.'; end if;
  return auth.uid();
end $$;

create function public.norm_plate(p text) returns text
language sql immutable as $$ select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

create function public.ksh(n numeric) returns text
language sql immutable as $$ select 'KSh ' || to_char(round(coalesce(n, 0)), 'FM999,999,999,990') $$;

create function public.num(n numeric) returns text
language sql immutable as $$ select trim(trailing '.' from trim(trailing '0' from to_char(coalesce(n, 0), 'FM999999999990.99'))) $$;

create function public.local_now() returns timestamp
language sql stable security definer set search_path = public as $$
  select now() at time zone (select timezone from public.settings where id = 1)
$$;

-- Start of today in the business's time zone, as a timestamptz.
create function public.local_day_start(d date default null) returns timestamptz
language sql stable security definer set search_path = public as $$
  select (coalesce(d, public.local_now()::date))::timestamp at time zone (select timezone from public.settings where id = 1)
$$;

create function public.first_name(full_name text) returns text
language sql immutable as $$ select split_part(trim(full_name), ' ', 1) $$;

create function public.staff_name(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from public.staff where id = p_id), 'Unknown')
$$;

-- Kenyan numbers to +2547XXXXXXXX form; returns null if it doesn't look valid.
create function public.norm_phone(p text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  if d ~ '^0[17][0-9]{8}$' then return '+254' || substr(d, 2); end if;
  if d ~ '^254[17][0-9]{8}$' then return '+' || d; end if;
  if d ~ '^[17][0-9]{8}$' then return '+254' || d; end if;
  return null;
end $$;

create function public.queue_sms(p_phone text, p_body text, p_purpose text, p_job uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare ph text := public.norm_phone(p_phone);
begin
  if ph is null then return; end if;
  insert into public.outbox (to_phone, body, purpose, job_id) values (ph, left(p_body, 459), p_purpose, p_job);
end $$;

create function public.owner_alert(p_kind text, p_body text, p_job uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare s public.settings;
begin
  select * into s from public.settings where id = 1;
  insert into public.alerts (kind, body, job_id) values (p_kind, p_body, p_job);
  if s.owner_alert_phone is not null and (p_kind <> 'car' or s.owner_sms_per_car)
     and p_kind not in ('price', 'payment', 'staff', 'info') then
    perform public.queue_sms(s.owner_alert_phone, p_body, 'owner_' || p_kind, p_job);
  end if;
end $$;

-- ---------------------------------------------------------------- jobs
create function public.create_job(
  p_plate text, p_name text, p_phone text, p_vehicle_type_id int, p_service_id int,
  p_workers uuid[], p_key text, p_photo_in text,
  p_discount numeric default null, p_discount_reason text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_staff();
  s public.settings;
  v_plate text := public.norm_plate(p_plate);
  v_price numeric;
  v_cust uuid;
  v_job uuid;
  v_hour int;
  w uuid;
begin
  select * into s from public.settings where id = 1;
  if length(v_plate) < 4 then raise exception 'Enter the number plate.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the owner''s name.'; end if;
  if public.norm_phone(p_phone) is null then raise exception 'Enter a valid Kenyan phone number, like 0712 345 678.'; end if;
  if coalesce(array_length(p_workers, 1), 0) = 0 then raise exception 'Pick at least one washer.'; end if;
  if coalesce(p_photo_in, '') !~ '^jobs/' then raise exception 'Take the arrival photo first.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'car-photos' and name = p_photo_in) then
    raise exception 'The arrival photo did not upload. Please take it again.';
  end if;

  select sp.price into v_price
  from public.service_prices sp join public.services sv on sv.id = sp.service_id
  where sp.service_id = p_service_id and sp.vehicle_type_id = p_vehicle_type_id and sv.active;
  if v_price is null then raise exception 'There is no price for this service and car type. Ask the owner to add one.'; end if;

  foreach w in array p_workers loop
    if not exists (select 1 from public.staff where id = w and active) then
      raise exception 'One of the chosen washers is not an active staff member.';
    end if;
  end loop;

  insert into public.customers (plate, plate_display, name, phone, vehicle_type_id)
  values (v_plate, upper(trim(p_plate)), trim(p_name), trim(p_phone), p_vehicle_type_id)
  on conflict (plate) do update
    set name = excluded.name, phone = excluded.phone, vehicle_type_id = excluded.vehicle_type_id,
        plate_display = excluded.plate_display
  returning id into v_cust;

  insert into public.jobs (customer_id, plate, customer_name, customer_phone, vehicle_type_id, service_id,
                           list_price, price, key_location, photo_in, created_by)
  values (v_cust, upper(trim(p_plate)), trim(p_name), trim(p_phone), p_vehicle_type_id, p_service_id,
          v_price, v_price, nullif(trim(coalesce(p_key, '')), ''), p_photo_in, me)
  returning id into v_job;

  insert into public.job_workers (job_id, staff_id)
  select v_job, x from (select distinct unnest(p_workers) as x) d;

  update public.jobs set washers = (select string_agg(public.first_name(st.full_name), ', ' order by st.full_name)
                                    from public.job_workers jw join public.staff st on st.id = jw.staff_id where jw.job_id = v_job)
  where id = v_job;

  if coalesce(p_discount, 0) > 0 then
    update public.jobs set discount_amount = least(p_discount, v_price),
      discount_reason = nullif(trim(coalesce(p_discount_reason, '')), ''), discount_status = 'pending'
    where id = v_job;
    perform public.owner_alert('approval',
      public.staff_name(me) || ' asks for ' || public.ksh(least(p_discount, v_price)) || ' off ' || upper(trim(p_plate))
      || ' (' || public.ksh(v_price) || ').' || coalesce(' Reason: ' || nullif(trim(coalesce(p_discount_reason, '')), ''), ''), v_job);
  end if;

  if s.customer_sms then
    perform public.queue_sms(p_phone,
      'Hello ' || public.first_name(p_name) || ', ' || s.business_name || ' has received your car ' || upper(trim(p_plate))
      || ' for ' || (select name from public.services where id = p_service_id) || '. Price: ' || public.ksh(v_price)
      || '. We will text you when it is ready.', 'customer_received', v_job);
  end if;

  v_hour := extract(hour from public.local_now());
  if v_hour < s.open_hour or v_hour >= s.close_hour then
    perform public.owner_alert('warning', upper(trim(p_plate)) || ' was logged at ' || to_char(public.local_now(), 'HH24:MI')
      || ', outside working hours, by ' || public.staff_name(me) || '.', v_job);
  end if;
  return v_job;
end $$;

create function public.mark_ready(p_job uuid, p_photo_out text) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_staff();
  j public.jobs;
  s public.settings;
  u record;
begin
  select * into s from public.settings where id = 1;
  select * into j from public.jobs where id = p_job for update;
  if j.id is null then raise exception 'Job not found.'; end if;
  if j.status <> 'received' then raise exception 'This car is not waiting to be washed.'; end if;
  if coalesce(p_photo_out, '') !~ '^jobs/' or not exists (
      select 1 from storage.objects where bucket_id = 'car-photos' and name = p_photo_out) then
    raise exception 'Take the finished photo first.';
  end if;

  update public.jobs set status = 'ready', ready_by = me, ready_at = now(), photo_out = p_photo_out where id = p_job;

  for u in select su.stock_item_id, su.amount, si.name, si.unit, si.qty, si.reorder_level
           from public.service_usage su join public.stock_items si on si.id = su.stock_item_id
           where su.service_id = j.service_id and si.active
  loop
    update public.stock_items set qty = greatest(0, qty - u.amount) where id = u.stock_item_id;
    insert into public.stock_movements (stock_item_id, kind, qty, job_id, created_by)
    values (u.stock_item_id, 'usage', -u.amount, p_job, me);
    if u.qty > u.reorder_level and u.qty - u.amount <= u.reorder_level then
      perform public.owner_alert('stock', u.name || ' is down to ' || public.num(greatest(0, u.qty - u.amount)) || ' ' || u.unit || '. Time to restock.');
    end if;
  end loop;

  if s.customer_sms then
    perform public.queue_sms(j.customer_phone,
      'Hello ' || public.first_name(j.customer_name) || ', your car ' || j.plate || ' is ready for collection at '
      || s.business_name || '. Amount: ' || public.ksh(j.price) || '.', 'customer_ready', p_job);
  end if;
end $$;

-- Recent M-Pesa payments not yet tied to a car, for the cashier to pick from.
create function public.unmatched_mpesa() returns table (id uuid, trans_id text, amount numeric, first_name text, bill_ref text, trans_time timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, m.trans_id, m.amount, m.first_name, m.bill_ref, coalesce(m.trans_time, m.received_at)
  from public.mpesa_transactions m
  where public.is_staff() and m.job_id is null and m.received_at > now() - interval '6 hours'
  order by m.received_at desc
  limit 30
$$;

create function public.record_payment(p_job uuid, p_method public.pay_method, p_mpesa_tx uuid default null, p_mpesa_code text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_staff();
  j public.jobs;
  s public.settings;
  t public.mpesa_transactions;
  v_code text;
  v_n int;
  v_visits int;
  v_today int;
  v_cash int;
begin
  select * into s from public.settings where id = 1;
  select * into j from public.jobs where id = p_job for update;
  if j.id is null then raise exception 'Job not found.'; end if;
  if j.status <> 'ready' then raise exception 'Mark the car ready, with its finished photo, before taking payment.'; end if;
  if j.discount_status = 'pending' then raise exception 'The owner has not yet decided on the discount for this car.'; end if;

  if p_method = 'mpesa' then
    if p_mpesa_tx is not null then
      select * into t from public.mpesa_transactions where id = p_mpesa_tx for update;
      if t.id is null then raise exception 'That M-Pesa payment was not found.'; end if;
      if t.job_id is not null then raise exception 'That M-Pesa payment is already used for another car.'; end if;
      if t.amount < j.price then raise exception 'That M-Pesa payment (%) is less than the price (%).', public.ksh(t.amount), public.ksh(j.price); end if;
      update public.mpesa_transactions set job_id = p_job where id = t.id;
      v_code := t.trans_id;
    else
      v_code := upper(regexp_replace(coalesce(p_mpesa_code, ''), '\s', '', 'g'));
      if v_code !~ '^[A-Z0-9]{10}$' then raise exception 'Enter the 10-character M-Pesa code.'; end if;
      if exists (select 1 from public.jobs where mpesa_code = v_code) then
        raise exception 'That M-Pesa code is already used on another car.';
      end if;
      if s.mpesa_auto then
        select * into t from public.mpesa_transactions where trans_id = v_code for update;
        if t.id is null then
          raise exception 'That M-Pesa code has not reached the till yet. Wait a minute, or pick the payment from the list.';
        end if;
        if t.job_id is not null then raise exception 'That M-Pesa payment is already used for another car.'; end if;
        if t.amount < j.price then raise exception 'That M-Pesa payment (%) is less than the price (%).', public.ksh(t.amount), public.ksh(j.price); end if;
        update public.mpesa_transactions set job_id = p_job where id = t.id;
      end if;
    end if;
  end if;

  update public.jobs set status = 'paid', paid_by = me, paid_at = now(), payment_method = p_method,
    mpesa_code = case when p_method = 'mpesa' then v_code end
  where id = p_job;

  select count(*) into v_n from public.job_workers where job_id = p_job;
  update public.job_workers set commission = round(j.price * s.commission_pct / 100 / greatest(v_n, 1), 2)
  where job_id = p_job;

  update public.customers set visits = visits + 1, total_spent = total_spent + j.price, last_visit = now()
  where id = j.customer_id returning visits into v_visits;

  if s.customer_sms then
    perform public.queue_sms(j.customer_phone,
      'Receipt from ' || s.business_name || ': ' || (select name from public.services where id = j.service_id) || ' for ' || j.plate
      || ', ' || public.ksh(j.price) || ' paid by ' || case when p_method = 'mpesa' then 'M-Pesa (' || v_code || ')' else 'cash' end
      || '. Thank you' || case when v_visits > 1 then ' for coming back' else '' end || '!', 'customer_receipt', p_job);
  end if;

  perform public.owner_alert('car',
    j.plate || ' washed: ' || (select name from public.services where id = j.service_id) || ', ' || public.ksh(j.price)
    || ' by ' || case when p_method = 'mpesa' then 'M-Pesa' else 'cash' end || '. Washers: '
    || (select string_agg(public.first_name(st.full_name), ', ') from public.job_workers jw join public.staff st on st.id = jw.staff_id where jw.job_id = p_job)
    || '. Recorded by ' || public.first_name(public.staff_name(me)) || '.', p_job);

  -- Warning: one person taking mostly cash today.
  select count(*), count(*) filter (where payment_method = 'cash') into v_today, v_cash
  from public.jobs where paid_by = me and status = 'paid' and paid_at >= public.local_day_start();
  if v_today = 6 and v_cash >= 5 then
    perform public.owner_alert('warning', public.staff_name(me) || ' has taken ' || v_cash || ' of their last 6 payments today in cash.');
  end if;
end $$;

create function public.cancel_job(p_job uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_staff();
  j public.jobs;
  v_n int;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.id is null then raise exception 'Job not found.'; end if;
  if j.status not in ('received', 'ready') then raise exception 'Only cars still in the bay can be cancelled.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for cancelling.'; end if;
  update public.jobs set status = 'cancelled', cancelled_by = me, cancelled_at = now(), cancel_reason = trim(p_reason)
  where id = p_job;
  perform public.owner_alert('cancel', j.plate || ' (' || public.ksh(j.price) || ') was cancelled by ' || public.staff_name(me)
    || '. Reason: ' || trim(p_reason), p_job);
  select count(*) into v_n from public.jobs where cancelled_by = me and cancelled_at >= public.local_day_start();
  if v_n = 2 then
    perform public.owner_alert('warning', public.staff_name(me) || ' has cancelled 2 cars today. Worth a look.');
  end if;
end $$;

create function public.decide_discount(p_job uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_owner();
  j public.jobs;
  s public.settings;
begin
  select * into s from public.settings where id = 1;
  select * into j from public.jobs where id = p_job for update;
  if j.id is null or j.discount_status is distinct from 'pending' then raise exception 'There is no discount waiting on this car.'; end if;
  if p_approve then
    update public.jobs set discount_status = 'approved', price = greatest(0, list_price - discount_amount),
      discount_decided_by = me, discount_decided_at = now() where id = p_job;
    if s.customer_sms and j.status in ('received', 'ready') then
      perform public.queue_sms(j.customer_phone, 'Your price at ' || s.business_name || ' for ' || j.plate || ' is now '
        || public.ksh(greatest(0, j.list_price - j.discount_amount)) || '.', 'customer_discount', p_job);
    end if;
  else
    update public.jobs set discount_status = 'declined', discount_decided_by = me, discount_decided_at = now() where id = p_job;
  end if;
  update public.alerts set seen = true where job_id = p_job and kind = 'approval';
end $$;

-- ---------------------------------------------------------------- cash and commission
create function public.expected_cash_today() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(price) from public.jobs where status = 'paid' and payment_method = 'cash'
                   and paid_at >= public.local_day_start()), 0)
       - coalesce((select sum(amount) from public.commission_payouts where method = 'cash'
                   and paid_at >= public.local_day_start()), 0)
$$;

create function public.submit_cashup(p_counted numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_staff();
  v_exp numeric := public.expected_cash_today();
  v_diff numeric;
begin
  if p_counted is null or p_counted < 0 then raise exception 'Enter the cash you counted.'; end if;
  insert into public.cash_ups (staff_id, expected, counted) values (me, v_exp, p_counted);
  v_diff := p_counted - v_exp;
  perform public.owner_alert(case when v_diff = 0 then 'info' else 'warning' end,
    'Cash-up by ' || public.staff_name(me) || ': counted ' || public.ksh(p_counted) || ', expected ' || public.ksh(v_exp)
    || case when v_diff = 0 then '. It matches.' when v_diff < 0 then '. ' || public.ksh(-v_diff) || ' short.'
            else '. ' || public.ksh(v_diff) || ' over.' end);
end $$;

create function public.record_payout(p_staff uuid, p_amount numeric, p_method public.pay_method, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner();
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount paid.'; end if;
  insert into public.commission_payouts (staff_id, amount, method, note, paid_by) values (p_staff, p_amount, p_method, p_note, me);
  perform public.owner_alert('staff', 'Commission of ' || public.ksh(p_amount) || ' paid to ' || public.staff_name(p_staff)
    || ' by ' || case when p_method = 'mpesa' then 'M-Pesa' else 'cash' end || '.');
end $$;

create function public.commission_balances() returns table (staff_id uuid, full_name text, role public.staff_role, active boolean,
  cars_today bigint, earned_today numeric, earned_total numeric, paid_total numeric, owed numeric)
language sql stable security definer set search_path = public as $$
  select st.id, st.full_name, st.role, st.active,
    (select count(*) from public.job_workers jw join public.jobs j on j.id = jw.job_id
      where jw.staff_id = st.id and j.status = 'paid' and j.paid_at >= public.local_day_start()),
    coalesce((select sum(jw.commission) from public.job_workers jw join public.jobs j on j.id = jw.job_id
      where jw.staff_id = st.id and j.status = 'paid' and j.paid_at >= public.local_day_start()), 0),
    coalesce((select sum(jw.commission) from public.job_workers jw join public.jobs j on j.id = jw.job_id
      where jw.staff_id = st.id and j.status = 'paid'), 0),
    coalesce((select sum(amount) from public.commission_payouts p where p.staff_id = st.id), 0),
    coalesce((select sum(jw.commission) from public.job_workers jw join public.jobs j on j.id = jw.job_id
      where jw.staff_id = st.id and j.status = 'paid'), 0)
      - coalesce((select sum(amount) from public.commission_payouts p where p.staff_id = st.id), 0)
  from public.staff st
  where public.is_manager() or st.id = auth.uid()
  order by st.active desc, st.full_name
$$;

-- ---------------------------------------------------------------- prices and settings
create function public.set_price(p_service int, p_vehicle_type int, p_price numeric) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner(); v_old numeric;
begin
  if p_price is null or p_price < 0 then raise exception 'Enter a price of 0 or more.'; end if;
  select price into v_old from public.service_prices where service_id = p_service and vehicle_type_id = p_vehicle_type;
  if v_old is not distinct from p_price then return; end if;
  insert into public.service_prices (service_id, vehicle_type_id, price) values (p_service, p_vehicle_type, p_price)
  on conflict (service_id, vehicle_type_id) do update set price = excluded.price;
  insert into public.price_changes (service_id, vehicle_type_id, old_price, new_price, changed_by)
  values (p_service, p_vehicle_type, v_old, p_price, me);
  perform public.owner_alert('price', (select name from public.services where id = p_service) || ' for '
    || (select name from public.vehicle_types where id = p_vehicle_type) || ': '
    || case when v_old is null then 'new price' else public.ksh(v_old) end || ' to ' || public.ksh(p_price) || '.');
end $$;

create function public.save_service(p_id int, p_name text, p_active boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner(); v_id int;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the service name.'; end if;
  if p_id is null then
    insert into public.services (name, sort) values (trim(p_name), coalesce((select max(sort) + 1 from public.services), 1)) returning id into v_id;
    insert into public.price_changes (service_id, note, changed_by) values (v_id, 'Added service ' || trim(p_name), me);
  else
    update public.services set name = trim(p_name), active = p_active where id = p_id returning id into v_id;
    insert into public.price_changes (service_id, note, changed_by) values (p_id,
      'Saved service ' || trim(p_name) || case when p_active then '' else ' (switched off)' end, me);
  end if;
  return v_id;
end $$;

create function public.save_vehicle_type(p_id int, p_name text, p_active boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner(); v_id int;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the car type.'; end if;
  if p_id is null then
    insert into public.vehicle_types (name, sort) values (trim(p_name), coalesce((select max(sort) + 1 from public.vehicle_types), 1)) returning id into v_id;
  else
    update public.vehicle_types set name = trim(p_name), active = p_active where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create function public.save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner(); old public.settings;
begin
  select * into old from public.settings where id = 1;
  update public.settings set
    business_name = coalesce(nullif(trim(p->>'business_name'), ''), business_name),
    commission_pct = coalesce((p->>'commission_pct')::numeric, commission_pct),
    owner_alert_phone = case when p ? 'owner_alert_phone' then nullif(trim(p->>'owner_alert_phone'), '') else owner_alert_phone end,
    owner_sms_per_car = coalesce((p->>'owner_sms_per_car')::boolean, owner_sms_per_car),
    owner_daily_summary = coalesce((p->>'owner_daily_summary')::boolean, owner_daily_summary),
    customer_sms = coalesce((p->>'customer_sms')::boolean, customer_sms),
    mpesa_auto = coalesce((p->>'mpesa_auto')::boolean, mpesa_auto),
    open_hour = coalesce((p->>'open_hour')::int, open_hour),
    close_hour = coalesce((p->>'close_hour')::int, close_hour)
  where id = 1;
  if (p ? 'owner_alert_phone') and nullif(trim(p->>'owner_alert_phone'), '') is not null
     and public.norm_phone(p->>'owner_alert_phone') is null then
    raise exception 'Enter a valid Kenyan phone number for your alerts.';
  end if;
  if (p->>'commission_pct') is not null and (p->>'commission_pct')::numeric <> old.commission_pct then
    perform public.owner_alert('price', 'Washer commission changed from ' || old.commission_pct::text || '% to ' || (p->>'commission_pct') || '%.');
  end if;
end $$;

create function public.set_staff_active(p_staff uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner();
begin
  if p_staff = me and not p_active then raise exception 'You can''t switch off your own login.'; end if;
  update public.staff set active = p_active where id = p_staff;
  perform public.owner_alert('staff', public.staff_name(p_staff) || case when p_active then ' can sign in again.' else ' can no longer sign in.' end);
end $$;

-- ---------------------------------------------------------------- stock
create function public.save_stock_item(p_id int, p_name text, p_unit text, p_reorder numeric, p_active boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner(); v_id int;
begin
  if length(trim(coalesce(p_name, ''))) < 2 or length(trim(coalesce(p_unit, ''))) < 1 then raise exception 'Enter the item name and unit.'; end if;
  if p_id is null then
    insert into public.stock_items (name, unit, reorder_level) values (trim(p_name), trim(p_unit), coalesce(p_reorder, 0)) returning id into v_id;
  else
    update public.stock_items set name = trim(p_name), unit = trim(p_unit), reorder_level = coalesce(p_reorder, 0), active = p_active
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create function public.set_usage(p_service int, p_item int, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_owner();
begin
  if coalesce(p_amount, 0) <= 0 then
    delete from public.service_usage where service_id = p_service and stock_item_id = p_item;
  else
    insert into public.service_usage (service_id, stock_item_id, amount) values (p_service, p_item, p_amount)
    on conflict (service_id, stock_item_id) do update set amount = excluded.amount;
  end if;
end $$;

create function public.record_delivery(p_item int, p_qty numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.require_manager(); it public.stock_items;
begin
  if coalesce(p_qty, 0) <= 0 then raise exception 'Enter the amount delivered.'; end if;
  update public.stock_items set qty = qty + p_qty where id = p_item returning * into it;
  if it.id is null then raise exception 'Stock item not found.'; end if;
  insert into public.stock_movements (stock_item_id, kind, qty, note, created_by) values (p_item, 'delivery', p_qty, p_note, me);
  perform public.owner_alert('stock', 'Delivered ' || public.num(p_qty) || ' ' || it.unit || ' of ' || it.name || ' (recorded by '
    || public.staff_name(me) || '). Now ' || public.num(it.qty) || ' ' || it.unit || '.');
end $$;

-- p_lines: [{"item": 1, "counted": 1200}, ...]
create function public.submit_stock_count(p_lines jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.require_staff();
  v_count bigint;
  l jsonb;
  it public.stock_items;
  v_counted numeric;
  v_gaps text := '';
  v_n int := 0;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Enter at least one count.'; end if;
  insert into public.stock_counts (created_by) values (me) returning id into v_count;
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into it from public.stock_items where id = (l->>'item')::int for update;
    if it.id is null then continue; end if;
    v_counted := (l->>'counted')::numeric;
    if v_counted is null or v_counted < 0 then raise exception 'Enter a count of 0 or more for %.', it.name; end if;
    insert into public.stock_count_lines (count_id, stock_item_id, expected, counted) values (v_count, it.id, it.qty, v_counted);
    if v_counted <> it.qty then
      insert into public.stock_movements (stock_item_id, kind, qty, note, created_by)
      values (it.id, 'count_adjust', v_counted - it.qty, 'Stock count #' || v_count, me);
      update public.stock_items set qty = v_counted where id = it.id;
    end if;
    if abs(v_counted - it.qty) > greatest(it.qty * 0.05, 1) then
      v_n := v_n + 1;
      v_gaps := v_gaps || case when v_n > 1 then '; ' else '' end || it.name || ': expected ' || public.num(it.qty) || ' ' || it.unit
        || ', counted ' || public.num(v_counted) || ' (' || case when v_counted < it.qty then public.num(it.qty - v_counted) || ' missing'
        else public.num(v_counted - it.qty) || ' extra' end || ')';
    end if;
  end loop;
  if v_n > 0 then
    perform public.owner_alert('warning', 'Stock count by ' || public.staff_name(me) || ' doesn''t match. ' || v_gaps || '.');
  else
    perform public.owner_alert('info', 'Stock count by ' || public.staff_name(me) || ' matches what the system expected.');
  end if;
  return v_n;
end $$;

create function public.stock_status() returns table (id int, name text, unit text, qty numeric, reorder_level numeric,
  used_7d numeric, per_day numeric, days_left numeric, active boolean)
language sql stable security definer set search_path = public as $$
  select si.id, si.name, si.unit, si.qty, si.reorder_level,
    coalesce(u.used, 0),
    round(coalesce(u.used, 0) / 7.0, 1),
    case when coalesce(u.used, 0) > 0 then floor(si.qty / (u.used / 7.0)) end,
    si.active
  from public.stock_items si
  left join (select stock_item_id, -sum(qty) used from public.stock_movements
             where kind = 'usage' and created_at > now() - interval '7 days' group by stock_item_id) u
    on u.stock_item_id = si.id
  where public.is_staff()
  order by si.active desc, si.name
$$;

-- ---------------------------------------------------------------- owner reports
create function public.day_summary(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  r jsonb;
begin
  perform public.require_manager();
  v_from := public.local_day_start(p_day);
  v_to := v_from + interval '1 day';
  select jsonb_build_object(
    'cars', count(*) filter (where status = 'paid'),
    'takings', coalesce(sum(price) filter (where status = 'paid'), 0),
    'cash', coalesce(sum(price) filter (where status = 'paid' and payment_method = 'cash'), 0),
    'mpesa', coalesce(sum(price) filter (where status = 'paid' and payment_method = 'mpesa'), 0),
    'open', count(*) filter (where status in ('received', 'ready')),
    'cancelled', count(*) filter (where status = 'cancelled'),
    'discounts', coalesce(sum(list_price - price) filter (where status = 'paid'), 0)
  ) into r
  from public.jobs where (status = 'paid' and paid_at >= v_from and paid_at < v_to)
     or (status <> 'paid' and created_at >= v_from and created_at < v_to)
     or (status in ('received', 'ready') and p_day is null);
  r := r || jsonb_build_object(
    'commission', coalesce((select sum(jw.commission) from public.job_workers jw join public.jobs j on j.id = jw.job_id
                            where j.status = 'paid' and j.paid_at >= v_from and j.paid_at < v_to), 0),
    'stock_used', coalesce((select jsonb_agg(jsonb_build_object('name', si.name, 'unit', si.unit, 'qty', x.used) order by si.name)
                            from (select stock_item_id, -sum(qty) used from public.stock_movements
                                  where kind = 'usage' and created_at >= v_from and created_at < v_to group by stock_item_id) x
                            join public.stock_items si on si.id = x.stock_item_id), '[]'::jsonb));
  return r;
end $$;

-- Evening summary text, queued to the owner's phone. Scheduled with pg_cron (see setup guide).
create function public.queue_daily_summary() returns void
language plpgsql security definer set search_path = public as $$
declare
  s public.settings;
  v_from timestamptz := public.local_day_start();
  v_cars int; v_tak numeric; v_cash numeric; v_mp numeric; v_open int; v_canc int; v_comm numeric; v_low text;
begin
  select * into s from public.settings where id = 1;
  if not s.owner_daily_summary or s.owner_alert_phone is null then return; end if;
  select count(*) filter (where status = 'paid' and paid_at >= v_from),
         coalesce(sum(price) filter (where status = 'paid' and paid_at >= v_from), 0),
         coalesce(sum(price) filter (where status = 'paid' and paid_at >= v_from and payment_method = 'cash'), 0),
         coalesce(sum(price) filter (where status = 'paid' and paid_at >= v_from and payment_method = 'mpesa'), 0),
         count(*) filter (where status in ('received', 'ready')),
         count(*) filter (where status = 'cancelled' and cancelled_at >= v_from)
    into v_cars, v_tak, v_cash, v_mp, v_open, v_canc
  from public.jobs;
  select coalesce(sum(jw.commission), 0) into v_comm from public.job_workers jw join public.jobs j on j.id = jw.job_id
  where j.status = 'paid' and j.paid_at >= v_from;
  select string_agg(name, ', ') into v_low from public.stock_items where active and qty <= reorder_level;
  perform public.queue_sms(s.owner_alert_phone,
    s.business_name || ' today: ' || v_cars || ' cars, ' || public.ksh(v_tak) || ' (cash ' || public.ksh(v_cash)
    || ', M-Pesa ' || public.ksh(v_mp) || '). Commission ' || public.ksh(v_comm) || '. Cancelled ' || v_canc
    || '. Still in bay ' || v_open || '.' || coalesce(' Restock: ' || v_low || '.', ''), 'owner_summary');
end $$;

-- Called by the M-Pesa edge function with the service key only.
create function public.record_mpesa(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_time timestamptz; v_amt numeric;
begin
  begin
    v_time := to_timestamp(p->>'TransTime', 'YYYYMMDDHH24MISS')::timestamp at time zone 'Africa/Nairobi';
  exception when others then v_time := null; end;
  v_amt := (p->>'TransAmount')::numeric;
  insert into public.mpesa_transactions (trans_id, amount, msisdn, first_name, bill_ref, trans_time, raw)
  values (p->>'TransID', v_amt, p->>'MSISDN', p->>'FirstName', p->>'BillRefNumber', v_time, p)
  on conflict (trans_id) do nothing;
  if found then
    perform public.owner_alert('payment', 'M-Pesa received: ' || public.ksh(v_amt) || coalesce(' from ' || nullif(p->>'FirstName', ''), '')
      || ' (' || (p->>'TransID') || ').');
  end if;
end $$;

-- ---------------------------------------------------------------- audit trail
create table public.audit_log (
  id bigserial primary key,
  table_name text not null,
  row_id text,
  action text not null,
  actor uuid,
  old_row jsonb,
  new_row jsonb,
  at timestamptz not null default now()
);

create function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (table_name, row_id, action, actor, old_row, new_row)
  values (tg_table_name, coalesce((to_jsonb(new)->>'id'), (to_jsonb(old)->>'id')), tg_op, auth.uid(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create trigger audit_jobs after insert or update or delete on public.jobs for each row execute function public.audit();
create trigger audit_prices after insert or update or delete on public.service_prices for each row execute function public.audit();
create trigger audit_settings after update on public.settings for each row execute function public.audit();
create trigger audit_staff after insert or update or delete on public.staff for each row execute function public.audit();
create trigger audit_stock after insert or update or delete on public.stock_items for each row execute function public.audit();
create trigger audit_payouts after insert or update or delete on public.commission_payouts for each row execute function public.audit();

-- Jobs and money records can never be deleted, even by mistake.
create function public.no_delete() returns trigger language plpgsql as $$
begin raise exception 'Records in % cannot be deleted. Cancel them instead.', tg_table_name; end $$;
create trigger no_delete_jobs before delete on public.jobs for each row execute function public.no_delete();
create trigger no_delete_job_workers before delete on public.job_workers for each row execute function public.no_delete();
create trigger no_delete_payouts before delete on public.commission_payouts for each row execute function public.no_delete();
create trigger no_delete_cashups before delete on public.cash_ups for each row execute function public.no_delete();
create trigger no_delete_mpesa before delete on public.mpesa_transactions for each row execute function public.no_delete();
create trigger no_delete_movements before delete on public.stock_movements for each row execute function public.no_delete();
create trigger no_delete_audit before delete or update on public.audit_log for each row execute function public.no_delete();

-- ---------------------------------------------------------------- row security
alter table public.staff enable row level security;
alter table public.settings enable row level security;
alter table public.vehicle_types enable row level security;
alter table public.services enable row level security;
alter table public.service_prices enable row level security;
alter table public.price_changes enable row level security;
alter table public.customers enable row level security;
alter table public.jobs enable row level security;
alter table public.job_workers enable row level security;
alter table public.commission_payouts enable row level security;
alter table public.cash_ups enable row level security;
alter table public.mpesa_transactions enable row level security;
alter table public.alerts enable row level security;
alter table public.outbox enable row level security;
alter table public.stock_items enable row level security;
alter table public.service_usage enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_counts enable row level security;
alter table public.stock_count_lines enable row level security;
alter table public.audit_log enable row level security;

-- Reading. There are no insert, update or delete policies: all changes go through the functions above.
create policy staff_read on public.staff for select to authenticated using (public.is_staff());
create policy settings_read on public.settings for select to authenticated using (public.is_staff());
create policy vt_read on public.vehicle_types for select to authenticated using (public.is_staff());
create policy services_read on public.services for select to authenticated using (public.is_staff());
create policy prices_read on public.service_prices for select to authenticated using (public.is_staff());
create policy customers_read on public.customers for select to authenticated using (public.is_staff());
create policy jobs_read on public.jobs for select to authenticated using (public.is_staff());
create policy stock_read on public.stock_items for select to authenticated using (public.is_staff());
create policy usage_read on public.service_usage for select to authenticated using (public.is_staff());
create policy jw_read on public.job_workers for select to authenticated using (public.is_manager() or staff_id = auth.uid());
create policy payouts_read on public.commission_payouts for select to authenticated using (public.is_owner() or staff_id = auth.uid());
create policy price_changes_read on public.price_changes for select to authenticated using (public.is_manager());
create policy cashups_read on public.cash_ups for select to authenticated using (public.is_manager());
create policy mpesa_read on public.mpesa_transactions for select to authenticated using (public.is_manager());
create policy alerts_read on public.alerts for select to authenticated using (public.is_manager());
create policy outbox_read on public.outbox for select to authenticated using (public.is_manager());
create policy movements_read on public.stock_movements for select to authenticated using (public.is_manager());
create policy counts_read on public.stock_counts for select to authenticated using (public.is_manager());
create policy count_lines_read on public.stock_count_lines for select to authenticated using (public.is_manager());
create policy audit_read on public.audit_log for select to authenticated using (public.is_owner());

create function public.mark_alerts_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_manager();
  update public.alerts set seen = true where not seen and kind <> 'approval';
end $$;

-- Only signed-in staff can run functions; the internal ones are for the database and the service key alone.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function public.queue_sms(text, text, text, uuid), public.owner_alert(text, text, uuid),
  public.record_mpesa(jsonb), public.queue_daily_summary(), public.audit(), public.no_delete()
  from authenticated;
revoke all on all tables in schema public from anon;
grant select on all tables in schema public to authenticated;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------- photos
insert into storage.buckets (id, name, public) values ('car-photos', 'car-photos', false) on conflict (id) do nothing;

create policy car_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'car-photos' and public.is_staff() and name like 'jobs/%');
create policy car_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'car-photos' and public.is_staff());
-- No update or delete policy: once a photo is taken it can't be replaced or removed from a phone.

-- ---------------------------------------------------------------- live updates for the app
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.jobs, public.alerts;
  end if;
end $$;
