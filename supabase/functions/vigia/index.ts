// =====================================================================
//  El Porrazo · Vigilante del robot de resultados
//
//  Lo llama Supabase (pg_cron) cada 5 minutos. Si hay un partido de LaLiga
//  en juego (o a punto de empezar) y LaLiga lleva demasiado sin actualizarse,
//  es que el robot de GitHub se ha caído. Entonces:
//    1. Si hay una pasada del robot "colgada" (lleva >15 min y no actualiza),
//       la cancela, para que no ocupe el sitio.
//    2. Lanza una pasada nueva (como el botón "Run workflow").
//  Fuera de días de partido no hace nada (ni llama a GitHub).
//
//  Secreto necesario (Edge Functions > Secrets):
//    GH_TOKEN_VIGIA   token de GitHub (fine-grained) solo para el repo
//                     Quiniela, con permiso "Actions: Read and write".
//  Sin token no rompe nada: solo dice lo que haría.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const REPO = "Natxodel92/Quiniela";

// Cada proyecto de Supabase vigila su propio robot.
const CONFIG: Record<string, { workflow: string; umbralMin: number; simulacro: boolean }> = {
  // Web buena: el robot actualiza LaLiga cada 2 min durante los partidos.
  omtridcaktskigdctbbw: { workflow: "sync.yml", umbralMin: 10, simulacro: false },
  // Pruebas: el robot pasa una vez por hora y no vigila en directo, así que
  // aquí solo se dice lo que se haría (para no gastar llamadas a football-data).
  qsxxpnypqupkaacdvtsf: { workflow: "sync-pruebas.yml", umbralMin: 75, simulacro: true },
};

const FRECUENTES = ["PD"];                 // competiciones vigiladas en directo
const NO_PENDIENTE = "(FINISHED,AWARDED,POSTPONED,CANCELLED,SUSPENDED)";
const ATRAS_H = 4;                         // partidos empezados hace como mucho 4 h
const ANTES_MIN = 5;                       // ...o que empiezan en 5 min
const RECIEN_MIN = 15;                     // una pasada más joven que esto aún está arrancando
const ACTIVOS = new Set(["queued", "in_progress", "waiting", "pending", "requested"]);

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GH_TOKEN = (Deno.env.get("GH_TOKEN_VIGIA") ?? "").trim();
const REF = new URL(SB_URL).hostname.split(".")[0];

function respuesta(datos: Record<string, unknown>) {
  console.log(JSON.stringify(datos));
  return new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } });
}

async function github(path: string, method = "GET", body?: unknown) {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "el-porrazo-vigia",
  };
  if (GH_TOKEN) headers.Authorization = `Bearer ${GH_TOKEN}`;
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`GitHub ${method} ${path} → ${r.status}: ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}

const minutos = (desde: string | null | undefined, ahora: number) =>
  desde ? Math.round((ahora - Date.parse(desde)) / 60000) : Infinity;

Deno.serve(async () => {
  const cfg = CONFIG[REF];
  if (!cfg) return respuesta({ accion: "nada", motivo: `proyecto ${REF} sin configurar` });

  const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });
  const ahora = Date.now();

  // 1. ¿Hay partidos que el robot debería estar siguiendo ahora mismo?
  const desde = new Date(ahora - ATRAS_H * 3600_000).toISOString();
  const hasta = new Date(ahora + ANTES_MIN * 60_000).toISOString();
  const filtro = FRECUENTES.map((c) => `jornada_id.like.${c}-*`).join(",");
  const { data: partidos, error: e1 } = await sb.from("partidos")
    .select("local,visitante,inicio,estado")
    .or(filtro)
    .gte("inicio", desde).lte("inicio", hasta)
    .not("estado", "in", NO_PENDIENTE);
  if (e1) return respuesta({ accion: "error", motivo: `partidos: ${e1.message}` });
  if (!partidos?.length) return respuesta({ accion: "nada", motivo: "no hay partidos en juego" });

  // 2. ¿Se ha actualizado hace poco?
  const { data: comps, error: e2 } = await sb.from("competiciones")
    .select("codigo,sincronizado").in("codigo", FRECUENTES);
  if (e2) return respuesta({ accion: "error", motivo: `competiciones: ${e2.message}` });
  const retraso = Math.max(...FRECUENTES.map((c) =>
    minutos(comps?.find((x) => x.codigo === c)?.sincronizado, ahora)));
  const enJuego = partidos.map((p) => `${p.local}-${p.visitante}`);
  if (retraso <= cfg.umbralMin) {
    return respuesta({ accion: "nada", motivo: `robot al día (hace ${retraso} min)`, partidos: enJuego });
  }

  // 3. El robot está parado. Miramos sus pasadas en GitHub.
  const info: Record<string, unknown> = { retraso_min: retraso, partidos: enJuego, simulacro: cfg.simulacro };
  try {
    const { workflow_runs: runs = [] } = await github(`/actions/workflows/${cfg.workflow}/runs?per_page=15`);
    const activas = runs.filter((r: any) => ACTIVOS.has(r.status));
    const recientes = activas.filter((r: any) => minutos(r.created_at, ahora) < RECIEN_MIN);
    if (recientes.length) {
      return respuesta({ ...info, accion: "esperar", motivo: "ya hay una pasada recién lanzada" });
    }
    const colgadas = activas.filter((r: any) => r.status === "in_progress");
    const enCola = activas.filter((r: any) => r.status !== "in_progress");

    const puedeActuar = !cfg.simulacro && GH_TOKEN;
    for (const r of colgadas) {
      if (puedeActuar) await github(`/actions/runs/${r.id}/force-cancel`, "POST");
    }
    // Si al quitar la colgada ya hay otra esperando en cola, esa tomará el relevo.
    const lanzar = enCola.length === 0;
    if (puedeActuar && lanzar) {
      await github(`/actions/workflows/${cfg.workflow}/dispatches`, "POST", { ref: "main" });
    }
    return respuesta({
      ...info,
      accion: puedeActuar ? "relanzado" : "haría: relanzar",
      canceladas: colgadas.map((r: any) => r.id),
      nueva_pasada: lanzar,
      motivo: !GH_TOKEN ? "falta el secreto GH_TOKEN_VIGIA" : cfg.simulacro ? "modo simulacro (pruebas)" : "robot parado",
    });
  } catch (e) {
    return respuesta({ ...info, accion: "error", motivo: String(e) });
  }
});
