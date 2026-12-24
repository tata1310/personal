-- Planner đợt 1: mọi thứ Tata ghi, khóa theo đúng một email, và một cửa đồng bộ duy nhất.

-- Email chủ sổ nằm trong cơ sở dữ liệu, không nằm trong repo công khai. Thêm một lần:
--   insert into private.owner (email) values ('...');
create table private.owner (
  only_one boolean primary key default true check (only_one),
  email text not null check (email = lower(email))
);

-- Token cấp cho ứng dụng ngoài (Claude ở đợt 2) có client_id, nên hiện chưa đọc được gì.
create function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.jwt() ->> 'client_id' is null
     and exists (select 1 from private.owner where email = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function private.is_owner() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_owner() to authenticated;

create sequence public.planner_rev;
revoke all on sequence public.planner_rev from anon, authenticated;

-- Mỗi lần ghi nhận một số thứ tự tăng dần. Khóa để số nhỏ không xuất hiện sau số lớn, máy khác không sót dòng.
create function private.stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(2027);
  new.rev := nextval('public.planner_rev');
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.stamp() from public, anon, authenticated;

create function private.valid_item(id text, kind text, day date, d jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(d) = 'object' and octet_length(d::text) < 1000000
    and id like kind || ':%' and length(id) <= 120
    and case kind
      when 'habit' then length(trim(d ->> 'name')) between 1 and 80 and (d ->> 'goal') in ('1','2','3','4','5','6','7')
      when 'check' then day is not null and id = 'check:' || substr(d ->> 'habit', 7) || ':' || day
      when 'diary' then id = 'diary:' || day and jsonb_typeof(d -> 'body') = 'string'
      when 'plan' then id = 'plan:' || day and jsonb_typeof(d -> 'body') = 'string'
      when 'review' then id = 'review:' || day and jsonb_typeof(d -> 'body') = 'string'
      when 'note' then jsonb_typeof(d -> 'body') = 'string' and jsonb_typeof(d -> 'title') = 'string'
      when 'book' then length(trim(d ->> 'title')) between 1 and 300 and (d ->> 'state') in ('todo','doing','done') and (d ->> 'total')::numeric > 0
      when 'course' then length(trim(d ->> 'title')) between 1 and 300 and (d ->> 'state') in ('todo','doing','done') and (d ->> 'total')::numeric > 0
      when 'progress' then day is not null and length(d ->> 'item') > 0 and (d ->> 'n')::numeric <> 0
      when 'goal' then length(trim(d ->> 'title')) between 1 and 300 and (d ->> 'period') ~ '^\d{4}(-(Q[1-4]|0[1-9]|1[0-2]))?$'
      when 'setting' then true
      else false end, false)
$$;
revoke all on function private.valid_item(text, text, date, jsonb) from public, anon;
grant execute on function private.valid_item(text, text, date, jsonb) to authenticated;

create table public.items (
  id text primary key,
  kind text not null,
  day date,
  data jsonb not null,
  source text not null default 'tata' check (source in ('tata', 'claude')),
  status text not null default 'final' check (status in ('draft', 'final')),
  rev bigint not null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (private.valid_item(id, kind, day, data))
);
comment on table public.items is 'Mỗi thói quen, lần đánh dấu, nhật ký, note, sách, khóa học, mục tiêu là một dòng. Xóa là đặt deleted_at.';
create index items_rev on public.items (rev);
create trigger stamp before insert or update on public.items for each row execute function private.stamp();
alter table public.items enable row level security;

alter table public.metrics drop constraint metrics_check;
alter table public.metrics add constraint metrics_check check (case kind
  when 'weight' then value between 25 and 250      -- kg
  when 'sleep' then value between 0 and 1440       -- phút
  when 'steps' then value between 0 and 200000
  when 'study' then value between 0 and 1440       -- phút
  when 'energy' then value in (1, 2, 3, 4, 5)
  else false end);
alter table public.metrics add column rev bigint not null default 0;
alter table public.metrics alter column rev drop default;
create index metrics_rev on public.metrics (rev);
create trigger stamp before insert or update on public.metrics for each row execute function private.stamp();
update public.metrics set rev = 0;  -- cấp số cho dòng đã có

revoke all on public.items, public.metrics from anon, authenticated;
-- Không cấp quyền delete cho ai.
grant select, insert, update on public.items, public.metrics to authenticated;
create policy owner_all on public.items to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));
create policy owner_all on public.metrics to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));

-- Cửa đồng bộ. p_rows: các dòng máy này vừa sửa, kèm rev lần trước thấy. Dòng nào rev đã khác thì không ghi đè,
-- trả bản trên máy chủ về để app tự trộn rồi gửi lại.
create function public.sync(p_since bigint, p_rows jsonb default '[]') returns jsonb
language plpgsql set search_path = '' as $$
declare r jsonb; v_id text; v_kind text; v_day date; v_del timestamptz; v_rev bigint;
  touched text[] := '{}'; rejected jsonb := '[]';
begin
  if not private.is_owner() then raise exception 'Không phải chủ sổ' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(2027);
  for r in select * from jsonb_array_elements(p_rows) loop
    v_id := r ->> 'id';
    begin
      v_kind := r ->> 'kind'; v_day := (r ->> 'day')::date; v_rev := coalesce((r ->> 'rev')::bigint, 0);
      v_del := case when (r ->> 'deleted')::boolean then now() end;
      if v_kind in ('weight', 'sleep', 'steps', 'study', 'energy') then
        if v_id is distinct from v_kind || ':' || v_day then raise exception 'id sai' using errcode = '22023'; end if;
        insert into public.metrics as m (day, kind, value, source, deleted_at)
        values (v_day, v_kind, (r -> 'data' ->> 'v')::numeric, r ->> 'source', v_del)
        on conflict (day, kind) do update set value = excluded.value, source = excluded.source, deleted_at = excluded.deleted_at
          where m.rev = v_rev;
      else
        insert into public.items as i (id, kind, day, data, source, status, deleted_at)
        values (v_id, v_kind, v_day, r -> 'data', r ->> 'source', r ->> 'status', v_del)
        on conflict (id) do update set day = excluded.day, data = excluded.data, source = excluded.source, status = excluded.status, deleted_at = excluded.deleted_at
          where i.rev = v_rev and i.kind = excluded.kind;
      end if;
      touched := touched || v_id;
    exception when check_violation or not_null_violation or data_exception then
      rejected := rejected || jsonb_build_object('id', v_id, 'why', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('rejected', rejected,
    'rev', greatest(p_since, (select max(rev) from public.items), (select max(rev) from public.metrics)),
    'rows', coalesce((select jsonb_agg(x) from (
      select id, kind, day, data, source, status, rev, deleted_at is not null as deleted from public.items
        where rev > p_since or id = any (touched)
      union all
      select kind || ':' || day, kind, day, jsonb_build_object('v', value), source, 'final', rev, deleted_at is not null from public.metrics
        where rev > p_since or kind || ':' || day = any (touched)) x), '[]'));
end $$;
revoke all on function public.sync(bigint, jsonb) from public, anon;
grant execute on function public.sync(bigint, jsonb) to authenticated;
