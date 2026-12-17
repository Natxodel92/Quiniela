// =====================================================================
//  El Porrazo · Avisos al móvil, 2 h antes de cada cierre
//
//  Lo llama Supabase (pg_cron) cada 5 minutos; ver supabase/avisos.sql.
//  Antes lo hacía GitHub Actions, que se saltaba casi todas las pasadas.
//  En cada pasada busca los cierres de las próximas 2 h (jornadas y partidos
//  adelantados) de los que aún no se ha avisado, y avisa a quien tenga los
//  avisos activados y juegue esa competición en alguna de sus ligas.
//  No hace falta poner ningún secreto a mano: las claves están en la tabla
//  ajustes_privados, que desde la web no se puede leer.
//
//  Solo responde a quien trae la clave (cabecera x-clave). En el cuerpo:
//    {}                     pasada normal
//    {"simular": "<hora>"}  dice qué mandaría a esa hora; ni manda ni apunta
//    {"prueba": true}       manda un aviso de prueba a todos los móviles
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const WEBS: Record<string, string> = {
  omtridcaktskigdctbbw: "https://natxodel92.github.io/Quiniela/",
  qsxxpnypqupkaacdvtsf: "https://natxodel92.github.io/Quiniela/pruebas/",
};
const ANTES_MS = 2 * 3600_000;
const SIN_JUGAR = new Set(["POSTPONED", "CANCELLED", "SUSPENDED"]);

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const WEB = WEBS[new URL(SB_URL).hostname.split(".")[0]];
const sb = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

type Cierre = { id: string; competicion: string; num: number; nombre: string | null; cierre: string; adelantado?: boolean };
type Partido = { id: number; jornada_id: string; inicio: string; estado: string };
type Movil = { endpoint: string; user_id: string; p256dh: string; auth: string };

const ms = (t: string) => Date.parse(t);
const clave = (j: { id: string; cierre: string }) => `${j.id}|${ms(j.cierre)}`;
const hora = (t: string) =>
  new Date(t).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });

