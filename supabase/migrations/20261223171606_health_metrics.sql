create table public.metrics (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  kind text not null,
  value numeric not null,
  source text not null check (source in ('tata', 'claude', 'health')),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (day, kind),
  check (case kind
    when 'weight' then value between 25 and 250      -- kg
    when 'sleep' then value between 0 and 1440       -- phút
    when 'steps' then value between 0 and 200000
    else false end)
);
comment on table public.metrics is 'Mỗi ngày mỗi loại một số. Số Tata nhập tay luôn thắng số từ Apple Health.';
-- Chưa có policy nào: app chưa có đăng nhập, nên ngoài hàm log_weight không ai đọc hay ghi được.
alter table public.metrics enable row level security;
revoke all on public.metrics from anon, authenticated;

create schema private;
revoke all on schema private from public, anon, authenticated;

create table private.health_key (
  only_one boolean primary key default true check (only_one),
  hash bytea not null
);

-- Tata tự chạy trong SQL Editor. Mã chỉ hiện một lần, ở đây chỉ giữ bản băm; chạy lại thì mã cũ hết hiệu lực.
create function private.new_health_key() returns text
language plpgsql set search_path = '' as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into private.health_key (hash) values (sha256(convert_to(k, 'UTF8')))
  on conflict (only_one) do update set hash = excluded.hash;
  return k;
end $$;
revoke all on function private.new_health_key() from public, anon, authenticated;

-- Phím tắt iPhone gọi hàm này. Nhận "54,2 kg" lẫn "54.2".
create function public.log_weight(p_key text, p_value text, p_day date) returns text
language plpgsql security definer set search_path = '' as $$
declare v numeric := replace(substring(p_value from '\d+(?:[.,]\d+)?'), ',', '.')::numeric;
begin
  if not exists (select 1 from private.health_key where hash = sha256(convert_to(p_key, 'UTF8'))) then
    raise exception 'Sai mã' using errcode = '42501';
  end if;
  if v is null or p_day is null or p_day > (now() at time zone 'Asia/Ho_Chi_Minh')::date then
    raise exception 'Thiếu cân nặng hoặc ngày chưa đúng' using errcode = '22023';
  end if;
  insert into public.metrics as m (day, kind, value, source) values (p_day, 'weight', round(v, 1), 'health')
  on conflict (day, kind) do update set value = excluded.value, updated_at = now()
    where m.source = 'health' and m.deleted_at is null;
  if not found then return 'Giữ số Tata đã nhập ngày ' || to_char(p_day, 'DD/MM'); end if;
  return 'Đã ghi ' || replace(round(v, 1)::text, '.', ',') || ' kg, ngày ' || to_char(p_day, 'DD/MM');
end $$;
revoke all on function public.log_weight(text, text, date) from public, authenticated;
grant execute on function public.log_weight(text, text, date) to anon;
