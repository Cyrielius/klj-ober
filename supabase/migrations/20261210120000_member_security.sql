-- KLJ Bestelsysteem — beveiliging: sessieleden, PIN buiten de leesbare tabel, join-RPC.
-- Voer dit één keer uit in de Supabase SQL Editor. Idempotent: opnieuw uitvoeren mag.
--
-- Wat dit doet:
--   1. Elke sessie krijgt leden (host, ober, keuken). Enkel leden kunnen die sessie lezen/wijzigen.
--   2. De PIN verhuist naar een aparte tabel die geen enkele client kan lezen.
--   3. Aanmelden gaat via klj_join_session (code + PIN voor host, code voor ober/keuken) met rate limit.
--   4. De quiz blijft de bestelsessie read-only uitlezen via twee code-gebaseerde RPC's.

create extension if not exists pgcrypto;

-- ── 1. Leden per sessie ────────────────────────────────────────────────
create table if not exists public.klj_session_members (
  session_id uuid not null references public.klj_sessions(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'staff',
  name text,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id, role)
);
alter table public.klj_session_members enable row level security;
revoke all on table public.klj_session_members from public, anon, authenticated;

-- ── 2. PIN in een aparte, niet-leesbare tabel ──────────────────────────
create table if not exists public.klj_session_secrets (
  session_id uuid primary key references public.klj_sessions(id) on delete cascade,
  pin text not null,
  created_at timestamptz not null default now()
);
alter table public.klj_session_secrets enable row level security;
revoke all on table public.klj_session_secrets from public, anon, authenticated;

-- Bestaande PIN's overzetten en daarna de leesbare kolom verwijderen.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'klj_sessions' and column_name = 'pin'
  ) then
    insert into public.klj_session_secrets (session_id, pin)
    select id, pin from public.klj_sessions where pin is not null
    on conflict (session_id) do nothing;
    execute 'alter table public.klj_sessions drop column pin';
  end if;
end $$;

-- ── 3. Hulpfuncties ────────────────────────────────────────────────────
create or replace function public.klj_has_session_access(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.klj_session_members m
    where m.session_id = p_session_id and m.user_id = auth.uid()
  );
$$;

create or replace function public.klj_is_session_host(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.klj_session_members m
    where m.session_id = p_session_id and m.user_id = auth.uid() and m.role = 'host'
  );
$$;

create or replace function public.klj_box_access(p_box_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.klj_boxes b
    join public.klj_session_members m on m.session_id = b.session_id
    where b.id = p_box_id and m.user_id = auth.uid()
  );
$$;

revoke all on function public.klj_has_session_access(uuid) from public, anon;
revoke all on function public.klj_is_session_host(uuid) from public, anon;
revoke all on function public.klj_box_access(uuid) from public, anon;
grant execute on function public.klj_has_session_access(uuid) to authenticated;
grant execute on function public.klj_is_session_host(uuid) to authenticated;
grant execute on function public.klj_box_access(uuid) to authenticated;

-- ── 4. Rate limit voor aanmelden ──────────────────────────────────────
create table if not exists public.klj_join_attempts (
  id bigserial primary key,
  user_id uuid,
  code text,
  attempted_at timestamptz not null default now()
);
alter table public.klj_join_attempts enable row level security;
revoke all on table public.klj_join_attempts from public, anon, authenticated;
create index if not exists klj_join_attempts_lookup on public.klj_join_attempts (user_id, code, attempted_at desc);

-- ── 5. Sessie aanmaken ─────────────────────────────────────────────────
create or replace function public.klj_create_session(p_event_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text;
  v_pin text;
  v_row public.klj_sessions;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'Niet aangemeld.');
  end if;
  if length(trim(coalesce(p_event_name, ''))) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Vul een evenementnaam in.');
  end if;

  loop
    v_code := lpad((100000 + floor(random() * 900000))::int::text, 6, '0');
    exit when not exists (select 1 from public.klj_sessions s where s.code = v_code);
  end loop;
  v_pin := lpad((1000 + floor(random() * 9000))::int::text, 4, '0');

  insert into public.klj_sessions (code, event_name)
  values (v_code, trim(p_event_name))
  returning * into v_row;

  insert into public.klj_session_secrets (session_id, pin) values (v_row.id, v_pin);
  insert into public.klj_session_members (session_id, user_id, role, name)
  values (v_row.id, auth.uid(), 'host', 'Host');

  return jsonb_build_object('ok', true, 'session', to_jsonb(v_row));
end;
$$;

