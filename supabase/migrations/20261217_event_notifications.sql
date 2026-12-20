alter table public.users add column if not exists bot_started boolean not null default false;
alter table public.users add column if not exists event_notifications boolean not null default true;
