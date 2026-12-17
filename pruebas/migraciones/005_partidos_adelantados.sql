-- =====================================================================
--  El Porrazo · migración 005: partidos adelantados
--  Un partido adelantado (se juega días antes que el grueso de su jornada)
--  se cierra a SU hora y no arrastra a los demás. El robot pone en
--  jornadas.cierre la hora del grueso; aquí cada partido se cierra en lo
--  que llegue antes: su propio inicio o el cierre de la jornada.
--  En una jornada normal no cambia nada: todo se cierra con el primer partido.
--  Las jornadas ya cerradas siguen cerradas. No toca ningún dato.
-- =====================================================================
create or replace function public.jornada_cerrada(p_partido bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select now() >= case
      -- aplazado: su fecha ya no vale, manda la jornada
      when pa.estado in ('POSTPONED', 'CANCELLED', 'SUSPENDED') then j.cierre
      else least(j.cierre, pa.inicio)
    end
    from partidos pa join jornadas j on j.id = pa.jornada_id
    where pa.id = p_partido
  ), true)
$$;