-- ── 6. Aanmelden (host met PIN, ober/keuken met code) ─────────────────
create or replace function public.klj_join_session(p_code text, p_pin text, p_role text, p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
  v_pin text := trim(coalesce(p_pin, ''));
  v_role text := case when p_role in ('host', 'waiter', 'kitchen', 'staff') then p_role else 'waiter' end;
  v_session public.klj_sessions;
  v_stored_pin text;
  v_attempts int;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'Niet aangemeld.');
  end if;
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'Vul de sessiecode in.');
  end if;

  delete from public.klj_join_attempts where attempted_at < now() - interval '1 hour';
  select count(*) into v_attempts
  from public.klj_join_attempts
  where user_id = auth.uid() and code = v_code and attempted_at > now() - interval '10 minutes';
  if v_attempts >= 15 then
    return jsonb_build_object('ok', false, 'error', 'Te veel pogingen. Probeer over 10 minuten opnieuw.');
  end if;

  select s.* into v_session from public.klj_sessions s where s.code = v_code;
  if not found then
    insert into public.klj_join_attempts (user_id, code) values (auth.uid(), v_code);
    return jsonb_build_object('ok', false, 'error', 'Sessie niet gevonden.');
  end if;

  if v_role = 'host' then
    select pin into v_stored_pin from public.klj_session_secrets where session_id = v_session.id;
    if v_stored_pin is null or v_stored_pin <> v_pin then
      insert into public.klj_join_attempts (user_id, code) values (auth.uid(), v_code);
      return jsonb_build_object('ok', false, 'error', 'Onjuiste PIN.');
    end if;
  end if;

  if v_session.closed_at is not null and v_role <> 'host' then
    return jsonb_build_object('ok', false, 'error', 'Dit evenement is afgesloten.');
  end if;

  insert into public.klj_session_members (session_id, user_id, role, name)
  values (v_session.id, auth.uid(), v_role, nullif(trim(coalesce(p_name, '')), ''))
  on conflict (session_id, user_id, role) do update
    set name = coalesce(excluded.name, public.klj_session_members.name);

  delete from public.klj_join_attempts where user_id = auth.uid() and code = v_code;
  return jsonb_build_object('ok', true, 'session', to_jsonb(v_session));
end;
$$;

