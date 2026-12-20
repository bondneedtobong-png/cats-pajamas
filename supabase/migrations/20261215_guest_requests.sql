begin;
alter table public.users add column if not exists login_contact text unique;
alter table public.users add column if not exists email text;
alter table public.reservations add column if not exists guest_telegram text;
alter table public.reservations alter column table_id drop not null;
create or replace function public.sync_reservation_occupancy()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if TG_OP = 'UPDATE' then
    -- Preserve the current prohibition on relocation after guests sit down.
    if OLD.status = 'seated' and
      (NEW.table_id, NEW.date, NEW.time_from, NEW.time_to) is distinct from
      (OLD.table_id, OLD.date, OLD.time_from, OLD.time_to) then
      raise exception using errcode = '23514', message = 'Seated reservation cannot be relocated';
    end if;
    if NEW.status is not distinct from OLD.status then return NEW; end if;
    if not (
      (OLD.status = 'pending' and NEW.status in ('confirmed', 'cancelled')) or
      (OLD.status = 'confirmed' and NEW.status in ('seated', 'completed', 'no_show', 'cancelled')) or
      (OLD.status = 'seated' and NEW.status in ('completed', 'no_show', 'cancelled'))
    ) then
      raise exception using errcode = '23514', message = 'Invalid reservation status transition';
    end if;
  end if;

  if NEW.status = 'seated' and NEW.table_id is not null then
    -- No ON CONFLICT: a walk-in or another reservation must roll back seating.
    insert into public.table_occupancy (id, table_id, source, reservation_id, occupied_since)
    values ('occ_db_' || gen_random_uuid()::text, NEW.table_id, 'reservation', NEW.id, now());
  elsif NEW.status in ('completed', 'no_show', 'cancelled') then
    update public.table_occupancy set freed_at = now()
    where reservation_id = NEW.id and freed_at is null;
  end if;
  return NEW;
end $$;

-- Invoker privileges: no SECURITY DEFINER escalation and no callable guest RPC.
commit;
