// =====================================================================
//  El Porrazo · Copia de seguridad diaria
//
//  Lo llama Supabase (pg_cron) cada madrugada; ver supabase/copias.sql.
//  Saca una foto de jugadores, ligas, partidos y pronósticos, la comprime y
//  la guarda en el almacén de ARCHIVOS (Storage > copias), que es privado y
//  no ocupa sitio en la base de datos. Después la vuelve a leer para
//  comprobar que está entera.
//  Se guardan las de los últimos 14 días y, más atrás, la de cada lunes
//  durante un año.
//
//  Solo responde a quien trae la clave (cabecera x-clave). En el cuerpo:
//    {}                      hace una copia ahora
//    {"lista": true}         dice qué copias hay
//    {"cargar": "<nombre>"}  deja una copia en la tabla copias_cargadas, para
//                            recuperar datos con supabase/restaurar.sql.
//                            Cargarla no cambia nada de la quiniela.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const CAJA = "copias";
const DIAS_TODAS = 14, DIAS_LUNES = 365, MINIMO = 5;

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } });

function respuesta(datos: Record<string, unknown>, status = 200) {
  console.log(JSON.stringify(datos));
  return new Response(JSON.stringify(datos), { status, headers: { "Content-Type": "application/json" } });
}
const pasar = async (b: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t)).arrayBuffer());

type Copia = { tablas: Record<string, unknown[]> };
const contar = (c: Copia) => Object.fromEntries(Object.entries(c.tablas).map(([k, v]) => [k, v.length]));

async function leer(nombre: string): Promise<Copia> {
  const { data, error } = await sb.storage.from(CAJA).download(nombre);
  if (error) throw new Error(`leer ${nombre}: ${error.message}`);
  const b = await pasar(new Uint8Array(await data.arrayBuffer()), new DecompressionStream("gzip"));
  return JSON.parse(new TextDecoder().decode(b));
}
async function lista() {
  const { data, error } = await sb.storage.from(CAJA).list("", { limit: 1000, sortBy: { column: "name", order: "desc" } });
  if (error) throw new Error(`lista: ${error.message}`);
  return data.filter((f) => f.name.endsWith(".json.gz"))
    .map((f) => ({ nombre: f.name, kb: Math.round((f.metadata?.size ?? 0) / 102.4) / 10 }));
}
/* Las que sobran: más de 14 días, salvo las de los lunes del último año */
function sobran(nombres: string[], ahora: number) {
  const viejas = nombres.filter((n) => {
    const dia = new Date(n.slice(0, 10) + "T00:00:00Z"), dias = (ahora - dia.getTime()) / 864e5;
    return !(dias <= DIAS_TODAS || (dia.getUTCDay() === 1 && dias <= DIAS_LUNES));
  });
  return nombres.length - viejas.length >= MINIMO ? viejas : [];
}

Deno.serve(async (req) => {
  try {
    const { data: aj, error } = await sb.from("ajustes_privados").select("valor").eq("clave", "clave_copias").maybeSingle();
    if (error) throw new Error(error.message);
    if (!aj?.valor || req.headers.get("x-clave") !== aj.valor) return new Response("No autorizado", { status: 401 });
    const pide = await req.json().catch(() => ({}));

    if (pide.lista) return respuesta({ accion: "lista", copias: await lista() });

    if (pide.cargar) {
      const copia = await leer(String(pide.cargar));
      const { error: e } = await sb.from("copias_cargadas").upsert({ nombre: pide.cargar, datos: copia });
      if (e) throw new Error(e.message);
      return respuesta({ accion: "cargada", nombre: pide.cargar, filas: contar(copia) });
    }

    // 1. Foto de los datos, toda del mismo instante
    const { data: copia, error: e1 } = await sb.rpc("copia_seguridad");
    if (e1) throw new Error(`foto: ${e1.message}`);
    if (!copia?.tablas?.perfiles?.length) throw new Error("la foto ha salido vacía; no la guardo");

    // 2. Guardarla. Cada copia lleva su hora: nunca pisa a otra
    const { data: cajas } = await sb.storage.listBuckets();
    if (!cajas?.some((c) => c.id === CAJA)) {
      const { error: e } = await sb.storage.createBucket(CAJA, { public: false });
      if (e) throw new Error(`crear almacén: ${e.message}`);
    }
    const gz = await pasar(new TextEncoder().encode(JSON.stringify(copia)), new CompressionStream("gzip"));
    const nombre = new Date().toISOString().slice(0, 19).replaceAll(":", "") + ".json.gz";
    const { error: e2 } = await sb.storage.from(CAJA).upload(nombre, gz, { contentType: "application/gzip" });
    if (e2) throw new Error(`guardar: ${e2.message}`);

    // 3. Volver a leerla: una copia que no se puede abrir no sirve
    const filas = contar(copia), leidas = contar(await leer(nombre));
    if (JSON.stringify(filas) !== JSON.stringify(leidas)) throw new Error(`la copia ${nombre} no coincide al releerla`);

    // 4. Solo si la nueva está bien, quitar las que sobran
    const todas = await lista();
    const fuera = sobran(todas.map((c) => c.nombre), Date.now());
    if (fuera.length) await sb.storage.from(CAJA).remove(fuera);
    return respuesta({ accion: "copia", nombre, kb: Math.round(gz.length / 102.4) / 10, filas,
      guardadas: todas.length - fuera.length, borradas: fuera.length });
  } catch (e) {
    return respuesta({ accion: "error", motivo: String(e) }, 500);
  }
});
