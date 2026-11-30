-- فرحنا — core schema.
--
-- The rules that must hold no matter what the app does live here, in the
-- database, not in the client:
--   * a slot (hall + period + date) has at most one active booking;
--   * customers never read each other's bookings, only free/taken states;
--   * prices and deposits are computed server-side;
--   * unpaid holds stop counting the moment they expire.
--
-- Requires Supabase Auth with "Confirm email" ENABLED: hall membership is
-- granted by e-mail address, so an unverified address must never get a session.

create type public.audience as enum ('women', 'men', 'both');
create type public.booking_status as enum ('tentative', 'review', 'confirmed', 'rejected', 'cancelled', 'expired');

-- ───────────── people ─────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  phone text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- ───────────── catalogue ─────────────

create table public.cities (
  id text primary key,
  name text not null,
  live boolean not null default false,
  position int not null default 0
);

create table public.halls (
  id uuid primary key default gen_random_uuid(),
  city_id text not null references public.cities (id),
  name text not null,
  area text not null,
  address text not null default '',
  audience public.audience not null,
  capacity int not null check (capacity > 0),
  about text not null default '',
  amenities text[] not null default '{}',
  deposit int not null check (deposit > 0),
  hold_hours int not null default 48 check (hold_hours between 1 and 168),
  phone text not null,
  whatsapp text,
  cancellation text not null default '',
  published boolean not null default false,
  featured boolean not null default false,
  rating_sum int not null default 0,
  rating_count int not null default 0,
  created_at timestamptz not null default now()
);

create table public.hall_slots (
  id uuid primary key default gen_random_uuid(),
  hall_id uuid not null references public.halls (id) on delete cascade,
  label text not null,
  starts time not null,
  ends time not null,
  price int not null check (price > 0),
  weekend_price int not null check (weekend_price > 0),
  position int not null default 0
);
create index hall_slots_hall on public.hall_slots (hall_id);

create table public.hall_photos (
  id uuid primary key default gen_random_uuid(),
  hall_id uuid not null references public.halls (id) on delete cascade,
  path text not null,
  position int not null default 0
);
create index hall_photos_hall on public.hall_photos (hall_id);

create table public.hall_payment_methods (
  id uuid primary key default gen_random_uuid(),
  hall_id uuid not null references public.halls (id) on delete cascade,
  kind text not null check (kind in ('bank', 'wallet')),
  provider text not null,
  holder text not null,
  number text not null,
  position int not null default 0
);
create index hall_payment_methods_hall on public.hall_payment_methods (hall_id);

-- Who may manage a hall. The app admin adds an e-mail here; whoever signs in
-- with that (verified) e-mail gets the owner interface for that hall only.
create table public.hall_members (
  hall_id uuid not null references public.halls (id) on delete cascade,
  email text not null check (email = lower(email)),
  role text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (hall_id, email)
);
create index hall_members_email on public.hall_members (email);

-- ───────────── bookings ─────────────

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  hall_id uuid not null references public.halls (id),
  slot_id uuid not null references public.hall_slots (id),
  -- Null for bookings the hall typed in, and after the customer deletes their account.
  user_id uuid references auth.users (id) on delete set null,
  date date not null,
  status public.booking_status not null default 'tentative',
  event_type text not null default '',
  guests int not null default 0,
  customer_name text not null,
  customer_phone text not null,
  notes text,
  price int not null,
  deposit int not null,
  source text not null default 'app' check (source in ('app', 'manual')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  receipt_reference text,
  receipt_path text,
  receipt_method_id uuid,
  receipt_at timestamptz,
  decision_note text,
  rating smallint check (rating between 1 and 5)
);

-- THE invariant: one active booking per slot. Two people tapping "book" at the
-- same instant cannot both succeed, whatever the client does.
create unique index bookings_one_active_per_slot
  on public.bookings (hall_id, slot_id, date)
  where status in ('tentative', 'review', 'confirmed');

create index bookings_user on public.bookings (user_id, date);
create index bookings_hall_date on public.bookings (hall_id, date);
create index bookings_holds on public.bookings (expires_at) where status = 'tentative';

