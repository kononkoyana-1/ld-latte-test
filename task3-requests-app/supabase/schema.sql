-- Задача 3 — схема БД. Выполнить целиком в Supabase → SQL Editor (скрипт можно запускать повторно).

create table if not exists public.requests (
  id          uuid primary key default gen_random_uuid(),  -- клиент присылает свой id (crypto.randomUUID) для защиты от дублей
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (length(btrim(title)) > 0),
  description text not null check (length(btrim(description)) > 0),
  category    text not null check (category in ('Бот', 'Интеграция', 'Отчёт', 'Другое')),
  status      text not null default 'Новая' check (status in ('Новая', 'В работе', 'Завершена')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists requests_user_id_created_at_idx on public.requests (user_id, created_at desc);

-- updated_at обновляется автоматически при любом UPDATE
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists requests_set_updated_at on public.requests;
create trigger requests_set_updated_at
  before update on public.requests
  for each row execute function public.set_updated_at();

-- RLS: пользователь видит и меняет только свои заявки
alter table public.requests enable row level security;

drop policy if exists "requests_select_own" on public.requests;
drop policy if exists "requests_insert_own" on public.requests;
drop policy if exists "requests_update_own" on public.requests;
drop policy if exists "requests_delete_own" on public.requests;

create policy "requests_select_own" on public.requests
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "requests_insert_own" on public.requests
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "requests_update_own" on public.requests
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "requests_delete_own" on public.requests
  for delete to authenticated using ((select auth.uid()) = user_id);
