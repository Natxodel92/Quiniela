-- =====================================================================
--  El Porrazo · avisos al móvil desde Supabase
--  Cada 5 min llama a la Edge Function "avisos" (supabase/functions/avisos),
--  que avisa 2 h antes de cada cierre. Sustituye a la tarea de GitHub
--  Actions, que se saltaba casi todas las pasadas.
--
--  Aplicado en pruebas y en la web buena el 17/12/2026. La URL es la del proyecto:
--    web buena: omtridcaktskigdctbbw · pruebas: qsxxpnypqupkaacdvtsf
--  Requiere pg_cron y pg_net (ya activados por supabase/vigia.sql).
-- =====================================================================

-- Contraseña entre la tarea y la función: se inventa sola y no sale de aquí
insert into public.ajustes_privados (clave, valor)
values ('clave_avisos', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (clave) do nothing;

select cron.schedule(
  'avisos-movil',
  '1-59/5 * * * *',
  $$
  select net.http_post(
    url := 'https://omtridcaktskigdctbbw.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-clave', (select valor from public.ajustes_privados where clave = 'clave_avisos')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Aviso de prueba a todos los móviles: el mismo net.http_post con body := '{"prueba": true}'
-- Qué mandaría a una hora, sin mandar nada:           body := '{"simular": "2026-12-19T11:05:00Z"}'
-- Ver lo que ha hecho:  select * from public.avisos_enviados order by enviado desc;
-- Pararlo:              select cron.unschedule('avisos-movil');