function respuesta(datos: Record<string, unknown>, status = 200) {
  console.log(JSON.stringify(datos));
  return new Response(JSON.stringify(datos), { status, headers: { "Content-Type": "application/json" } });
}
/* Supabase da como mucho 1000 filas por consulta: las pide por tandas */
async function todo<T>(pedir: () => any): Promise<T[]> {
  const filas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await pedir().range(de, de + 999);
    if (error) throw new Error(error.message);
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

/* Cierres que llegan en las próximas 2 h: jornadas y partidos adelantados */
async function proximos(ahora: number): Promise<Cierre[]> {
  const de = new Date(ahora).toISOString(), a = new Date(ahora + ANTES_MS).toISOString();
  const campos = "id,competicion,num,nombre,cierre";
  const js = await todo<Cierre>(() => sb.from("jornadas").select(campos).gt("cierre", de).lte("cierre", a).order("id"));
  const ps = (await todo<Partido>(() => sb.from("partidos").select("id,jornada_id,inicio,estado")
    .gt("inicio", de).lte("inicio", a).order("id"))).filter((p) => !SIN_JUGAR.has(p.estado));
  const salida = new Map(js.map((j) => [clave(j), j]));
  if (ps.length) {
    const suyas = await todo<Cierre>(() => sb.from("jornadas").select(campos)
      .in("id", [...new Set(ps.map((p) => p.jornada_id))]).order("id"));
    for (const p of ps) {
      const j = suyas.find((x) => x.id === p.jornada_id);
      if (!j || ms(p.inicio) >= ms(j.cierre)) continue;
      const c = { ...j, cierre: p.inicio, adelantado: true };
      salida.set(clave(c), c);
    }
  }
  return [...salida.values()].sort((x, y) => ms(x.cierre) - ms(y.cierre));
}

/* Un aviso por jugador, con todo lo que le toca */
async function mensajes(cierres: Cierre[], moviles: Movil[]) {
  const uids = [...new Set(moviles.map((m) => m.user_id))];
  if (!uids.length || !cierres.length) return [];
  const ids = [...new Set(cierres.map((c) => c.id))];
  const [comps, partidos, ligas, miembros] = await Promise.all([
    todo<{ codigo: string; corto: string }>(() => sb.from("competiciones").select("codigo,corto").order("codigo")),
    todo<Partido>(() => sb.from("partidos").select("id,jornada_id,inicio,estado").in("jornada_id", ids).order("id")),
    todo<{ id: string; competiciones: string[] }>(() => sb.from("ligas").select("id,competiciones").order("id")),
    todo<{ liga_id: string; user_id: string }>(() => sb.from("miembros").select("liga_id,user_id")
      .order("liga_id").order("user_id")),
  ]);
  const picks = new Set((await todo<{ user_id: string; partido_id: number }>(() => sb.from("pronosticos")
    .select("user_id,partido_id").in("partido_id", partidos.map((p) => p.id)).order("user_id").order("partido_id")))
    .map((f) => `${f.user_id}|${f.partido_id}`));

  const corto = (c: Cierre) =>
    `${comps.find((x) => x.codigo === c.competicion)?.corto ?? c.competicion} · ${c.nombre ?? "Jornada " + c.num}`;
  const cuenta = (uid: string, c: Cierre) => {
    const ps = partidos.filter((p) => p.jornada_id === c.id && !SIN_JUGAR.has(p.estado) &&
      // el adelantado, solo; en la jornada ya no cuentan los que se cerraron antes
      (c.adelantado ? ms(p.inicio) === ms(c.cierre) : ms(p.inicio) >= ms(c.cierre)));
    return { total: ps.length, hechos: ps.filter((p) => picks.has(`${uid}|${p.id}`)).length };
  };

  const salida = [];
  for (const uid of uids) {
    const juega = new Set(miembros.filter((m) => m.user_id === uid)
      .flatMap((m) => ligas.find((l) => l.id === m.liga_id)?.competiciones ?? []));
    const suyos = cierres.filter((c) => juega.has(c.competicion));
    if (!suyos.length) continue;
    let title: string, body: string;
    if (suyos.length === 1) {
      const c = suyos[0], { total, hechos } = cuenta(uid, c);
      title = `⏰ ${c.adelantado ? "Adelantado de " : ""}${corto(c)} empieza a las ${hora(c.cierre)}`;
      body = total && hechos >= total ? "Ya tienes tu quiniela entregada ✅ Puedes cambiarla hasta el pitido."
        : hechos ? `Te faltan ${total - hechos} de ${total} partidos. ¡Rellénala antes del pitido!`
        : c.adelantado ? "Aún no lo has pronosticado. ¡Que no se te pase!"
        : "Aún no has rellenado tu quiniela. ¡Que no se te pase!";
    } else {
      title = `⏰ ${suyos.length} ${suyos.some((c) => c.adelantado) ? "cierres" : "jornadas"} en menos de 2 h`;
      body = suyos.map((c) => {
        const { total, hechos } = cuenta(uid, c);
        return `${c.adelantado ? "Adelantado " : ""}${corto(c)} · ${hora(c.cierre)} · ${
          total && hechos >= total ? "✅" : `te faltan ${total - hechos}`}`;
      }).join("\n");
    }
    salida.push({ uid, suyos, aviso: { title, body, tag: suyos.map(clave).join(","), url: WEB } });
  }
  return salida;
}

/* "ok" | "caducado" (el móvil ya no existe) | "fallo" (se puede reintentar) */
async function enviar(m: Movil, aviso: unknown, vapid: { publicKey: string; privateKey: string }, ttl: number) {
  try {
    const d = webpush.generateRequestDetails(
      { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } }, JSON.stringify(aviso),
      { vapidDetails: { subject: "https://natxodel92.github.io", ...vapid }, TTL: ttl, urgency: "high" });
    const headers = { ...d.headers } as Record<string, string>;
    delete headers["Content-Length"];
    const r = await fetch(d.endpoint, { method: "POST", headers, body: d.body, signal: AbortSignal.timeout(15000) });
    if (r.ok) return "ok";
    if (r.status === 404 || r.status === 410) {
      await sb.from("suscripciones_push").delete().eq("endpoint", m.endpoint);
      return "caducado";
    }
    console.error(`aviso rechazado: ${r.status} ${(await r.text()).slice(0, 200)}`);
  } catch (e) { console.error(`aviso fallido: ${e}`); }
  return "fallo";
}

