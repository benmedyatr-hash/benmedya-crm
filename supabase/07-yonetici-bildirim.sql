-- =====================================================================
--  BenMedya CRM — 07: yöneticiye "süresi bitiyor" bildirimi (2026-12-27)
--  Supabase SQL Editor'de BİR KEZ çalıştır. Tekrar çalıştırmak zararsız.
--  Firma bildirimlerine (03) dokunmaz; gönderici işlev: bildirim-gonder.
-- =====================================================================
create table if not exists public.yonetici_abonelik (
  endpoint  text primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  p256dh    text not null,
  auth      text not null,
  cihaz     text,
  olusturma timestamptz not null default now()
);
create table if not exists public.yonetici_deneme (
  id      bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  zaman   timestamptz not null default now()
);
-- Politika yok + yetki yok = dışarıdan yalnız aşağıdaki işlevlerle erişilir
alter table public.yonetici_abonelik enable row level security;
alter table public.yonetici_deneme   enable row level security;
revoke all on public.yonetici_abonelik, public.yonetici_deneme from anon, authenticated;

create or replace function public.yonetici_bildirim_durum(p_endpoint text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.yonetici_mi() then raise exception 'Yetki yok'; end if;
  return jsonb_build_object(
    'anahtar', (select acik from public.bildirim_anahtar where id = 1),
    'telefon', (select count(*) from public.yonetici_abonelik where user_id = auth.uid()),
    'kayitli', exists (select 1 from public.yonetici_abonelik where user_id = auth.uid() and endpoint = p_endpoint));
end $$;

create or replace function public.yonetici_abone_ol(p_endpoint text, p_p256dh text, p_auth text, p_cihaz text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.yonetici_mi() then raise exception 'Yetki yok'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'Geçersiz kayıt'; end if;
  insert into public.yonetici_abonelik (endpoint, user_id, p256dh, auth, cihaz)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_cihaz, 120))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh,
    auth = excluded.auth, cihaz = excluded.cihaz;
end $$;

create or replace function public.yonetici_abonelik_sil(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.yonetici_abonelik where endpoint = p_endpoint and user_id = auth.uid()
$$;

create or replace function public.yonetici_deneme_iste() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.yonetici_mi() then raise exception 'Yetki yok'; end if;
  insert into public.yonetici_deneme (user_id) values (auth.uid());
end $$;

-- Gönderilecekler: bitişe 7, 3, 1 gün kala ve son gün; 09:00'dan sonra günde BİR bildirim (firmalar tek mesajda).
create or replace function public.yonetici_kuyrugu() returns setof jsonb
language plpgsql security definer set search_path = public as $$
declare simdi timestamp := (now() at time zone 'Europe/Istanbul');
        bugun date := (now() at time zone 'Europe/Istanbul')::date;
begin
  return query
  with abone as (
    select a.* from public.yonetici_abonelik a join public.yoneticiler y on y.user_id = a.user_id
  ),
  biten as (
    select f.ad, f.bitis, f.bitis - bugun as gun,
           case f.bitis - bugun when 0 then 'bugün' when 1 then 'yarın' else (f.bitis - bugun) || ' gün sonra' end as ne
    from public.firmalar f
    where f.durum = 'aktif' and f.bitis - bugun in (0, 1, 3, 7)
  ),
  silinen as (delete from public.yonetici_deneme returning id, user_id),
  aday as (
    select null::uuid as user_id, 'y:' || bugun as anahtar,
           case when count(*) = 1 then min(ad) || ': süresi ' || min(ne) || ' bitiyor'
                else count(*) || ' firmanın süresi bitiyor' end as baslik,
           case when count(*) = 1 then 'Bitiş tarihi: ' || to_char(min(bitis), 'DD.MM.YYYY')
                else string_agg(ad || ': ' || ne, ', ' order by gun, ad) end as govde,
           'bitis-' || bugun as etiket
    from biten
    where simdi::time >= time '09:00' and simdi::time < time '21:00' and exists (select 1 from abone)
    having count(*) > 0
    union all
    select s.user_id, 'yd:' || s.id, 'Deneme bildirimi',
           'Süresi bitmek üzere olan firmalar bu telefona gelecek.', 'deneme'
    from silinen s
  ),
  yeni as (
    insert into public.bildirim_gonderilen (anahtar) select anahtar from aday
    on conflict do nothing returning anahtar
  )
  select jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth,
                            'baslik', ad.baslik, 'govde', ad.govde, 'etiket', ad.etiket, 'url', '/yonetim/?suz=yakin')
  from yeni y join aday ad on ad.anahtar = y.anahtar
  join abone a on ad.user_id is null or a.user_id = ad.user_id;
end $$;

revoke execute on function public.yonetici_kuyrugu() from anon, authenticated, public;
revoke execute on function public.yonetici_bildirim_durum(text), public.yonetici_abone_ol(text,text,text,text),
  public.yonetici_abonelik_sil(text), public.yonetici_deneme_iste() from anon, public;
grant  execute on function public.yonetici_bildirim_durum(text), public.yonetici_abone_ol(text,text,text,text),
  public.yonetici_abonelik_sil(text), public.yonetici_deneme_iste() to authenticated;