-- Days (or single periods) the hall closed by hand.
create table public.blocks (
  hall_id uuid not null references public.halls (id) on delete cascade,
  date date not null,
  slot_id uuid references public.hall_slots (id) on delete cascade,
  reason text,
  created_at timestamptz not null default now()
);
create unique index blocks_unique
  on public.blocks (hall_id, date, coalesce(slot_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  hall_id uuid not null references public.halls (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, hall_id)
);

create table public.notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  body text not null,
  booking_id uuid references public.bookings (id) on delete set null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notices_user on public.notices (user_id, created_at desc);

-- ───────────── helpers ─────────────

create function public.today_ly() returns date
language sql stable as $$ select (now() at time zone 'Africa/Tripoli')::date $$;

create function public.current_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create function public.is_signed_in_member() returns boolean
language sql stable as $$
  select auth.uid() is not null and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_admin)
$$;

create function public.is_hall_member(p_hall uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.current_email() <> ''
          and exists (select 1 from hall_members m where m.hall_id = p_hall and m.email = public.current_email()))
$$;

create function public.new_booking_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare v text;
begin
  loop
    v := 'FR-' || lpad((floor(random() * 90000) + 10000)::int::text, 5, '0');
    exit when not exists (select 1 from bookings where code = v);
  end loop;
  return v;
end $$;

create function public.notify(p_user uuid, p_title text, p_body text, p_booking uuid) returns void
language sql security definer set search_path = public as $$
  insert into notices (user_id, title, body, booking_id)
  select p_user, p_title, p_body, p_booking where p_user is not null
$$;

-- A new auth user gets a profile row.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── availability (public, state only) ─────────────

create function public.hall_availability(p_hall uuid, p_from date, p_to date)
returns table (day date, slot_id uuid, state text)
language sql stable security definer set search_path = public as $$
  select d::date,
         s.id,
         case
           when exists (select 1 from blocks b
                        where b.hall_id = p_hall and b.date = d::date and (b.slot_id is null or b.slot_id = s.id))
             then 'blocked'
           when exists (select 1 from bookings k
                        where k.hall_id = p_hall and k.slot_id = s.id and k.date = d::date and k.status = 'confirmed')
             then 'booked'
           when exists (select 1 from bookings k
                        where k.hall_id = p_hall and k.slot_id = s.id and k.date = d::date
                          and (k.status = 'review' or (k.status = 'tentative' and k.expires_at > now())))
             then 'tentative'
           else 'free'
         end
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  cross join hall_slots s
  where s.hall_id = p_hall
    and p_to - p_from between 0 and 100
    and exists (select 1 from halls h where h.id = p_hall and (h.published or public.is_hall_member(h.id)))
$$;

-- ───────────── customer actions ─────────────

create function public.create_booking(
  p_hall uuid, p_slot uuid, p_date date, p_event text, p_guests int, p_name text, p_phone text, p_notes text default null
) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hall halls;
  v_slot hall_slots;
  v_row bookings;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s-]', '', 'g');
  v_constraint text;
begin
  if not public.is_signed_in_member() then raise exception 'AUTH'; end if;

  select * into v_hall from halls where id = p_hall and published;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into v_slot from hall_slots where id = p_slot and hall_id = p_hall;
  if not found then raise exception 'BAD_SLOT'; end if;

  if p_date < public.today_ly() then raise exception 'PAST'; end if;
  if p_date > public.today_ly() + 366 then raise exception 'TOO_FAR'; end if;
  if length(trim(coalesce(p_name, ''))) < 3 or v_phone !~ '^(\+?218|0)?9[1-5][0-9]{7}$' then
    raise exception 'BAD_CONTACT';
  end if;

  -- A lapsed hold on this slot must not block the next customer.
  update bookings set status = 'expired'
   where hall_id = p_hall and slot_id = p_slot and date = p_date
     and status = 'tentative' and expires_at <= now();

  if exists (select 1 from blocks b
             where b.hall_id = p_hall and b.date = p_date and (b.slot_id is null or b.slot_id = p_slot)) then
    raise exception 'SLOT_TAKEN';
  end if;

  if (select count(*) from bookings
      where user_id = v_uid and status = 'tentative' and expires_at > now()) >= 2 then
    raise exception 'TOO_MANY_HOLDS';
  end if;

  begin
    insert into bookings (code, hall_id, slot_id, user_id, date, status, event_type, guests,
                          customer_name, customer_phone, notes, price, deposit, source, expires_at)
    values (public.new_booking_code(), p_hall, p_slot, v_uid, p_date, 'tentative',
            left(coalesce(p_event, ''), 40), greatest(coalesce(p_guests, 0), 0),
            left(trim(p_name), 80), v_phone, nullif(left(trim(coalesce(p_notes, '')), 300), ''),
            -- Thursday and Friday carry the weekend price.
            case when extract(dow from p_date) in (4, 5) then v_slot.weekend_price else v_slot.price end,
            v_hall.deposit, 'app', now() + make_interval(hours => v_hall.hold_hours))
    returning * into v_row;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'bookings_one_active_per_slot' then raise exception 'SLOT_TAKEN'; end if;
    raise;
  end;

  update profiles set phone = coalesce(phone, v_phone) where id = v_uid;
  perform public.notify(v_uid, 'تم حفظ حجزك المبدئي',
    v_hall.name || ' — حوّل العربون وارفع الإيصال لتأكيد الحجز.', v_row.id);
  return v_row;
