-- =====================================================================
--  El Porrazo · migración 004: avisos al móvil 2 h antes de cada jornada
--  Se puede repetir sin romper nada. No toca los datos que ya hay.
-- =====================================================================

-- ---------- Móviles apuntados a los avisos ----------
-- Cada móvil/navegador que activa los avisos deja aquí su "dirección" de
-- notificaciones (la da el propio navegador). Un jugador puede tener varios.
create table if not exists public.suscripciones_push (
  endpoint  text primary key,
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh    text not null,
  auth      text not null,
  creado    timestamptz not null default now()
);
create index if not exists suscripciones_push_user_idx on public.suscripciones_push (user_id);

alter table public.suscripciones_push enable row level security;
drop policy if exists "ver mis avisos"     on public.suscripciones_push;
drop policy if exists "activar avisos"     on public.suscripciones_push;
drop policy if exists "cambiar mis avisos" on public.suscripciones_push;
drop policy if exists "quitar mis avisos"  on public.suscripciones_push;
create policy "ver mis avisos" on public.suscripciones_push for select to authenticated
  using (user_id = auth.uid());
create policy "activar avisos" on public.suscripciones_push for insert to authenticated
  with check (user_id = auth.uid());
create policy "cambiar mis avisos" on public.suscripciones_push for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "quitar mis avisos" on public.suscripciones_push for delete to authenticated
  using (user_id = auth.uid());

-- Si un móvil cambia de jugador (sales y entras con otro), se queda con el último
create or replace function public.activar_avisos(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Necesitas iniciar sesión'; end if;
  insert into suscripciones_push (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, creado = now();
end $$;
revoke execute on function public.activar_avisos(text, text, text) from anon;
grant  execute on function public.activar_avisos(text, text, text) to authenticated;

-- ---------- Avisos ya mandados ----------
-- Una fila por jornada y hora de inicio: si cambia el horario del primer
-- partido, se vuelve a avisar con la hora nueva. Solo la usa el robot.
create table if not exists public.avisos_enviados (
  jornada_id  text not null references public.jornadas on update cascade on delete cascade,
  cierre      timestamptz not null,
  enviado     timestamptz not null default now(),
  moviles     int not null default 0,
  primary key (jornada_id, cierre)
);
alter table public.avisos_enviados enable row level security;   -- sin políticas: nadie desde la web

-- ---------- Ajustes secretos del robot ----------
-- Aquí va la clave privada de los avisos (VAPID). Sin políticas: desde la web
-- no se puede leer; solo el robot, que entra con la clave service_role.
create table if not exists public.ajustes_privados (
  clave  text primary key,
  valor  text not null
);
alter table public.ajustes_privados enable row level security;
revoke all on public.ajustes_privados from anon, authenticated;
revoke all on public.avisos_enviados  from anon, authenticated;
