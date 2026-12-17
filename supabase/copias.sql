-- =====================================================================
--  El Porrazo · copia de seguridad diaria
--  Cada madrugada llama a la Edge Function "copias" (supabase/functions/copias),
--  que guarda una copia comprimida en Storage > copias (privado).
--  Para recuperar datos: supabase/restaurar.sql
--  La URL es la del proyecto:
--    web buena: omtridcaktskigdctbbw · pruebas: qsxxpnypqupkaacdvtsf
-- =====================================================================

-- Foto de todos los datos en un solo JSON. Incluye las cuentas (apodo y PIN
-- cifrado), para que nadie pierda el acceso. No incluye las claves del robot.
create or replace function public.copia_seguridad() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('hecha', now(), 'tablas', jsonb_build_object(
    'usuarios',           (select coalesce(jsonb_agg(to_jsonb(t) - 'confirmed_at'), '[]') from auth.users t),
    'identidades',        (select coalesce(jsonb_agg(to_jsonb(t) - 'email'), '[]') from auth.identities t),
    'perfiles',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.perfiles t),
    'competiciones',      (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.competiciones t),
    'ligas',              (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.ligas t),
    'miembros',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.miembros t),
    'jornadas',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.jornadas t),
    'partidos',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.partidos t),
    'pronosticos',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.pronosticos t),
    'suscripciones_push', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.suscripciones_push t),
    'avisos_enviados',    (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.avisos_enviados t)
  ))
$$;
-- Muy importante: desde la web nadie puede pedirla, solo el propio servidor
revoke all on function public.copia_seguridad() from public, anon, authenticated;
grant execute on function public.copia_seguridad() to service_role;

-- Donde se deja una copia cuando hay que recuperar algo. Normalmente, vacía.
create table if not exists public.copias_cargadas (
  nombre  text primary key,
  datos   jsonb not null,
  cargada timestamptz not null default now()
);
alter table public.copias_cargadas enable row level security;   -- sin políticas: nadie desde la web
revoke all on public.copias_cargadas from anon, authenticated;

-- Contraseña entre la tarea y la función: se inventa sola y no sale de aquí
insert into public.ajustes_privados (clave, valor)
values ('clave_copias', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (clave) do nothing;

-- Cada día a las 04:15 UTC (05:15 en invierno, 06:15 en verano)
select cron.schedule('copia-diaria', '15 4 * * *', $$
  select net.http_post(
    url := 'https://omtridcaktskigdctbbw.supabase.co/functions/v1/copias',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-clave', (select valor from public.ajustes_privados where clave = 'clave_copias')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);

-- Lo único que crecía sin parar en la base de datos era el historial de las
-- tareas automáticas: se queda con los últimos 7 días.
select cron.schedule('limpiar-historial', '25 4 * * *',
  $$delete from cron.job_run_details where start_time < now() - interval '7 days'$$);

-- Ver las copias: Supabase > Storage > copias (desde ahí también se descargan)
