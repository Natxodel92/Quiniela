-- =====================================================================
--  El Porrazo · recuperar datos de una copia de seguridad
--  Vuelve a poner lo que se haya BORRADO. Lo que existe no lo toca: si algo
--  se cambió por error (en vez de borrarse), hay que arreglarlo aparte.
--
--  1. Antes de nada, haz una copia de cómo está todo ahora.
--  2. Elige una copia en Storage > copias y cárgala en copias_cargadas
--     (función "copias" con {"cargar": "<nombre>.json.gz"}).
--  3. Cambia el nombre de abajo y ejecuta este archivo entero.
--  4. Al acabar: delete from public.copias_cargadas;
-- =====================================================================
begin;
create temp table copia on commit drop as
  select datos -> 'tablas' as d from public.copias_cargadas where nombre = 'PON-AQUI-EL-NOMBRE.json.gz';
do $$ begin if not exists (select 1 from copia) then raise exception 'Esa copia no está cargada'; end if; end $$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
    email_change_confirm_status, phone_change, phone_change_token, reauthentication_token,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at, is_sso_user, is_anonymous)
  select instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    coalesce(confirmation_token, ''), coalesce(recovery_token, ''), coalesce(email_change_token_new, ''),
    coalesce(email_change, ''), coalesce(email_change_token_current, ''), coalesce(email_change_confirm_status, 0),
    coalesce(phone_change, ''), coalesce(phone_change_token, ''), coalesce(reauthentication_token, ''),
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at, is_sso_user, is_anonymous
  from copia, jsonb_populate_recordset(null::auth.users, d -> 'usuarios') on conflict do nothing;
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at, id)
  select provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at, id
  from copia, jsonb_populate_recordset(null::auth.identities, d -> 'identidades') on conflict do nothing;

insert into public.perfiles           select r.* from copia, jsonb_populate_recordset(null::public.perfiles, d -> 'perfiles') r on conflict do nothing;
insert into public.competiciones      select r.* from copia, jsonb_populate_recordset(null::public.competiciones, d -> 'competiciones') r on conflict do nothing;
insert into public.ligas              select r.* from copia, jsonb_populate_recordset(null::public.ligas, d -> 'ligas') r on conflict do nothing;
insert into public.miembros           select r.* from copia, jsonb_populate_recordset(null::public.miembros, d -> 'miembros') r on conflict do nothing;
insert into public.jornadas           select r.* from copia, jsonb_populate_recordset(null::public.jornadas, d -> 'jornadas') r on conflict do nothing;
insert into public.partidos           select r.* from copia, jsonb_populate_recordset(null::public.partidos, d -> 'partidos') r on conflict do nothing;
insert into public.pronosticos        select r.* from copia, jsonb_populate_recordset(null::public.pronosticos, d -> 'pronosticos') r on conflict do nothing;
insert into public.suscripciones_push select r.* from copia, jsonb_populate_recordset(null::public.suscripciones_push, d -> 'suscripciones_push') r on conflict do nothing;
insert into public.avisos_enviados    select r.* from copia, jsonb_populate_recordset(null::public.avisos_enviados, d -> 'avisos_enviados') r on conflict do nothing;
commit;