Deno.serve(async (req) => {
  try {
    const { data: aj, error } = await sb.from("ajustes_privados").select("clave,valor");
    if (error) throw new Error(error.message);
    const ajuste = (k: string) => aj.find((a) => a.clave === k)?.valor ?? "";
    if (!ajuste("clave_avisos") || req.headers.get("x-clave") !== ajuste("clave_avisos")) {
      return new Response("No autorizado", { status: 401 });
    }
    const vapid = { publicKey: ajuste("vapid_publica"), privateKey: ajuste("vapid_privada") };
    const pide = await req.json().catch(() => ({}));
    const moviles = await todo<Movil>(() => sb.from("suscripciones_push")
      .select("endpoint,user_id,p256dh,auth").order("endpoint"));

    if (pide.prueba === true) {
      const aviso = { title: "🔔 Prueba de El Porrazo", tag: "prueba", url: WEB,
        body: "Si ves esto, los avisos ya salen desde Supabase y llegan a este móvil." };
      const r = await Promise.all(moviles.map((m) => enviar(m, aviso, vapid, 3600)));
      return respuesta({ accion: "prueba", moviles: r.length, resultado: r });
    }

    const ahora = pide.simular ? ms(pide.simular) : Date.now();
    const cierres = await proximos(ahora);
    if (pide.simular) {
      const ms_ = await mensajes(cierres, moviles);
      return respuesta({ accion: "simulacro", cierres: cierres.map((c) => `${c.id}${c.adelantado ? " (adelantado)" : ""}`),
        avisos: ms_.map((x) => x.aviso) });
    }
    if (!cierres.length) return respuesta({ accion: "nada", motivo: "ningún cierre en las próximas 2 h" });

    // Se apunta ANTES de enviar: si coinciden dos pasadas, solo una consigue la fila y nadie recibe el aviso dos veces
    const { data: mias, error: e2 } = await sb.from("avisos_enviados")
      .upsert(cierres.map((c) => ({ jornada_id: c.id, cierre: c.cierre, moviles: 0 })),
        { onConflict: "jornada_id,cierre", ignoreDuplicates: true }).select("jornada_id,cierre");
    if (e2) throw new Error(e2.message);
    const nuevas = new Set(mias.map((x) => clave({ id: x.jornada_id, cierre: x.cierre })));
    const toca = cierres.filter((c) => nuevas.has(clave(c)));
    if (!toca.length) return respuesta({ accion: "nada", motivo: "ya se había avisado" });

    const borrar = (c: Cierre) => sb.from("avisos_enviados").delete().eq("jornada_id", c.id).eq("cierre", c.cierre);
    const ok: Record<string, number> = {}, mal: Record<string, number> = {};
    try {
      for (const { uid, suyos, aviso } of await mensajes(toca, moviles)) {
        // si el móvil está apagado, que no llegue con la jornada ya empezada
        const ttl = Math.max(60, Math.round((ms(suyos[0].cierre) - Date.now()) / 1000));
        const r = await Promise.all(moviles.filter((m) => m.user_id === uid).map((m) => enviar(m, aviso, vapid, ttl)));
        for (const c of suyos) {
          ok[clave(c)] = (ok[clave(c)] ?? 0) + r.filter((x) => x === "ok").length;
          mal[clave(c)] = (mal[clave(c)] ?? 0) + r.filter((x) => x === "fallo").length;
        }
      }
    } catch (e) {
      // no se ha podido ni preparar: se borra lo apuntado y sin enviar, para reintentar en 5 min
      for (const c of toca) if (!ok[clave(c)]) await borrar(c);
      throw e;
    }
    for (const c of toca) {
      if (!ok[clave(c)] && mal[clave(c)]) await borrar(c);       // no le ha llegado a nadie: se reintenta en 5 min
      else await sb.from("avisos_enviados").update({ moviles: ok[clave(c)] ?? 0 })
        .eq("jornada_id", c.id).eq("cierre", c.cierre);
    }
    return respuesta({ accion: "avisado", cierres: toca.map((c) => ({ id: c.id, adelantado: !!c.adelantado,
      moviles: ok[clave(c)] ?? 0, fallos: mal[clave(c)] ?? 0 })) });
  } catch (e) {
    return respuesta({ accion: "error", motivo: String(e) }, 500);
  }
});
