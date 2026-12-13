-- =====================================================================
--  El Porrazo · migración 005: vigilante del robot de resultados
--  Cada 5 min llama a la Edge Function "vigia" (supabase/functions/vigia),
--  que relanza el robot de GitHub si se ha caído en mitad de un partido.
--
--  Para la web buena, la misma migración cambiando la URL por la del
--  proyecto bueno (omtridcaktskigdctbbw).
-- =====================================================================
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Si ya existía, cron.schedule con el mismo nombre la reemplaza.
select cron.schedule(
  'vigia-robot',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://qsxxpnypqupkaacdvtsf.supabase.co/functions/v1/vigia',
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
