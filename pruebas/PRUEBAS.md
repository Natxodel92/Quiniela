# El Porrazo · entorno de pruebas

Copia de El Porrazo, en la carpeta `pruebas/`, para probar cambios sin tocar
la web de verdad (los archivos de la raíz del repo). Tiene su propia base de datos en Supabase,
su propia web en GitHub Pages y su propio robot de resultados.

## En qué se diferencia de la web buena

- Banda negra arriba: "ENTORNO DE PRUEBAS", para no confundirse.
- `config.js` apunta al proyecto de Supabase **de pruebas**.
- Lo que guarda en el navegador lleva el prefijo `pruebas:` y usa su propia
  caché, así no pisa la sesión ni la liga elegida de la web buena
  (las dos viven en `natxodel92.github.io`).
- El robot pasa una vez por hora y **no se queda vigilando** los partidos
  en directo (`VIGILAR: "no"` en `.github/workflows/sync-pruebas.yml`). Así no gasta
  las llamadas a football-data.org que necesita el robot de la web buena,
  que comparte el mismo token.
- Los iconos están en la carpeta `icons/`, que es donde los busca la web.

## Dónde está cada cosa

- **Web**: `https://natxodel92.github.io/Quiniela/pruebas/`
- **Base de datos**: proyecto `porrazo-pruebas` en Supabase
  (`https://qsxxpnypqupkaacdvtsf.supabase.co`), ya con `schema.sql` aplicado.
- **Robot**: `.github/workflows/sync-pruebas.yml` (en la raíz del repo, porque
  GitHub solo mira ahí), que ejecuta `pruebas/scripts/sync_laliga.py`.

## Lo que hay que hacer a mano una vez

1. Supabase → `porrazo-pruebas` → Authentication → Sign In / Providers → Email:
   desactivar **"Confirm email"**.
2. GitHub → repo Quiniela → Settings → Secrets and variables → Actions →
   New repository secret: `SUPABASE_SERVICE_KEY_PRUEBAS` con la secret key
   (service_role) del proyecto **de pruebas**. El token de football-data es el
   mismo secreto `FOOTBALL_DATA_TOKEN` de siempre.
3. Actions → Sincronizar LaLiga (PRUEBAS) → Run workflow.

## Cambios de base de datos

- `schema.sql`: la base de partida (igual que la web buena hoy).
- `migraciones/001_competiciones.sql`: varias competiciones (LaLiga, Premier,
  Bundesliga, Serie A, Champions). **Aplicada en pruebas** el 19/11/2026.
  Pendiente de aplicar en la buena junto con el código nuevo.
- `migraciones/002_mas_competiciones.sql`: Ligue 1, Liga Portugal, Eredivisie y
  Championship. **Aplicada en pruebas** el 19/11/2026.
- `migraciones/003_ultima_actualizacion.sql`: hora de la última actualización de
  cada competición (LaLiga siempre, el resto cada 2 h). **Aplicada en pruebas** el 19/11/2026.
- `migraciones/004_avisos.sql`: avisos al móvil (tablas `suscripciones_push`,
  `avisos_enviados` y `ajustes_privados`). **Aplicada en pruebas y en la buena** el 11/12/2026
  (la buena tiene su propio par de claves; su robot es `.github/workflows/avisos.yml`
  con `SOLO_LALIGA` hasta que reciba las migraciones 001-003).

- `migraciones/005_partidos_adelantados.sql`: los partidos adelantados se cierran a su
  hora. **Aplicada en pruebas** el 17/12/2026. Pendiente en la buena (ver abajo).

## En prueba desde el 17/12/2026 (aún no está en la web buena)

- **Partidos adelantados.** Si un partido se juega más de 4 días antes que el grueso de
  su jornada, se cierra a su hora y el resto de la jornada sigue abierta. Suma puntos en
  cuanto se juega y tiene su propio aviso. Las jornadas ya cerradas (como la 23 de
  LaLiga) siguen cerradas. Caso real para verlo: Liga Portugal, jornada 17.
- **Quien entra tarde en una liga empieza de cero.** Solo le cuentan los partidos que se
  cierran después de unirse. Si alguien sale de una liga y vuelve a entrar, también
  empieza de cero.
- **Borrador y botón fijo.** Lo que escribes se guarda solo en el móvil hasta que pulsas
  Guardar, y el botón queda siempre a la vista. Avisa si tienes cambios sin guardar.
- **El Lens** ya no sale como «Racing Santander» en la Champions, y en Ligas ya no
  aparece la palabra «null».
- **Al pasarlo a la buena**: primero la migración 005 en Supabase y después, a la vez,
  `app.js`, los estilos de `index.html`, `scripts/sync_laliga.py` y `scripts/avisos.py`.

## Avisos al móvil (2 h antes de cada jornada)

- Cada jugador los activa en **Ligas → Avisos al móvil**. Se activan por móvil.
- Los manda **Supabase** desde el 17/12/2026, en pruebas y en la buena: una tarea (`supabase/avisos.sql`) llama cada
  5 min a la función `avisos` (`supabase/functions/avisos/index.ts`). Busca los cierres de
  las próximas 2 h, adelantados incluidos, y avisa a quien juegue esa competición en
  alguna de sus ligas, diciéndole si ya ha entregado o cuántos partidos le faltan.
- Antes lo hacía GitHub Actions, que se saltaba casi todas las pasadas. Su tarea
  (`avisos-pruebas.yml`) queda de repuesto, solo para lanzarla a mano.
- Si un aviso no le llega a nadie, se reintenta a los 5 min. Nunca se manda dos veces.
- Ver qué se ha mandado: `select * from avisos_enviados order by enviado desc;`
- **Probar que llegan**: Actions → *Avisos al móvil (PRUEBAS)* → Run workflow
  (con "Mandar un aviso de prueba" marcado).
- La clave pública está en `config.js`; la privada, en la tabla `ajustes_privados`
  de Supabase (no en el repo). Cada entorno tiene su propio par.
- Android sin servicios de Google (p. ej. móviles de versión china): Chrome no
  puede recibir avisos y la web lo dice al intentar activarlos.
- iPhone: solo funciona con la web instalada en la pantalla de inicio (iOS 16.4+).

## Pasar un cambio a la web buena

Nunca se vuelve a ejecutar `schema.sql` entero en el proyecto bueno: se prepara
un script de cambios, se prueba aquí primero y luego se aplica allí.