-- ── 7. PIN tonen aan de host ──────────────────────────────────────────
create or replace function public.klj_get_session_pin(p_session_id uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_pin text;
begin
  if not public.klj_is_session_host(p_session_id) then
    raise exception 'Enkel de host kan de PIN zien.';
  end if;
  select pin into v_pin from public.klj_session_secrets where session_id = p_session_id;
  return v_pin;
end;
$$;

-- ── 8. Read-only koppeling voor de quiz (enkel op code) ────────────────
create or replace function public.klj_find_session(p_code text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'code', s.code, 'event_name', s.event_name, 'closed_at', s.closed_at)
  from public.klj_sessions s
  where s.code = regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
$$;

create or replace function public.klj_order_products(p_code text)
returns setof public.klj_products
language sql stable security definer set search_path = ''
as $$
  select p.* from public.klj_products p
  join public.klj_sessions s on s.id = p.session_id
  where s.code = regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g')
  order by p.sort_order;
$$;

create or replace function public.klj_order_rows(p_code text)
returns setof public.klj_orders
language sql stable security definer set search_path = ''
as $$
  select o.* from public.klj_orders o
  join public.klj_sessions s on s.id = o.session_id
  where s.code = regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g')
  order by o.created_at;
$$;

-- ── 9. Oude open policies weghalen ────────────────────────────────────
drop policy if exists "anon_select_sessions" on public.klj_sessions;
drop policy if exists "anon_insert_sessions" on public.klj_sessions;
drop policy if exists "anon_update_sessions" on public.klj_sessions;
drop policy if exists "anon_delete_sessions" on public.klj_sessions;
drop policy if exists "anon_select_products" on public.klj_products;
drop policy if exists "anon_insert_products" on public.klj_products;
drop policy if exists "anon_update_products" on public.klj_products;
drop policy if exists "anon_delete_products" on public.klj_products;
drop policy if exists "anon_select_tables" on public.klj_tables;
drop policy if exists "anon_insert_tables" on public.klj_tables;
drop policy if exists "anon_update_tables" on public.klj_tables;
drop policy if exists "anon_delete_tables" on public.klj_tables;
drop policy if exists "anon_select_orders" on public.klj_orders;
drop policy if exists "anon_insert_orders" on public.klj_orders;
drop policy if exists "anon_update_orders" on public.klj_orders;
drop policy if exists "anon_delete_orders" on public.klj_orders;
drop policy if exists "anon_select_order_events" on public.klj_order_events;
drop policy if exists "anon_insert_order_events" on public.klj_order_events;
drop policy if exists "anon_update_order_events" on public.klj_order_events;
drop policy if exists "anon_delete_order_events" on public.klj_order_events;
drop policy if exists "anon_select_kitchen_sessions" on public.klj_kitchen_sessions;
drop policy if exists "anon_insert_kitchen_sessions" on public.klj_kitchen_sessions;
drop policy if exists "anon_update_kitchen_sessions" on public.klj_kitchen_sessions;
drop policy if exists "anon_delete_kitchen_sessions" on public.klj_kitchen_sessions;
drop policy if exists "anon_select_print_queue" on public.klj_print_queue;
drop policy if exists "anon_insert_print_queue" on public.klj_print_queue;
drop policy if exists "anon_update_print_queue" on public.klj_print_queue;
drop policy if exists "anon_delete_print_queue" on public.klj_print_queue;
drop policy if exists "anon_select_boxes" on public.klj_boxes;
drop policy if exists "anon_insert_boxes" on public.klj_boxes;
drop policy if exists "anon_update_boxes" on public.klj_boxes;
drop policy if exists "anon_delete_boxes" on public.klj_boxes;
drop policy if exists "anon_select_box_items" on public.klj_box_items;
drop policy if exists "anon_insert_box_items" on public.klj_box_items;
drop policy if exists "anon_update_box_items" on public.klj_box_items;
drop policy if exists "anon_delete_box_items" on public.klj_box_items;
drop policy if exists "anon_select_kitchen_workers" on public.klj_kitchen_workers;
drop policy if exists "anon_insert_kitchen_workers" on public.klj_kitchen_workers;
drop policy if exists "anon_update_kitchen_workers" on public.klj_kitchen_workers;
drop policy if exists "anon_delete_kitchen_workers" on public.klj_kitchen_workers;
drop policy if exists "anon_select_push_subscriptions" on public.klj_push_subscriptions;
drop policy if exists "anon_insert_push_subscriptions" on public.klj_push_subscriptions;
drop policy if exists "anon_update_push_subscriptions" on public.klj_push_subscriptions;
drop policy if exists "anon_delete_push_subscriptions" on public.klj_push_subscriptions;

-- ── 10. Nieuwe policies: enkel leden van de sessie ────────────────────
drop policy if exists "member_select_sessions" on public.klj_sessions;
create policy "member_select_sessions" on public.klj_sessions
  for select to authenticated using (public.klj_has_session_access(id));
drop policy if exists "member_update_sessions" on public.klj_sessions;
create policy "member_update_sessions" on public.klj_sessions
  for update to authenticated using (public.klj_has_session_access(id)) with check (public.klj_has_session_access(id));
drop policy if exists "host_delete_sessions" on public.klj_sessions;
create policy "host_delete_sessions" on public.klj_sessions
  for delete to authenticated using (public.klj_is_session_host(id));

drop policy if exists "member_all_products" on public.klj_products;
create policy "member_all_products" on public.klj_products
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_tables" on public.klj_tables;
create policy "member_all_tables" on public.klj_tables
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_orders" on public.klj_orders;
create policy "member_all_orders" on public.klj_orders
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_order_events" on public.klj_order_events;
create policy "member_all_order_events" on public.klj_order_events
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_kitchen_sessions" on public.klj_kitchen_sessions;
create policy "member_all_kitchen_sessions" on public.klj_kitchen_sessions
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_print_queue" on public.klj_print_queue;
create policy "member_all_print_queue" on public.klj_print_queue
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_boxes" on public.klj_boxes;
create policy "member_all_boxes" on public.klj_boxes
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_box_items" on public.klj_box_items;
create policy "member_all_box_items" on public.klj_box_items
  for all to authenticated using (public.klj_box_access(box_id)) with check (public.klj_box_access(box_id));

drop policy if exists "member_all_kitchen_workers" on public.klj_kitchen_workers;
create policy "member_all_kitchen_workers" on public.klj_kitchen_workers
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

drop policy if exists "member_all_push_subscriptions" on public.klj_push_subscriptions;
create policy "member_all_push_subscriptions" on public.klj_push_subscriptions
  for all to authenticated using (public.klj_has_session_access(session_id)) with check (public.klj_has_session_access(session_id));

-- ── 11. Rechten ───────────────────────────────────────────────────────
revoke all on function public.klj_create_session(text) from public, anon;
revoke all on function public.klj_join_session(text, text, text, text) from public, anon;
revoke all on function public.klj_get_session_pin(uuid) from public, anon;
revoke all on function public.klj_find_session(text) from public, authenticated;
revoke all on function public.klj_order_products(text) from public, authenticated;
revoke all on function public.klj_order_rows(text) from public, authenticated;

grant execute on function public.klj_create_session(text) to authenticated;
grant execute on function public.klj_join_session(text, text, text, text) to authenticated;
grant execute on function public.klj_get_session_pin(uuid) to authenticated;
grant execute on function public.klj_find_session(text) to anon;
grant execute on function public.klj_order_products(text) to anon;
grant execute on function public.klj_order_rows(text) to anon;
