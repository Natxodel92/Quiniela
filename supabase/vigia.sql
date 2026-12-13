-- =====================================================================
--  El Porrazo · vigilante del robot de resultados
--  Cada 5 min llama a la Edge Function "vigia" (supabase/functions/vigia),
--  que relanza el robot de GitHub si se ha caído en mitad de un partido.
--
--  Ya aplicado en los dos proyectos. La URL es la del proyecto:
--    web buena: omtridcaktskigdctbbw · pruebas: qsxxpnypqupkaacdvtsf
-- =====================================================================
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Si ya existía, cron.schedule con el mismo nombre la reemplaza.
select cron.schedule(
  'vigia-robot',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://omtridcaktskigdctbbw.supabase.co/functions/v1/vigia',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Para ver qué ha decidido el vigilante en las últimas horas:
--   select created, status_code, content from net._http_response order by created desc limit 20;
-- Para pararlo:
--   select cron.unschedule('vigia-robot');
