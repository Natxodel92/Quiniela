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

## Avisos al móvil (2 h antes de cada jornada)

- Cada jugador los activa en **Ligas → Avisos al móvil**. Se activan por móvil.
- El robot `.github/workflows/avisos-pruebas.yml` pasa cada 15 min, busca las
  jornadas que empiezan en menos de 2 h y avisa a quien juegue esa competición
  en alguna de sus ligas, diciéndole si ya ha entregado o cuántos partidos le faltan.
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