end $$;

create function public.submit_receipt(p_booking uuid, p_reference text, p_path text, p_method uuid)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  select * into v_row from bookings where id = p_booking and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status = 'tentative' and v_row.expires_at <= now() then
    update bookings set status = 'expired' where id = p_booking;
    raise exception 'EXPIRED';
  end if;
  if v_row.status not in ('tentative', 'review') then raise exception 'STATE'; end if;
  if nullif(trim(coalesce(p_reference, '')), '') is null and nullif(coalesce(p_path, ''), '') is null then
    raise exception 'EMPTY';
  end if;
  update bookings
     set status = 'review', expires_at = null,
         receipt_reference = nullif(left(trim(coalesce(p_reference, '')), 60), ''),
         receipt_path = nullif(p_path, ''),
         receipt_method_id = p_method,
         receipt_at = now()
   where id = p_booking
   returning * into v_row;
  perform public.notify(v_row.user_id, 'وصلنا إيصالك', 'أرسلنا الإيصال إلى الصالة. سيصلك إشعار عند تأكيد الحجز.', v_row.id);
  return v_row;
end $$;

create function public.cancel_booking(p_booking uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  select * into v_row from bookings where id = p_booking and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status = 'confirmed' then raise exception 'CONFIRMED'; end if;
  if v_row.status not in ('tentative', 'review') then raise exception 'STATE'; end if;
  update bookings set status = 'cancelled', expires_at = null where id = p_booking returning * into v_row;
  return v_row;
end $$;

create function public.rate_booking(p_booking uuid, p_stars int) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings; v_old smallint;
begin
  select * into v_row from bookings where id = p_booking and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status <> 'confirmed' or v_row.date >= public.today_ly() then raise exception 'STATE'; end if;
  if p_stars not between 1 and 5 then raise exception 'BAD_RATING'; end if;
  v_old := v_row.rating;
  update bookings set rating = p_stars where id = p_booking returning * into v_row;
  update halls
     set rating_sum = rating_sum + p_stars - coalesce(v_old, 0),
         rating_count = rating_count + case when v_old is null then 1 else 0 end
   where id = v_row.hall_id;
  return v_row;
end $$;

-- ───────────── hall actions ─────────────

create function public.decide_booking(p_booking uuid, p_decision text, p_note text default null)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings; v_hall text; v_note text := nullif(left(trim(coalesce(p_note, '')), 200), '');
begin
  select * into v_row from bookings where id = p_booking for update;
  if not found or not public.is_hall_member(v_row.hall_id) then raise exception 'NOT_FOUND'; end if;
  select name into v_hall from halls where id = v_row.hall_id;

  if p_decision = 'confirm' then
    if v_row.status not in ('tentative', 'review') then raise exception 'STATE'; end if;
    update bookings set status = 'confirmed', expires_at = null where id = p_booking returning * into v_row;
    perform public.notify(v_row.user_id, 'تم تأكيد حجزك', 'أكّدت ' || v_hall || ' استلام العربون. موعدكم محفوظ.', v_row.id);
  elsif p_decision = 'reject' then
    if v_row.status not in ('tentative', 'review') then raise exception 'STATE'; end if;
    update bookings set status = 'rejected', expires_at = null, decision_note = v_note where id = p_booking returning * into v_row;
    perform public.notify(v_row.user_id, 'لم يُقبل الحجز', coalesce(v_note, 'تعذّر على ' || v_hall || ' تأكيد الحجز. تواصل معهم للتفاصيل.'), v_row.id);
  elsif p_decision = 'cancel' then
    if v_row.status not in ('tentative', 'review', 'confirmed') then raise exception 'STATE'; end if;
    update bookings set status = 'cancelled', expires_at = null, decision_note = v_note where id = p_booking returning * into v_row;
    perform public.notify(v_row.user_id, 'أُلغي الحجز من طرف الصالة', coalesce(v_note, 'ألغت ' || v_hall || ' هذا الحجز.'), v_row.id);
  else
    raise exception 'BAD_DECISION';
  end if;
  return v_row;
end $$;

create function public.create_manual_booking(
  p_hall uuid, p_slot uuid, p_date date, p_name text, p_phone text, p_confirmed boolean, p_notes text default null
) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare v_hall halls; v_slot hall_slots; v_row bookings; v_constraint text;
begin
  if not public.is_hall_member(p_hall) then raise exception 'NOT_FOUND'; end if;
  select * into v_hall from halls where id = p_hall;
  select * into v_slot from hall_slots where id = p_slot and hall_id = p_hall;
  if not found then raise exception 'BAD_SLOT'; end if;

  update bookings set status = 'expired'
   where hall_id = p_hall and slot_id = p_slot and date = p_date and status = 'tentative' and expires_at <= now();
  if exists (select 1 from blocks b
             where b.hall_id = p_hall and b.date = p_date and (b.slot_id is null or b.slot_id = p_slot)) then
    raise exception 'SLOT_TAKEN';
  end if;

  begin
    insert into bookings (code, hall_id, slot_id, user_id, date, status, event_type, customer_name, customer_phone,
                          notes, price, deposit, source, expires_at)
    values (public.new_booking_code(), p_hall, p_slot, null, p_date,
            case when p_confirmed then 'confirmed'::booking_status else 'tentative'::booking_status end,
            '', left(trim(p_name), 80), regexp_replace(coalesce(p_phone, ''), '[\s-]', '', 'g'),
            nullif(left(trim(coalesce(p_notes, '')), 300), ''),
            case when extract(dow from p_date) in (4, 5) then v_slot.weekend_price else v_slot.price end,
            v_hall.deposit, 'manual',
            case when p_confirmed then null else now() + make_interval(hours => v_hall.hold_hours) end)
    returning * into v_row;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'bookings_one_active_per_slot' then raise exception 'SLOT_TAKEN'; end if;
    raise;
  end;
  return v_row;
end $$;

create function public.set_block(p_hall uuid, p_date date, p_slot uuid, p_blocked boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_hall_member(p_hall) then raise exception 'NOT_FOUND'; end if;
  if p_blocked and exists (
       select 1 from bookings k
        where k.hall_id = p_hall and k.date = p_date and (p_slot is null or k.slot_id = p_slot)
          and (k.status in ('review', 'confirmed') or (k.status = 'tentative' and k.expires_at > now()))) then
    raise exception 'HAS_BOOKING';
  end if;
  delete from blocks where hall_id = p_hall and date = p_date and (p_slot is null or slot_id is null or slot_id = p_slot);
  if p_blocked then
    insert into blocks (hall_id, date, slot_id, reason) values (p_hall, p_date, p_slot, nullif(trim(coalesce(p_reason, '')), ''));
  end if;
end $$;

-- ───────────── housekeeping ─────────────

-- Run every few minutes (pg_cron) so lapsed holds show as expired and the customer is told.
create function public.expire_holds() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with gone as (
    update bookings set status = 'expired'
     where status = 'tentative' and expires_at <= now()
    returning id, user_id
  ), told as (
    insert into notices (user_id, title, body, booking_id)
    select user_id, 'انتهت مهلة الحجز المبدئي', 'لم يصل العربون في الوقت المحدد، فأُتيح اليوم للحجز من جديد.', id
      from gone where user_id is not null
    returning 1
  )
  select count(*) into n from gone;
  return n;
end $$;

-- Data side of account deletion. The auth user itself is removed afterwards by
-- the delete-account Edge Function (it needs the service role).
create function public.delete_my_data() returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'AUTH'; end if;
  update bookings set status = 'cancelled', expires_at = null
   where user_id = v_uid and status in ('tentative', 'review');
  -- Confirmed bookings stay in the hall's ledger, detached from the account.
  delete from bookings where user_id = v_uid and status <> 'confirmed';
  update bookings set user_id = null where user_id = v_uid;
  delete from favorites where user_id = v_uid;
  delete from notices where user_id = v_uid;
  delete from profiles where id = v_uid;
end $$;

-- ───────────── row level security ─────────────

alter table public.profiles enable row level security;
alter table public.cities enable row level security;
alter table public.halls enable row level security;
alter table public.hall_slots enable row level security;
alter table public.hall_photos enable row level security;
alter table public.hall_payment_methods enable row level security;
alter table public.hall_members enable row level security;
alter table public.bookings enable row level security;
alter table public.blocks enable row level security;
alter table public.favorites enable row level security;
alter table public.notices enable row level security;

create policy profiles_self_read on public.profiles for select using (id = auth.uid());
create policy profiles_self_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy cities_read on public.cities for select using (true);

create policy halls_read on public.halls for select using (published or public.is_hall_member(id));
create policy halls_member_update on public.halls for update
  using (public.is_hall_member(id)) with check (public.is_hall_member(id));
create policy halls_admin_insert on public.halls for insert with check (public.is_admin());
create policy halls_admin_delete on public.halls for delete using (public.is_admin());

create policy slots_read on public.hall_slots for select using (true);
create policy slots_member_write on public.hall_slots for all
  using (public.is_hall_member(hall_id)) with check (public.is_hall_member(hall_id));

create policy photos_read on public.hall_photos for select using (true);
create policy photos_member_write on public.hall_photos for all
  using (public.is_hall_member(hall_id)) with check (public.is_hall_member(hall_id));

-- Account numbers are for people about to pay, not for anonymous scraping.
create policy payments_read on public.hall_payment_methods for select
  using (public.is_signed_in_member() or public.is_hall_member(hall_id));
create policy payments_member_write on public.hall_payment_methods for all
  using (public.is_hall_member(hall_id)) with check (public.is_hall_member(hall_id));

create policy members_read on public.hall_members for select
  using (email = public.current_email() or public.is_admin());
create policy members_admin_write on public.hall_members for all
  using (public.is_admin()) with check (public.is_admin());

-- Read-only from the client: every change goes through the functions above.
create policy bookings_read on public.bookings for select
  using (user_id = auth.uid() or public.is_hall_member(hall_id));

create policy blocks_member_read on public.blocks for select using (public.is_hall_member(hall_id));

create policy favorites_own on public.favorites for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_signed_in_member());

create policy notices_own_read on public.notices for select using (user_id = auth.uid());
create policy notices_own_update on public.notices for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Owners may tune their hall, but not promote it, re-rate it or move it.
revoke update on public.halls from authenticated, anon;
grant update (about, amenities, deposit, hold_hours, phone, whatsapp, cancellation, published)
  on public.halls to authenticated;
-- A user may not make themselves an admin.
revoke update on public.profiles from authenticated, anon;
grant update (name, phone) on public.profiles to authenticated;
-- Notices: only the read flag.
revoke update on public.notices from authenticated, anon;
grant update (read) on public.notices to authenticated;

-- Functions: nothing is callable unless listed here.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.today_ly(), public.current_email(), public.is_signed_in_member(), public.is_admin(),
  public.is_hall_member(uuid), public.hall_availability(uuid, date, date)
  to anon, authenticated;
grant execute on function
  public.create_booking(uuid, uuid, date, text, int, text, text, text),
  public.submit_receipt(uuid, text, text, uuid),
  public.cancel_booking(uuid),
  public.rate_booking(uuid, int),
  public.decide_booking(uuid, text, text),
  public.create_manual_booking(uuid, uuid, date, text, text, boolean, text),
  public.set_block(uuid, date, uuid, boolean, text),
  public.delete_my_data()
  to authenticated;

insert into public.cities (id, name, live, position) values
  ('misrata', 'مصراتة', true, 1),
  ('tripoli', 'طرابلس', false, 2),
  ('benghazi', 'بنغازي', false, 3),
  ('zliten', 'زليتن', false, 4);
