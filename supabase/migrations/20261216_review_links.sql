alter table public.reviews add column if not exists original_url text;
alter table public.reviews add column if not exists link_key text;
create unique index if not exists reviews_link_key_idx on public.reviews(link_key) where link_key is not null;
