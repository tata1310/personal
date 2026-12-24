-- Một Phím tắt iPhone gửi cả bước chân, tập luyện, giấc ngủ và cân nặng.
alter table public.metrics drop constraint metrics_check;
alter table public.metrics add constraint metrics_check check (case kind
  when 'weight' then value between 25 and 250      -- kg
  when 'sleep' then value between 0 and 1440       -- phút
  when 'steps' then value between 0 and 200000
  when 'exercise' then value between 0 and 1440    -- phút
  when 'study' then value between 0 and 1440       -- phút
  when 'energy' then value in (1, 2, 3, 4, 5)
  else false end);

-- "54,2 kg" lẫn "54.2". Với số đếm, "6.432" là sáu nghìn.
create function private.health_num(t text, counting boolean) returns numeric
language sql immutable set search_path = '' as $$
  select case when counting and t ~ '^\s*\d{1,3}([.,\s]\d{3})+(\D|$)'
    then regexp_replace(substring(t from '\d{1,3}(?:[.,\s]\d{3})+'), '\D', '', 'g')::numeric
    else replace(substring(t from '\d+(?:[.,]\d+)?'), ',', '.')::numeric end
$$;
revoke all on function private.health_num(text, boolean) from public, anon, authenticated;

-- Phím tắt gửi mỗi loại thành từng cột chữ, mỗi mẫu một dòng, ngày giờ dạng ISO 8601.
create function public.log_health(p_key text,
  p_steps_day text default '', p_steps text default '',
  p_exercise_day text default '', p_exercise text default '',
  p_sleep_start text default '', p_sleep_end text default '', p_sleep_kind text default '',
  p_weight_day text default '', p_weight text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare
  iso constant text := '^\d{4}-\d\d-\d\d';
  today constant date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  a text[]; b text[]; c text[]; k text; n int; said text := '';
  rec record;
begin
  if not exists (select 1 from private.health_key where hash = sha256(convert_to(p_key, 'UTF8'))) then
    raise exception 'Sai mã' using errcode = '42501';
  end if;
  if length(concat(p_steps_day, p_steps, p_exercise_day, p_exercise, p_sleep_start, p_sleep_end, p_sleep_kind, p_weight_day, p_weight)) > 500000 then
    raise exception 'Gửi nhiều quá, chọn 7 ngày gần đây thôi' using errcode = '22023';
  end if;

  for rec in select * from (values
    ('steps', 'bước chân', p_steps_day, p_steps), ('exercise', 'tập luyện', p_exercise_day, p_exercise), ('weight', 'cân nặng', p_weight_day, p_weight)) x(kind, name, days, vals)
  loop
    a := regexp_split_to_array(trim(both E' \r\n\t' from rec.days), '\r?\n'); b := regexp_split_to_array(trim(both E' \r\n\t' from rec.vals), '\r?\n');
    if coalesce(rec.days, '') !~ '\S' and coalesce(rec.vals, '') !~ '\S' then continue; end if;
    if cardinality(a) is distinct from cardinality(b) or exists (select 1 from unnest(a) d where trim(d) !~ iso) then
      raise exception 'Phần % chưa khớp: kiểm tra ngày đã để dạng ISO 8601 chưa', rec.name using errcode = '22023';
    end if;
    -- Ngày đầu trong 7 ngày có thể bị cắt nửa chừng, nên chỉ nhận 6 ngày gần nhất.
    insert into public.metrics as m (day, kind, value, source)
    select d, rec.kind, case when rec.kind = 'weight' then round((array_agg(v order by i desc))[1], 1) else round(sum(v)) end, 'health'
    from (select left(trim(x), 10)::date d, private.health_num(y, rec.kind = 'steps') v, i from unnest(a, b) with ordinality u(x, y, i)) s
    where v is not null and d between today - 5 and today
    group by d having sum(v) > 0
    on conflict (day, kind) do update set value = excluded.value
      where m.source = 'health' and m.deleted_at is null and m.value <> excluded.value;
    get diagnostics n = row_count;
    said := said || format(', %s %s ngày', rec.name, n);
  end loop;

  if coalesce(p_sleep_start, '') ~ '\S' then
    a := regexp_split_to_array(trim(both E' \r\n\t' from p_sleep_start), '\r?\n'); b := regexp_split_to_array(trim(both E' \r\n\t' from p_sleep_end), '\r?\n');
    c := regexp_split_to_array(trim(both E' \r\n\t' from p_sleep_kind), '\r?\n');
    if cardinality(a) is distinct from cardinality(b) or cardinality(a) is distinct from cardinality(c)
      or exists (select 1 from unnest(a || b) d where trim(d) !~ (iso || 'T\d\d:\d\d')) then
      raise exception 'Phần giấc ngủ chưa khớp: kiểm tra ngày đã để dạng ISO 8601 có giờ chưa' using errcode = '22023';
    end if;
    -- Bỏ lúc thức và lúc chỉ nằm trên giường. Nhiều nguồn ghi chồng nhau thì tính một lần.
    -- Ngủ từ 18 giờ trở đi tính cho ngày hôm sau, là ngày thức dậy.
    insert into public.metrics as m (day, kind, value, source)
    select d, 'sleep', round(sum(extract(epoch from upper(r) - lower(r))) / 60), 'health'
    from (select d, unnest(range_agg(tstzrange(s, e))) r
      from (select s, e, ((s at time zone 'Asia/Ho_Chi_Minh') + interval '6 hours')::date d
        from (select trim(x)::timestamptz s, trim(y)::timestamptz e, z from unnest(a, b, c) u(x, y, z)) t
        where e > s and z !~* 'awake|in ?bed|thức|giường|^\s*[02]\s*$') q
      where d between today - 5 and today group by d) g
    group by d having sum(extract(epoch from upper(r) - lower(r))) >= 60
    on conflict (day, kind) do update set value = excluded.value
      where m.source = 'health' and m.deleted_at is null and m.value <> excluded.value;
    get diagnostics n = row_count;
    said := said || format(', giấc ngủ %s ngày', n);
  end if;
  return case when said = '' then 'Không có số nào từ Sức khỏe' else 'Đã cập nhật ' || substr(said, 3) end;
end $$;
revoke all on function public.log_health(text, text, text, text, text, text, text, text, text, text) from public, authenticated;
grant execute on function public.log_health(text, text, text, text, text, text, text, text, text, text) to anon;
