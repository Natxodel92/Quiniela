"use strict";
/* El Porrazo · app web (Supabase + GitHub Pages) · varias competiciones */

const CFG = window.QUINIELA_CONFIG || {};
const app = document.getElementById("app");
const configurada = !!(CFG.supabaseUrl && !CFG.supabaseUrl.includes("XXXX") &&
  CFG.supabaseAnonKey && !CFG.supabaseAnonKey.startsWith("PEGA"));
const sb = configurada && window.supabase
  ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
    })
  : null;

const store = {
  // [PRUEBAS] prefijo para no pisar lo que guarda la web buena (mismo dominio)
  get(k){ try { return localStorage.getItem("pruebas:" + k); } catch(e){ return null; } },
  set(k, v){ try { v == null ? localStorage.removeItem("pruebas:" + k) : localStorage.setItem("pruebas:" + k, v); } catch(e){} }
};

const S = {
  loading: true, error: null, sinConexion: !(window.QUINIELA_CONFIG && window.supabase), user: null, perfil: null,
  competiciones: [], jornadas: [], partidos: [], porJornada: {}, mios: {}, ajenos: {},
  ligas: [], miembros: [], perfiles: {}, entregados: {},
  liga: store.get("liga"), comp: store.get("comp"), tab: "jornada", selPor: {}, selFijada: {},
  draft: {}, msg: {}, login: { modo: "nuevo" }, pending: false
};

/* ---------- utilidades ---------- */
function h(tag, props, ...kids){
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})){
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "value") el.value = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()){
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
const ahora = () => Date.now();
const sign = (a, b) => a > b ? "1" : a === b ? "X" : "2";
const toInt = v => { if (v === "" || v == null) return null; const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 30 ? n : null; };
const cerrada = j => ahora() >= new Date(j.cierre).getTime();
const EN_JUEGO = new Set(["IN_PLAY", "PAUSED", "EXTRA_TIME", "PENALTY_SHOOTOUT"]);
const ACABADO = new Set(["FINISHED", "AWARDED"]);
const APLAZADO = new Set(["POSTPONED", "CANCELLED", "SUSPENDED"]);
/* Cada partido se cierra con su jornada, salvo los adelantados: esos, a su
   hora (igual que jornada_cerrada() en la base de datos, migración 005). */
const cierreDe = (p, j) => {
  const c = new Date(j.cierre).getTime();
  return APLAZADO.has(p.estado) ? c : Math.min(c, new Date(p.inicio).getTime());
};
const cerradoP = (p, j) => ahora() >= cierreDe(p, j);
const adelantado = (p, j) => cierreDe(p, j) < new Date(j.cierre).getTime();

function fmtFecha(iso){ return new Date(iso).toLocaleString("es-ES", { weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" }); }
function fmtDia(iso){ return new Date(iso).toLocaleDateString("es-ES", { weekday:"long", day:"numeric", month:"short" }); }
function fmtHora(iso){ return new Date(iso).toLocaleTimeString("es-ES", { hour:"2-digit", minute:"2-digit" }); }
function falta(iso){
  let ms = new Date(iso).getTime() - ahora();
  if (ms <= 0) return "";
  const d = Math.floor(ms / 864e5); ms -= d * 864e5;
  const hh = Math.floor(ms / 36e5); ms -= hh * 36e5;
  const m = Math.floor(ms / 6e4);
  if (d > 0) return `faltan ${d} d ${hh} h`;
  if (hh > 0) return `faltan ${hh} h ${m} min`;
  return `faltan ${m} min`;
}

function resultado(p){
  if (p.goles_l == null || p.goles_v == null) return null;
  if (!(ACABADO.has(p.estado) || EN_JUEGO.has(p.estado))) return null;
  return [p.goles_l, p.goles_v];
}
function pts(pick, res){
  if (!pick || !res) return null;
  if (pick[0] === res[0] && pick[1] === res[1]) return 5;
  let s = 0;
  if (sign(pick[0], pick[1]) === sign(res[0], res[1])) s++;
  if (pick[0] === res[0]) s++;
  if (pick[1] === res[1]) s++;
  return s;
}
const ptsClass = s => s === 5 ? "p5" : s === 2 ? "p2" : s === 1 ? "p1" : "";

const nombre = uid => (S.perfiles[uid] && S.perfiles[uid].alias) || "Jugador";
const partidosDe = j => S.porJornada[j.id] || [];
const ligaActual = () => S.ligas.find(l => l.id === S.liga) || S.ligas[0] || null;
const miembrosDe = liga => liga ? S.miembros.filter(m => m.liga_id === liga.id).map(m => m.user_id) : [];
/* ----- competiciones ----- */
const COMP = c => S.competiciones.find(x => x.codigo === c) || { codigo: c, nombre: c, corto: c, orden: 99 };
/* Bandera de cada competición, dibujada aquí mismo (sin logos oficiales).
   Champions: bandera de la Unión Europea. */
const BANDERAS = {
  PD: '<rect width="30" height="20" fill="#AA151B"/><rect y="5" width="30" height="10" fill="#F1BF00"/>',
  PL: '<rect width="30" height="20" fill="#FFFFFF"/><rect x="13" width="4" height="20" fill="#CE1124"/><rect y="8" width="30" height="4" fill="#CE1124"/>',
  BL1: '<rect width="30" height="20" fill="#000000"/><rect y="6.67" width="30" height="6.67" fill="#DD0000"/><rect y="13.33" width="30" height="6.67" fill="#FFCE00"/>',
  SA: '<rect width="30" height="20" fill="#FFFFFF"/><rect width="10" height="20" fill="#009246"/><rect x="20" width="10" height="20" fill="#CE2B37"/>',
  FL1: '<rect width="30" height="20" fill="#FFFFFF"/><rect width="10" height="20" fill="#002654"/><rect x="20" width="10" height="20" fill="#CE1126"/>',
  DED: '<rect width="30" height="20" fill="#AE1C28"/><rect y="6.67" width="30" height="6.67" fill="#FFFFFF"/><rect y="13.33" width="30" height="6.67" fill="#21468B"/>',
  PPL: '<rect width="30" height="20" fill="#DA291C"/><rect width="12" height="20" fill="#046A38"/><circle cx="12" cy="10" r="4" fill="#FFE900"/><circle cx="12" cy="10" r="2.6" fill="#DA291C"/>',
  ELC: '<rect width="30" height="20" fill="#FFFFFF"/><rect x="13" width="4" height="20" fill="#CE1124"/><rect y="8" width="30" height="4" fill="#CE1124"/><circle cx="15" cy="10" r="6.2" fill="#FFFFFF" stroke="#CE1124" stroke-width="1.2"/><text x="15" y="14.2" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="11.5" fill="#CE1124">2</text>',
  CL: '<rect width="30" height="20" fill="#003399"/><polygon points="21.67,8.90 21.92,9.66 22.72,9.66 22.07,10.13 22.32,10.89 21.67,10.42 21.02,10.89 21.27,10.13 20.62,9.66 21.42,9.66" fill="#FFCC00"/><polygon points="20.78,12.23 21.02,13.00 21.82,13.00 21.18,13.46 21.42,14.22 20.78,13.76 20.13,14.22 20.38,13.46 19.73,13.00 20.53,13.00" fill="#FFCC00"/><polygon points="18.34,14.68 18.58,15.44 19.38,15.44 18.73,15.91 18.98,16.67 18.34,16.20 17.69,16.67 17.94,15.91 17.29,15.44 18.09,15.44" fill="#FFCC00"/><polygon points="15.00,15.57 15.25,16.33 16.05,16.33 15.40,16.80 15.65,17.56 15.00,17.09 14.35,17.56 14.60,16.80 13.95,16.33 14.75,16.33" fill="#FFCC00"/><polygon points="11.67,14.68 11.91,15.44 12.71,15.44 12.06,15.91 12.31,16.67 11.67,16.20 11.02,16.67 11.27,15.91 10.62,15.44 11.42,15.44" fill="#FFCC00"/><polygon points="9.22,12.23 9.47,13.00 10.27,13.00 9.62,13.46 9.87,14.22 9.22,13.76 8.58,14.22 8.82,13.46 8.18,13.00 8.98,13.00" fill="#FFCC00"/><polygon points="8.33,8.90 8.58,9.66 9.38,9.66 8.73,10.13 8.98,10.89 8.33,10.42 7.68,10.89 7.93,10.13 7.28,9.66 8.08,9.66" fill="#FFCC00"/><polygon points="9.22,5.57 9.47,6.33 10.27,6.33 9.62,6.79 9.87,7.55 9.22,7.09 8.58,7.55 8.82,6.79 8.18,6.33 8.98,6.33" fill="#FFCC00"/><polygon points="11.66,3.12 11.91,3.88 12.71,3.88 12.06,4.35 12.31,5.11 11.66,4.64 11.02,5.11 11.27,4.35 10.62,3.88 11.42,3.88" fill="#FFCC00"/><polygon points="15.00,2.23 15.25,2.99 16.05,2.99 15.40,3.46 15.65,4.22 15.00,3.75 14.35,4.22 14.60,3.46 13.95,2.99 14.75,2.99" fill="#FFCC00"/><polygon points="18.34,3.12 18.58,3.88 19.38,3.88 18.73,4.35 18.98,5.11 18.34,4.64 17.69,5.11 17.94,4.35 17.29,3.88 18.09,3.88" fill="#FFCC00"/><polygon points="20.78,5.56 21.02,6.33 21.82,6.33 21.18,6.79 21.42,7.55 20.78,7.09 20.13,7.55 20.38,6.79 19.73,6.33 20.53,6.33" fill="#FFCC00"/>',
};
const logo = c => BANDERAS[c] ? h("img", { class: "emb", alt: "", "aria-hidden": "true",
  src: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20">${BANDERAS[c]}</svg>`) }) : null;
const compsDeLiga = l => (l && l.competiciones && l.competiciones.length ? l.competiciones : ["PD"])
  .slice().sort((a, b) => COMP(a).orden - COMP(b).orden);
const ligasCon = comp => S.ligas.filter(l => compsDeLiga(l).includes(comp));
/* Competiciones que ves: las de tus ligas (si aún no tienes liga, todas) */
function compsVisibles(){
  const mias = new Set(S.ligas.flatMap(compsDeLiga));
  const lista = S.competiciones.filter(c => !S.ligas.length || mias.has(c.codigo)).map(c => c.codigo);
  return lista.length ? lista : ["PD"];
}
/* En la pestaña Jornada solo salen las competiciones de la liga elegida
   (sin ligas, todas). Tus pronósticos son los mismos en todas tus ligas. */
function compsJornada(){
  const l = ligaActual();
  return l ? compsDeLiga(l).filter(c => S.competiciones.some(x => x.codigo === c)) : compsVisibles();
}
function compActual(){ const v = compsJornada(); return v.includes(S.comp) ? S.comp : (v[0] || "PD"); }
const jornadasDe = comp => S.jornadas.filter(j => j.competicion === comp);
const tituloJ = j => j.nombre || "Jornada " + j.num;
const FASES_CL = { 9: "PO-1", 10: "PO-2", 11: "8º-1", 12: "8º-2", 13: "4º-1", 14: "4º-2", 15: "SF-1", 16: "SF-2", 17: "Final" };
const chipTxt = j => j.competicion === "CL" && j.num > 8 ? (FASES_CL[j.num] || "E" + j.num) : "J" + j.num;
/* Cada liga lleva su propio marcador: solo cuentan las jornadas de sus
   competiciones que cerraron después de crear la liga. */
const cuentaEnLiga = (j, liga) => !!liga && compsDeLiga(liga).includes(j.competicion) &&
  new Date(j.cierre).getTime() >= new Date(liga.creado).getTime();
/* Quien entra tarde en una liga empieza de cero: solo le cuentan los partidos
   que se cerraron después de unirse. */
function desdeEnLiga(uid, liga){
  const m = S.miembros.find(x => x.liga_id === liga.id && x.user_id === uid);
  return Math.max(new Date(liga.creado).getTime(), m && m.unido ? new Date(m.unido).getTime() : 0);
}
function pickDe(uid, partidoId){
  const src = uid === S.user.id ? S.mios : S.ajenos[uid];
  const p = src && src[partidoId];
  return p ? [p.goles_l, p.goles_v] : null;
}
/* Puntos de un jugador en una jornada, con los partidos ya cerrados.
   desde = momento a partir del cual le cuentan (ver desdeEnLiga). */
function linea(uid, j, desde = 0){
  let t = 0, ex = 0, sg = 0, hay = false, jugado = false;
  for (const p of partidosDe(j)){
    if (!cerradoP(p, j) || cierreDe(p, j) < desde) continue;
    const pick = pickDe(uid, p.id);
    if (pick) jugado = true;
    const res = resultado(p);
    const s = pts(pick, res);
    if (s == null) continue;
    hay = true; t += s;
    if (s === 5) ex++;
    else if (sign(pick[0], pick[1]) === sign(res[0], res[1])) sg++;
  }
  return { t, ex, sg, hay, jugado };
}
function siguiente(comp){ return S.jornadas.find(j => j.competicion === comp && !cerrada(j)) || null; }
function enJuego(j){ return partidosDe(j).some(p => EN_JUEGO.has(p.estado)); }
function terminada(j){ const ps = partidosDe(j); return ps.length > 0 && ps.every(p => ACABADO.has(p.estado)); }

/* ---------- datos ---------- */
async function todo(build){
  const out = [];
  for (let from = 0; ; from += 1000){
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
function ok(r){ if (r.error) throw r.error; return r.data; }

async function cargar(){
  const uid = S.user.id;
  const [perfil, competiciones, jornadas, partidos, mios, ligas, miembros] = await Promise.all([
    sb.from("perfiles").select("id,alias").eq("id", uid).maybeSingle().then(ok),
    sb.from("competiciones").select("codigo,nombre,corto,orden").order("orden").then(ok),
    todo(() => sb.from("jornadas").select("id,competicion,num,nombre,cierre").eq("temporada", CFG.temporada)
      .order("competicion").order("num")),
    todo(() => sb.from("partidos").select("id,jornada_id,inicio,local,visitante,goles_l,goles_v,estado")
      .like("jornada_id", "%-" + CFG.temporada + "-%").order("id")),
    todo(() => sb.from("pronosticos").select("partido_id,goles_l,goles_v,actualizado").eq("user_id", uid).order("partido_id")),
    sb.from("ligas").select("id,nombre,codigo,owner,creado,competiciones").order("creado").then(ok),
    sb.from("miembros").select("liga_id,user_id,unido").then(ok)
  ]);
  S.perfil = perfil;
  S.competiciones = competiciones;
  S.jornadas = jornadas;
  S.partidos = partidos;
  S.porJornada = {};
  for (const p of partidos) (S.porJornada[p.jornada_id] ||= []).push(p);
  for (const k in S.porJornada) S.porJornada[k].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id - b.id);
  S.mios = {};
  for (const p of mios) S.mios[p.partido_id] = p;
  S.ligas = ligas;
  S.miembros = miembros;
  if (!S.ligas.find(l => l.id === S.liga)) S.liga = S.ligas[0] ? S.ligas[0].id : null;

  const ids = [...new Set([uid, ...miembros.map(m => m.user_id)])];
  const perfiles = ids.length ? await sb.from("perfiles").select("id,alias").in("id", ids).then(ok) : [];
  S.perfiles = {};
  for (const p of perfiles) S.perfiles[p.id] = p;

  const otros = ids.filter(i => i !== uid);
  S.ajenos = {};
  if (otros.length){
    const filas = await todo(() => sb.from("pronosticos").select("user_id,partido_id,goles_l,goles_v")
      .in("user_id", otros).order("user_id").order("partido_id"));
    for (const f of filas) (S.ajenos[f.user_id] ||= {})[f.partido_id] = f;
  }
  for (const c of compsVisibles()){
    if (S.selFijada[c]) continue;
    const js = jornadasDe(c), sig = siguiente(c);
    S.selPor[c] = sig ? sig.num : (js.length ? js[js.length - 1].num : 1);
  }
  S.entregados = {};
}

async function cargarEntregados(j, liga){
  const key = j.id + "|" + liga.id;
  if (S.entregados[key]) return;
  S.entregados[key] = { cargando: true, ids: [] };
  const { data, error } = await sb.rpc("entregados", { p_jornada: j.id, p_liga: liga.id });
  S.entregados[key] = { cargando: false, ids: error ? [] : data.map(x => typeof x === "string" ? x : Object.values(x)[0]) };
  render(true);
}

/* ---------- render ---------- */
/* render(true) = refresco de fondo: si estás escribiendo, espera a que acabes */
function render(suave){
  const a = document.activeElement;
  if (suave && a && (a.tagName === "INPUT" || a.tagName === "SELECT") && app.contains(a)) { S.pending = true; return; }
  S.pending = false;
  if (!S.loading) window.porrazoListo = true;
  app.replaceChildren(...vista());
}
document.addEventListener("focusout", () => setTimeout(() => {
  const a = document.activeElement;
  if (S.pending && !(a && (a.tagName === "INPUT" || a.tagName === "SELECT") && app.contains(a))) render();
}, 0));

function flash(key, k, t){
  S.msg[key] = { k, t }; render();
  if (k === "ok") setTimeout(() => { if (S.msg[key] && S.msg[key].t === t){ S.msg[key] = null; render(); } }, 3500);
}
const msgEl = key => S.msg[key] ? h("div", { class: "msg " + S.msg[key].k, text: S.msg[key].t }) : null;

function avisoConexion(){
  return h("div", { class: "empty" }, h("strong", { text: "No llega la conexión" }),
    "En días de partido de LaLiga algunas operadoras bloquean webs como esta. " +
    "Prueba con datos móviles, con una VPN fuera de España o un poco más tarde.",
    h("div", { style: "margin-top:14px" }, h("button", { class: "btn small", onclick: () => location.reload() }, "Reintentar")));
}
function vista(){
  if (S.sinConexion) return [cabecera(), avisoConexion()];
  if (!configurada) return [cabecera(), h("div", { class: "empty" }, h("strong", { text: "Falta configurar Supabase" }),
    "Abre config.js y pega la URL y la anon key de tu proyecto.")];
  if (S.loading) return [cabecera(), h("div", { class: "empty", text: "Cargando la quiniela…" })];
  if (!S.user) return [cabecera(), pantallaLogin()];
  if (S.error) return [cabecera(), h("div", { class: "empty" }, h("strong", { text: "Algo ha fallado" }), S.error,
    h("div", { style: "margin-top:14px" }, h("button", { class: "btn small", onclick: arrancar }, "Reintentar")))];
  if (!S.perfil) return [cabecera(), pantallaAlias()];
  const tabs = [["jornada", "Jornada"], ["clasif", "Clasificación"], ["ligas", "Ligas"]];
  return [
    cabecera(),
    h("nav", { class: "tabs", role: "tablist" }, tabs.map(([k, l]) =>
      h("button", { role: "tab", "aria-selected": String(S.tab === k), onclick: () => { S.tab = k; render(); } }, l))),
    S.tab === "clasif" ? clasificacion() : S.tab === "ligas" ? vistaLigas() : vistaJornada()
  ];
}

function cabecera(){
  return h("header", { class: "mast" },
    h("div", {}, h("h1", { text: "El Porrazo" }), h("p", { text: "Temporada " + (CFG.temporada || "").replace("-", "/") })),
    S.user && S.perfil ? h("div", { class: "me" }, "Juegas como", h("b", { text: S.perfil.alias }),
      h("button", { class: "linkbtn", onclick: salir }, "Salir")) : null);
}

/* ----- entrada: apodo + PIN, sin correo -----
   Supabase necesita un "correo" por dentro: lo fabricamos con el apodo
   (pep@jugadores.quiniela.app). Nunca se manda nada a esa dirección. */
const DOMINIO = CFG.dominioUsuarios || "jugadores.quiniela.app";
function usuarioDe(apodo){
  return (apodo || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
}
const correoDe = u => `${u}@${DOMINIO}`;
const claveDe = pin => `q-${pin}-quiniela`;
const pinValido = p => /^\d{4,6}$/.test(p || "");

function pantallaLogin(){
  const L = S.login;
  const nuevo = L.modo === "nuevo";
  let apodo = L.apodo || "", pin = "", pin2 = "";
  const cambiar = m => () => { S.login = { modo: m, apodo }; S.msg.login = null; render(); };
  const enviar = e => { e.preventDefault(); nuevo ? crearJugador(apodo, pin, pin2) : entrar(apodo, pin); };
  const pinInput = (label, set) => [h("label", { class: "lbl", text: label }),
    h("div", { class: "field" }, h("input", { class: "code-input", type: "password", inputmode: "numeric", maxlength: "6",
      autocomplete: nuevo ? "new-password" : "current-password", placeholder: "••••", "aria-label": label, oninput: e => set(e.target.value) }))];
  return h("section", {},
    h("div", { class: "hero" }, h("div", { class: "ball", text: "1 X 2" }),
      h("p", { text: "Pronostica los partidos de LaLiga, Premier, Bundesliga, Serie A y Champions y pica a tus amigos en vuestra liga privada." })),
    h("nav", { class: "tabs", role: "tablist" }, [["nuevo", "Soy nuevo"], ["entrar", "Ya juego"]].map(([m, l]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(L.modo === m), onclick: cambiar(m) }, l))),
    h("form", { class: "card", onsubmit: enviar },
      h("h3", { text: nuevo ? "Crea tu jugador" : "Entra en la quiniela" }),
      h("p", { class: "note", style: "margin:0", text: nuevo
        ? "Solo un apodo y un PIN de 4 a 6 cifras. No pedimos correo ni ningún dato personal."
        : "Con el apodo y el PIN que elegiste." }),
      h("label", { class: "lbl", text: "Apodo" }),
      h("div", { class: "field" }, h("input", { type: "text", maxlength: "24", autocomplete: "username", placeholder: "Tu apodo",
        value: apodo, "aria-label": "Apodo", oninput: e => { apodo = e.target.value; } })),
      pinInput("PIN", v => { pin = v; }),
      nuevo ? pinInput("Repite el PIN", v => { pin2 = v; }) : null,
      h("button", { class: "btn wide", style: "margin-top:14px", type: "submit" }, nuevo ? "Crear y entrar" : "Entrar"),
      msgEl("login"),
      h("p", { class: "note", style: "margin:10px 0 0", text: nuevo
        ? "Apunta tu PIN. Si lo olvidas, el organizador te lo puede cambiar."
        : "¿Has olvidado el PIN? Pídele al organizador que te lo cambie." })));
}

async function crearJugador(apodo, pin, pin2){
  apodo = (apodo || "").trim().slice(0, 24);
  const u = usuarioDe(apodo);
  if (u.length < 2) return flash("login", "err", "El apodo necesita al menos 2 letras o números.");
  if (!pinValido(pin)) return flash("login", "err", "El PIN tiene que ser de 4 a 6 cifras.");
  if (pin !== pin2) return flash("login", "err", "Los dos PIN no coinciden.");
  const { data, error } = await sb.auth.signUp({ email: correoDe(u), password: claveDe(pin), options: { data: { alias: apodo } } });
  if (error){
    const t = /registered|exists/i.test(error.message) ? "Ese apodo ya está cogido. Prueba con otro, o entra en «Ya juego» si es tuyo."
      : /rate|many/i.test(error.message) ? "Demasiados intentos seguidos. Espera unos minutos."
      : "No se ha podido crear el jugador. Prueba otra vez.";
    return flash("login", "err", t);
  }
  if (!data.session) return flash("login", "err", "Falta desactivar «Confirm email» en Supabase (paso 2 de la guía).");
}

async function entrar(apodo, pin){
  const u = usuarioDe(apodo);
  if (!u || !pinValido(pin)) return flash("login", "err", "Escribe tu apodo y tu PIN de 4 a 6 cifras.");
  const { error } = await sb.auth.signInWithPassword({ email: correoDe(u), password: claveDe(pin) });
  if (error) flash("login", "err", /rate|many/i.test(error.message) ? "Demasiados intentos. Espera unos minutos." : "Apodo o PIN incorrectos.");
}

/* ----- avisos al móvil (notificaciones push) -----
   El robot (scripts/avisos.py) avisa 2 h antes de cada jornada de las
   competiciones de tus ligas. Aquí solo se apunta este móvil. */
const AV = { estado: "cargando" };   // cargando | si | no | bloqueado | ios | nosoportado | fallo
const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushPosible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
function claveBytes(b64){
  const s = (b64 + "=".repeat((4 - b64.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
async function guardarSuscripcion(sub){
  const j = sub.toJSON();
  const { error } = await sb.rpc("activar_avisos", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}
async function comprobarAvisos(){
  try {
    if (!pushPosible() || !CFG.vapidPublica){ AV.estado = esIOS && !instalada() ? "ios" : "nosoportado"; return; }
    if (Notification.permission === "denied"){ AV.estado = "bloqueado"; return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    AV.estado = sub && Notification.permission === "granted" ? "si" : "no";
    // Lo volvemos a guardar por si este móvil ha cambiado de jugador
    if (AV.estado === "si") guardarSuscripcion(sub).catch(e => console.warn(e));
  } catch(e){ console.warn(e); AV.estado = "no"; }
  finally { if (S.tab === "ligas") render(true); }
}
async function activarAvisos(){
  AV.estado = "cargando"; render();
  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted"){ AV.estado = permiso === "denied" ? "bloqueado" : "no"; return render(); }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBytes(CFG.vapidPublica) });
    await guardarSuscripcion(sub);
    AV.estado = "si";
    flash("avisos", "ok", "Hecho. Te avisaremos 2 h antes de cada jornada.");
  } catch(e){
    console.warn(e);
    // Típico de móviles sin servicios de Google: el navegador no consigue apuntarse
    AV.estado = "fallo"; render();
  }
}
async function quitarAvisos(silencioso){
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub){
      await sb.from("suscripciones_push").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe();
    }
    AV.estado = "no";
    if (!silencioso) flash("avisos", "ok", "Avisos desactivados en este móvil.");
  } catch(e){ console.warn(e); if (!silencioso) flash("avisos", "err", "No se han podido desactivar."); }
}
function avisosCard(){
  const nota = t => h("p", { class: "note", style: "margin:0 0 10px", text: t });
  const cuerpo = {
    cargando: [nota("Comprobando este móvil…")],
    si: [nota("✅ Activados en este móvil. Te llega un aviso 2 h antes de que empiece cada jornada de tus ligas."),
         h("button", { class: "btn ghost small", onclick: () => quitarAvisos() }, "Desactivar")],
    no: [nota("Recibe una notificación 2 h antes de que empiece cada jornada de tus ligas, para que no se te pase rellenar la quiniela."),
         h("button", { class: "btn small", onclick: activarAvisos }, "Activar avisos")],
    bloqueado: [nota("Has bloqueado las notificaciones de esta web. Actívalas en los ajustes del navegador (permisos del sitio → Notificaciones) y vuelve aquí.")],
    ios: [nota("En iPhone primero hay que instalar la web: en Safari pulsa Compartir → “Añadir a pantalla de inicio”, ábrela desde el icono y vuelve aquí.")],
    nosoportado: [nota("Este navegador no admite avisos. Prueba con Chrome (Android) o instalando la web en la pantalla de inicio (iPhone).")],
    fallo: [nota("Este móvil no ha dejado apuntarse a los avisos. Suele pasar en móviles sin servicios de Google. Puedes reintentarlo o probar en otro navegador."),
            h("button", { class: "btn ghost small", onclick: activarAvisos }, "Reintentar")]
  }[AV.estado] || [];
  return h("div", { class: "card" }, h("h3", { text: "Avisos al móvil" }), ...cuerpo, msgEl("avisos"));
}

function cuentaCard(){
  let p1 = "", p2 = "";
  const cambiar = async e => {
    e.preventDefault();
    if (!pinValido(p1)) return flash("pin", "err", "El PIN tiene que ser de 4 a 6 cifras.");
    if (p1 !== p2) return flash("pin", "err", "Los dos PIN no coinciden.");
    const { error } = await sb.auth.updateUser({ password: claveDe(p1) });
    flash("pin", error ? "err" : "ok", error ? "No se ha podido cambiar el PIN." : "PIN cambiado.");
  };
  const inp = (ph, set) => h("input", { type: "password", inputmode: "numeric", maxlength: "6", autocomplete: "new-password",
    placeholder: ph, "aria-label": ph, oninput: e => set(e.target.value) });
  return h("form", { class: "card", onsubmit: cambiar },
    h("h3", { text: "Tu cuenta" }),
    h("p", { class: "note", style: "margin:0 0 10px" }, "Para entrar en otro móvil escribe tu apodo ", h("b", { text: S.perfil.alias }), " y tu PIN."),
    h("div", { class: "field" }, inp("PIN nuevo", v => { p1 = v; }), inp("Repítelo", v => { p2 = v; }),
      h("button", { class: "btn small", type: "submit" }, "Cambiar PIN")),
    msgEl("pin"));
}

function pantallaAlias(){
  let alias = "";
  const guardar = async e => {
    e.preventDefault();
    const a = alias.trim().slice(0, 24);
    if (!a) return flash("alias", "err", "Escribe un apodo.");
    const { error } = await sb.from("perfiles").upsert({ id: S.user.id, alias: a });
    if (error) return flash("alias", "err", "No se ha podido guardar. Prueba otra vez.");
    await arrancar();
  };
  return h("form", { class: "card", style: "margin-top:20px", onsubmit: guardar },
    h("h3", { text: "¿Cómo te llamamos?" }),
    h("p", { class: "note", style: "margin:0 0 10px", text: "Es el nombre que verán tus amigos en la clasificación." }),
    h("div", { class: "field" }, h("input", { type: "text", maxlength: "24", placeholder: "Tu apodo", "aria-label": "Apodo",
      oninput: e => { alias = e.target.value; } })),
    h("button", { class: "btn wide", style: "margin-top:10px", type: "submit" }, "Empezar a jugar"),
    msgEl("alias"));
}

/* ----- selector de liga ----- */
function selectorLiga(lista, actual){
  lista = lista || S.ligas; actual = actual || ligaActual();
  if (lista.length < 2) return null;
  return h("select", { class: "liga", "aria-label": "Liga", onchange: e => { S.liga = e.target.value; store.set("liga", S.liga); render(); } },
    lista.map(l => h("option", { value: l.id, selected: l.id === (actual || {}).id }, l.nombre)));
}
/* La liga que se enseña con una jornada: la elegida, si juega esa competición */
function ligaPara(comp){
  const ls = ligasCon(comp), a = ligaActual();
  return ls.find(l => a && l.id === a.id) || ls[0] || null;
}
/* ----- selector de competición ----- */
function selectorComp(){
  const v = compsJornada();   // aunque sea una sola, se enseña su botón con la bandera
  if (!v.length) return null;
  const actual = compActual();
  /* Al redibujar, la fila conserva su desplazamiento (si no, vuelve al
     principio cada vez que eliges una competición del final). */
  const bar = h("div", { class: "comps", role: "tablist", "aria-label": "Competición",
    onscroll: e => { S.compsScroll = e.target.scrollLeft; } }, v.map(c =>
    h("button", { role: "tab", "aria-selected": String(c === actual),
      onclick: e => { S.compsScroll = e.currentTarget.parentNode.scrollLeft; S.comp = c; store.set("comp", c); render(); } },
      logo(c), COMP(c).corto)));
  requestAnimationFrame(() => {
    bar.scrollLeft = S.compsScroll || 0;
    const el = bar.querySelector('[aria-selected="true"]');
    if (!el) return;
    const r = el.getBoundingClientRect(), b = bar.getBoundingClientRect();
    if (r.right <= b.left || r.left >= b.right)              // si quedó totalmente fuera, céntrala
      bar.scrollLeft += (r.left + r.width / 2) - (b.left + b.width / 2);
  });
  return bar;
}
function avisoSinLiga(){
  return h("div", { class: "card" }, h("h3", { text: "Juega con tus amigos" }),
    h("p", { class: "note", style: "margin:0 0 10px", text: "Crea una liga o únete con el código que te pase un amigo para competir en una clasificación." }),
    h("button", { class: "btn small", onclick: () => { S.tab = "ligas"; render(); } }, "Ir a Ligas"));
}

/* ----- jornada ----- */
function chips(comp){
  const sig = siguiente(comp);
  const bar = h("div", { class: "chips" });
  for (const j of jornadasDe(comp)){
    const n = j.num;
    const cls = "chip" + (sig && n === sig.num ? " next" : cerrada(j) ? " done" : "");
    bar.append(h("button", { class: cls, "aria-pressed": String(n === S.selPor[comp]), "aria-label": tituloJ(j),
      onclick: () => { S.selPor[comp] = n; S.selFijada[comp] = true; render(); } }, chipTxt(j)));
  }
  requestAnimationFrame(() => {
    const el = bar.querySelector('[aria-pressed="true"]');
    if (el) bar.scrollLeft = el.offsetLeft - bar.clientWidth / 2 + el.offsetWidth / 2;
  });
  return bar;
}

function vistaJornada(){
  const out = h("section", {});
  if (!S.ligas.length) out.append(avisoSinLiga());
  const comp = compActual();
  // Con varias ligas, arriba eliges cuál: manda en las competiciones y en "La foto"
  const selLiga = selectorLiga();
  if (selLiga) out.append(h("div", { class: "ligasel" }, h("span", { class: "lbl", text: "Liga" }), selLiga));
  const sc = selectorComp();
  if (sc) out.append(sc);
  out.append(chips(comp));
  if (siguiente(comp)) out.append(h("p", { class: "legend" }, h("i"), "Próxima jornada"));
  const j = jornadasDe(comp).find(x => x.num === S.selPor[comp]);
  if (!j || !partidosDe(j).length){
    out.append(h("div", { class: "jhead" }, h("h2", { text: COMP(comp).nombre })),
      h("div", { class: "empty" }, h("strong", { text: "Partidos sin cargar" }), "Aparecerán solos en cuanto se publique el calendario."));
    return out;
  }
  const cer = cerrada(j), vivo = cer && enJuego(j);
  out.append(h("div", { class: "jhead" },
    h("div", {}, h("div", { class: "kicker", text: COMP(comp).nombre }), h("h2", { text: tituloJ(j) }),
      h("span", { class: "status " + (vivo ? "live" : cer ? "closed" : "open"),
        text: vivo ? "En juego" : cer ? (terminada(j) ? "Terminada" : "Cerrada") : "Abierta" })),
    h("div", { class: "when" }, (cer ? "Cerró el " : "Cierra el ") + fmtFecha(j.cierre),
      cer ? null : h("br"), cer ? null : h("span", { "data-falta": j.cierre, text: falta(j.cierre) }))));
  out.append(cer ? boletoCerrado(j) : boletoAbierto(j));
  const liga = ligaPara(comp);
  if (liga){
    const card = cer ? fotoCard(j, liga) : entregadosCard(j, liga);
    out.append(h("div", { style: "margin-top:14px" }, card));
    // Jornada abierta con algún adelantado ya cerrado: su foto ya se puede ver
    if (!cer && partidosDe(j).some(p => cerradoP(p, j))) out.append(fotoCard(j, liga));
  } else if (S.ligas.length){
    out.append(h("p", { class: "note", text: `Ninguna de tus ligas juega la ${COMP(comp).nombre}: estos pronósticos no suman en ninguna clasificación.` }));
  }
  out.append(h("p", { class: "note" }, "Marcador exacto: 5 puntos. Si no, 1 punto por el signo (1, X o 2) y 1 punto por cada equipo al que le aciertes los goles."));
  return out;
}

/* Cada partido lleva su número (1, 2, 3…), el mismo que su columna en "La foto" */
function porDias(partidos, fila){
  const box = h("div", { class: "boleto" });
  let dia = null;
  partidos.forEach((p, i) => {
    const d = fmtDia(p.inicio);
    if (d !== dia){ dia = d; box.append(h("div", { class: "day", text: d })); }
    box.append(fila(p, i + 1));
  });
  return box;
}
function celdaHora(p, n){
  const nro = n ? h("b", { class: "nro" + (EN_JUEGO.has(p.estado) ? " live" : ""), text: String(n) }) : null;
  if (APLAZADO.has(p.estado)) return h("div", { class: "time" }, nro, "Apl.");
  if (EN_JUEGO.has(p.estado)) return h("div", { class: "time" }, nro, h("span", {}, "EN", h("small", { text: "JUEGO" })));
  return h("div", { class: "time" }, nro, h("span", { text: fmtHora(p.inicio) }));
}

/* Lo que escribes se guarda solo en este móvil hasta que pulses Guardar: si
   recargas o se cierra la web, sigue ahí. No cuenta hasta guardarlo. */
const claveBorradores = () => "borradores:" + S.user.id;
function borradores(){
  try { return JSON.parse(store.get(claveBorradores())) || {}; } catch(e){ return {}; }
}
function apuntarBorrador(j, d){
  const todos = borradores();
  // de paso se tiran los de jornadas ya cerradas
  for (const id in todos){ const x = S.jornadas.find(y => y.id === id); if (!x || cerrada(x)) delete todos[id]; }
  if (d && hayCambios(j, d)) todos[j.id] = { t: ahora(), d }; else delete todos[j.id];
  store.set(claveBorradores(), Object.keys(todos).length ? JSON.stringify(todos) : null);
}
const guardado = p => { const m = S.mios[p.id]; return m ? [String(m.goles_l), String(m.goles_v)] : ["", ""]; };
function hayCambios(j, d){
  return partidosDe(j).some(p => !cerradoP(p, j) && d[p.id] && d[p.id].join("-") !== guardado(p).join("-"));
}
function borrador(j){
  if (S.draft[j.id]) return S.draft[j.id];
  const d = {};
  const b = borradores()[j.id];
  for (const p of partidosDe(j)){
    const m = S.mios[p.id], x = b && b.d && b.d[p.id];
    // si después lo guardaste desde otro móvil, vale lo guardado
    const vale = Array.isArray(x) && x.length === 2 && !(m && m.actualizado && Date.parse(m.actualizado) > b.t);
    d[p.id] = vale ? x.map(String) : guardado(p);
  }
  return S.draft[j.id] = d;
}
function pintarSignos(row, l, v){
  const a = toInt(l), b = toInt(v);
  const s = a != null && b != null ? sign(a, b) : null;
  row.querySelectorAll(".sign").forEach(el => el.classList.toggle("on", el.dataset.s === s));
}
function boletoAbierto(j){
  const d = borrador(j);
  const ps = partidosDe(j);
  const box = porDias(ps, (p, n) => {
    if (cerradoP(p, j)) return filaAdelantado(p, n);
    const signs = h("div", { class: "signs", "aria-hidden": "true" }, ["1", "X", "2"].map(s => h("span", { class: "sign", "data-s": s, text: s })));
    const inp = k => h("input", { type: "number", inputmode: "numeric", min: "0", max: "30", value: d[p.id][k],
      "aria-label": "Goles " + (k === 0 ? p.local : p.visitante),
      oninput: e => { d[p.id][k] = e.target.value; pintarSignos(row, d[p.id][0], d[p.id][1]); apuntarBorrador(j, d); pintarNota(); } });
    const row = h("div", { class: "row" }, celdaHora(p, n),
      h("div", { class: "teams" }, h("div", { class: "team", text: p.local }), h("div", { class: "team", text: p.visitante })),
      h("div", { class: "scores" }, inp(0), inp(1)), signs);
    pintarSignos(row, d[p.id][0], d[p.id][1]);
    return row;
  });
  const abiertos = ps.filter(p => !cerradoP(p, j));
  const hechos = abiertos.filter(p => S.mios[p.id]).length;
  const nota = h("span", { class: "note" });
  const pintarNota = () => {
    const sin = hayCambios(j, d);
    nota.classList.toggle("sin", sin);
    nota.textContent = sin ? "Cambios sin guardar. No cuentan hasta que los guardes."
      : hechos ? `Guardados ${hechos} de ${abiertos.length}. Puedes cambiarlos hasta el cierre.` : `Rellena los ${abiertos.length} partidos.`;
  };
  pintarNota();
  const antes = abiertos.filter(p => adelantado(p, j));
  return h("div", {},
    antes.length ? h("p", { class: "note", style: "margin:0 0 8px" }, h("b", { text: "Ojo, adelantado: " }),
      antes.map(p => `${p.local} - ${p.visitante} se cierra antes, el ${fmtFecha(p.inicio)}`).join("; ") + ".") : null,
    box,
    // Fija abajo mientras rellenas: el botón siempre a mano
    h("div", { class: "fija" }, msgEl("save_" + j.id),
      h("div", { class: "bar" }, nota,
        h("button", { class: "btn", onclick: () => guardar(j) }, hechos ? "Actualizar quiniela" : "Guardar quiniela"))));
}
/* Partido adelantado ya cerrado dentro de una jornada que sigue abierta */
function filaAdelantado(p, n){
  const pick = pickDe(S.user.id, p.id), res = resultado(p), s = pts(pick, res);
  return h("div", { class: "row" + (EN_JUEGO.has(p.estado) ? " live" : "") }, celdaHora(p, n),
    h("div", { class: "teams" }, h("div", { class: "team", text: p.local }), h("div", { class: "team", text: p.visitante })),
    h("div", { class: "scores" }, h("div", { class: "v", text: pick ? pick[0] : "–" }), h("div", { class: "v", text: pick ? pick[1] : "–" })),
    h("div", { class: "signs", style: "flex-direction:column" },
      h("span", { class: "note", text: res ? `Real ${res[0]}-${res[1]}` : "Cerrado" }),
      s == null ? null : h("span", { class: "pts " + ptsClass(s), text: "+" + s })));
}
async function guardar(j){
  const key = "save_" + j.id;
  if (cerrada(j)) return flash(key, "err", "La jornada ya está cerrada.");
  const d = S.draft[j.id] || {};
  const filas = [];
  const abiertos = partidosDe(j).filter(p => !cerradoP(p, j));   // los adelantados ya cerrados no se tocan
  for (const p of abiertos){
    const [x, y] = d[p.id] || ["", ""];
    const a = toInt(x), b = toInt(y);
    if (x === "" && y === "") continue;
    if (a == null || b == null) return flash(key, "err", `Revisa el marcador del ${p.local} - ${p.visitante}.`);
    filas.push({ user_id: S.user.id, partido_id: p.id, goles_l: a, goles_v: b });
  }
  if (!filas.length) return flash(key, "err", "Pon al menos un resultado.");
  const { error } = await sb.from("pronosticos").upsert(filas, { onConflict: "user_id,partido_id" });
  if (error) return flash(key, "err", /row-level|42501/i.test(error.message + error.code) ? "Algún partido ya se ha cerrado. Recarga la página y vuelve a guardar." : "No se ha podido guardar. Prueba otra vez.");
  for (const f of filas) S.mios[f.partido_id] = f;
  apuntarBorrador(j, null); delete S.draft[j.id];   // ya está guardado de verdad
  const total = abiertos.length;
  for (const k in S.entregados) if (k.startsWith(j.id + "|")) delete S.entregados[k];
  flash(key, "ok", filas.length === total ? "Quiniela guardada." : `Guardados ${filas.length} de ${total}. Te faltan ${total - filas.length}.`);
}

function boletoCerrado(j){
  const box = porDias(partidosDe(j), (p, n) => {
    const pick = pickDe(S.user.id, p.id);
    const res = resultado(p);
    const s = pts(pick, res);
    const live = EN_JUEGO.has(p.estado);
    return h("div", { class: "row closed" + (live ? " live" : "") }, celdaHora(p, n),
      h("div", { class: "teams" }, h("div", { class: "team", text: p.local }), h("div", { class: "team", text: p.visitante })),
      h("div", { class: "scores" }, h("div", { class: "v", text: pick ? pick[0] : "–" }), h("div", { class: "v", text: pick ? pick[1] : "–" })),
      h("div", { class: "scores" }, h("div", { class: "v real" + (live ? " live" : ""), text: res ? res[0] : "·" }),
        h("div", { class: "v real" + (live ? " live" : ""), text: res ? res[1] : "·" })),
      h("div", { class: "ptscol" }, h("span", { class: "pts " + ptsClass(s), text: s == null ? "–" : "+" + s })));
  });
  const l = linea(S.user.id, j);
  return h("div", {},
    h("div", { class: "colhead" }, h("span"), h("span", { text: "Partido" }), h("span", { text: "Tú" }), h("span", { text: "Real" }), h("span", { text: "Pts" })),
    box,
    h("div", { class: "bar" }, h("span", { class: "note", text: !l.jugado ? "No jugaste esta jornada." :
      l.hay ? `Llevas ${l.t} puntos en esta jornada` + (enJuego(j) ? ", con partidos en juego." : ".") : "Esperando resultados." })));
}

function entregadosCard(j, liga){
  const key = j.id + "|" + liga.id;
  const e = S.entregados[key];
  if (!e) cargarEntregados(j, liga);
  const ids = e ? e.ids : [];
  const nombres = ids.map(nombre);
  const total = miembrosDe(liga).length;
  return h("div", { class: "card" },
    h("h3", { text: !e || e.cargando ? "Quinielas entregadas" : `${ids.length} de ${total} han entregado` }),
    h("p", { class: "note", style: "margin:0", text: "Los pronósticos de cada uno se destapan cuando la jornada se cierra." }),
    nombres.length ? h("div", { class: "who" }, nombres.map(n => h("span", { text: n }))) : null);
}

function fotoCard(j, liga){
  // Solo partidos cerrados, con el mismo número que en el boleto
  const cols = partidosDe(j).map((p, i) => ({ p, n: i + 1 })).filter(x => cerradoP(x.p, j));
  const ps = cols.map(x => x.p);
  const cuenta = cuentaEnLiga(j, liga);
  // Quien entró en la liga con todo esto ya cerrado no sale: para él empieza después
  const tarde = uid => cuenta && ps.every(p => cierreDe(p, j) < desdeEnLiga(uid, liga));
  const todos = miembrosDe(liga), nuevos = todos.filter(tarde);
  const filas = todos.filter(uid => !tarde(uid)).map(uid => ({ uid, nm: nombre(uid), l: linea(uid, j, cuenta ? desdeEnLiga(uid, liga) : 0) }))
    .filter(x => x.l.jugado)
    .sort((a, b) => b.l.t - a.l.t || b.l.ex - a.l.ex || a.nm.localeCompare(b.nm));
  const card = h("div", { class: "card foto" }, h("h3", {}, "La foto", h("span", { class: "note", text: liga.nombre })));
  if (!cuenta) card.append(h("p", { class: "note", style: "margin:0 0 8px", text: "Esta jornada es anterior a la liga: no suma en su clasificación." }));
  if (nuevos.length) card.append(h("p", { class: "note", style: "margin:0 0 8px", text:
    `${nuevos.map(nombre).join(", ")} ${nuevos.length === 1 ? "entró" : "entraron"} en la liga después: esta jornada no ${nuevos.length === 1 ? "le" : "les"} cuenta.` }));
  if (!filas.length){ card.append(h("p", { class: "note", style: "margin:0", text: "Nadie de la liga jugó " + (cerrada(j) ? "esta jornada." : "los partidos adelantados.") })); return card; }
  const tbl = h("table", { class: "grid" },
    h("thead", {}, h("tr", {}, h("th", { class: "name", text: "Jugador" }),
      cols.map(({ p, n }) => h("th", { title: `${p.local} - ${p.visitante}` },
        h("b", { class: "nro" + (EN_JUEGO.has(p.estado) ? " live" : ""), text: String(n) }))),
      h("th", { text: "Pts" }))),
    h("tbody", {},
      h("tr", { class: "realrow" }, h("td", { class: "name", text: "Real" }),
        ps.map(p => { const r = resultado(p); return h("td", { class: EN_JUEGO.has(p.estado) ? "live" : null, text: r ? `${r[0]}-${r[1]}` : "·" }); }), h("td")),
      filas.map(x => h("tr", {}, h("td", { class: "name", text: x.nm }),
        ps.map(p => { const pick = pickDe(x.uid, p.id); const s = pts(pick, resultado(p)); return h("td", { class: ptsClass(s), text: pick ? `${pick[0]}-${pick[1]}` : "–" }); }),
        h("td", { class: "tot", text: x.l.hay ? String(x.l.t) : "·" })))));
  card.append(h("div", { class: "scroll" }, tbl));
  if (ps.some(p => EN_JUEGO.has(p.estado)))
    card.append(h("p", { class: "note", style: "margin:8px 0 0" }, h("b", { class: "nro live" }, "●"), " En juego: el número coincide con el del partido en el boleto."));
  return card;
}

/* ----- clasificación ----- */
function clasificacion(){
  const liga = ligaActual();
  if (!liga) return h("section", {}, avisoSinLiga());
  const comps = compsDeLiga(liga);
  const varias = comps.length > 1;
  const tot = {};
  for (const uid of miembrosDe(liga)) tot[uid] = { uid, t: 0, ex: 0, sg: 0, jug: 0, wins: 0, ult: null, por: {} };
  // También las abiertas con algún adelantado ya cerrado: sus puntos suman al momento
  const empezadas = S.jornadas.filter(j => cuentaEnLiga(j, liga) && (cerrada(j) || partidosDe(j).some(p => cerradoP(p, j))))
    .sort((a, b) => a.cierre.localeCompare(b.cierre));
  const cerradas = empezadas.filter(cerrada);
  const inicio = {};
  for (const uid in tot) inicio[uid] = desdeEnLiga(uid, liga);
  const desde = `Cuentan las jornadas de ${comps.map(c => COMP(c).nombre).join(", ")} que cierran desde que se creó la liga (${new Date(liga.creado).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}).`;
  for (const j of empezadas){
    let best = -1; const ls = {};
    for (const uid in tot){
      const l = linea(uid, j, inicio[uid]); ls[uid] = l;
      if (!l.jugado) continue;
      const r = tot[uid]; if (cerrada(j)) r.jug++; r.t += l.t; r.ex += l.ex; r.sg += l.sg;
      r.por[j.competicion] = (r.por[j.competicion] || 0) + l.t;
      if (l.hay) best = Math.max(best, l.t);
    }
    if (terminada(j) && best >= 0) for (const uid in tot) if (ls[uid].jugado && ls[uid].t === best) tot[uid].wins++;
  }
  const ultima = cerradas[cerradas.length - 1];
  if (ultima) for (const uid in tot){ const l = linea(uid, ultima, inicio[uid]); if (l.jugado) tot[uid].ult = l.t; }
  const lista = Object.values(tot).sort((a, b) => b.t - a.t || b.ex - a.ex || b.wins - a.wins || nombre(a.uid).localeCompare(nombre(b.uid)));
  let prev = null, pos = 0;
  const etiqueta = j => (varias ? COMP(j.competicion).corto + " " : "") + chipTxt(j);
  return h("section", {}, selectorLiga(),
    varias ? h("div", { class: "ctags", style: "margin:-4px 0 10px" }, comps.map(c => h("span", {}, logo(c), COMP(c).corto))) : null,
    h("div", { class: "rank" }, lista.map((r, i) => {
      if (!prev || r.t !== prev.t || r.ex !== prev.ex) pos = i + 1; prev = r;
      const sub = [`${r.ex} ${r.ex === 1 ? "exacto" : "exactos"}`, `${r.sg} ${r.sg === 1 ? "signo" : "signos"}`, `${r.jug} ${r.jug === 1 ? "jornada" : "jornadas"}`];
      if (r.wins) sub.push(`${r.wins} ${r.wins === 1 ? "victoria" : "victorias"}`);
      if (r.ult != null) sub.push(`${etiqueta(ultima)}: +${r.ult}`);
      // Entró con la liga empezada: se ve desde cuándo le cuenta
      if (cerradas.some(j => new Date(j.cierre).getTime() < inicio[r.uid]))
        sub.push("cuenta desde el " + new Date(inicio[r.uid]).toLocaleDateString("es-ES", { day: "numeric", month: "short" }));
      if (varias && Object.keys(r.por).length) sub.push(comps.filter(c => r.por[c] != null).map(c => `${COMP(c).corto} ${r.por[c]}`).join(" / "));
      return h("div", { class: "rk" + (pos === 1 && r.t > 0 ? " lead" : "") + (r.uid === S.user.id ? " mine" : "") },
        h("div", { class: "pos", text: String(pos) }),
        h("div", { style: "min-width:0" }, h("div", { class: "nm", text: nombre(r.uid) }), h("div", { class: "sub", text: sub.join(" · ") })),
        h("div", { class: "big" }, String(r.t), h("small", { text: "puntos" })));
    })),
    h("p", { class: "note" }, desde + " Quien entra más tarde empieza de cero. Desempate: más resultados exactos. Ganar una jornada cuenta cuando han acabado todos sus partidos."),
    h("p", { class: "note" }, "Champions: en las eliminatorias cuenta el resultado a los 90 minutos, sin prórroga ni penaltis."));
}

/* ----- ligas ----- */
const resetState = { uid: null, pin: "" };
function enlaceInvitacion(l){ return location.origin + location.pathname + "?unirse=" + l.codigo; }
async function copiar(texto, key){
  try { await navigator.clipboard.writeText(texto); flash(key, "ok", "Enlace copiado."); }
  catch(e){ flash(key, "err", "No se ha podido copiar. Comparte el código: " + texto.split("=").pop()); }
}
/* Lista de jugadores de una liga. Si tú eres el organizador (dueño de la
   liga), cada jugador trae un botón para cambiarle el PIN si lo olvida. */
function miembrosLista(l){
  const uids = miembrosDe(l);
  if (l.owner !== S.user.id)
    return h("div", { class: "who" }, uids.map(uid => h("span", { text: nombre(uid) })));
  return h("div", { class: "who-admin" }, uids.map(uid => {
    const yo = uid === S.user.id;
    const abierto = resetState.uid === uid;
    const fila = h("div", { class: "miembro" },
      h("span", { class: "nm", text: nombre(uid) + (yo ? " · tú" : "") }),
      yo || abierto ? null
        : h("button", { class: "btn ghost small", onclick: () => { resetState.uid = uid; resetState.pin = ""; render(); } }, "Resetear PIN"));
    if (abierto)
      fila.append(h("form", { class: "reset-form", onsubmit: e => { e.preventDefault(); resetearPin(uid); } },
        h("input", { type: "text", inputmode: "numeric", maxlength: "6", placeholder: "PIN nuevo (4-6 cifras)",
          "aria-label": "PIN nuevo para " + nombre(uid), oninput: e => { resetState.pin = e.target.value; } }),
        h("button", { class: "btn small", type: "submit" }, "Guardar"),
        h("button", { class: "btn ghost small", type: "button", onclick: () => { resetState.uid = null; render(); } }, "Cancelar")));
    const aviso = msgEl("reset_" + uid);
    if (aviso) fila.append(aviso);
    return fila;
  }));
}
async function resetearPin(uid){
  const key = "reset_" + uid;
  const pin = (resetState.pin || "").trim();
  if (!pinValido(pin)) return flash(key, "err", "El PIN tiene que ser de 4 a 6 cifras.");
  const { error } = await sb.rpc("resetear_pin", { p_user: uid, p_pin: pin });
  if (error) return flash(key, "err", "No se ha podido cambiar el PIN. Recarga y prueba otra vez.");
  resetState.uid = null; resetState.pin = "";
  flash(key, "ok", `PIN de ${nombre(uid)} cambiado a ${pin}. Pásaselo para que entre; luego puede ponerse el suyo.`);
}

function vistaLigas(){
  const out = h("section", {});
  for (const l of S.ligas){
    const n = miembrosDe(l).length;
    const key = "liga_" + l.id;
    const texto = `Únete a mi quiniela "${l.nombre}": ${enlaceInvitacion(l)}`;
    out.append(h("div", { class: "card liga-card" },
      h("h3", { text: l.nombre }),
      h("div", { class: "ctags" }, compsDeLiga(l).map(c => h("span", {}, logo(c), COMP(c).corto))),
      h("div", { class: "note", text: `${n} ${n === 1 ? "jugador" : "jugadores"} · código` }),
      h("div", { class: "code", text: l.codigo }),
      miembrosLista(l),
      h("div", { class: "acts" },
        h("a", { class: "btn small", href: "https://wa.me/?text=" + encodeURIComponent(texto), target: "_blank", rel: "noopener", style: "text-decoration:none" }, "Invitar por WhatsApp"),
        h("button", { class: "btn ghost small", onclick: () => copiar(enlaceInvitacion(l), key) }, "Copiar enlace"),
        h("button", { class: "btn ghost small", onclick: () => salirLiga(l) }, S.msg["salir_" + l.id] ? "¿Seguro?" : "Salir")),
      msgEl(key)));
  }
  let codigo = "";
  if (!nuevaLiga.comps) nuevaLiga.comps = new Set(["PD"]);
  out.append(h("form", { class: "card", onsubmit: e => { e.preventDefault(); crearLiga(nuevaLiga.nombre, [...nuevaLiga.comps]); } },
    h("h3", { text: "Crear una liga" }),
    h("div", { class: "field" },
      h("input", { type: "text", maxlength: "40", placeholder: "Nombre de la liga", "aria-label": "Nombre de la liga",
        value: nuevaLiga.nombre, oninput: e => { nuevaLiga.nombre = e.target.value; } })),
    h("span", { class: "lbl", text: "¿Qué competiciones juega?" }),
    h("div", { class: "checks" }, S.competiciones.map(c => h("label", { class: "check" },
      h("input", { type: "checkbox", checked: nuevaLiga.comps.has(c.codigo),
        onchange: e => { e.target.checked ? nuevaLiga.comps.add(c.codigo) : nuevaLiga.comps.delete(c.codigo); } }),
      logo(c.codigo), c.nombre))),
    h("p", { class: "note", style: "margin:8px 0 0", text: "La clasificación de la liga suma los puntos de todas las que marques." }),
    h("button", { class: "btn small", style: "margin-top:10px", type: "submit" }, "Crear liga"),
    msgEl("crear")));
  out.append(h("form", { class: "card", onsubmit: e => { e.preventDefault(); unirse(codigo); } },
    h("h3", { text: "Unirme con un código" }),
    h("div", { class: "field" },
      h("input", { type: "text", maxlength: "6", placeholder: "ABC123", style: "text-transform:uppercase", "aria-label": "Código de liga", oninput: e => { codigo = e.target.value; } }),
      h("button", { class: "btn small", type: "submit" }, "Unirme")),
    msgEl("unirse")));
  out.append(h("p", { class: "note" }, "Tus pronósticos son los mismos en todas tus ligas: los rellenas una vez y cada liga suma los de sus competiciones."));
  out.append(avisosCard());
  out.append(cuentaCard());
  return out;
}
const nuevaLiga = { nombre: "", comps: null };
async function crearLiga(n, comps){
  n = (n || "").trim();
  if (!n) return flash("crear", "err", "Ponle un nombre a la liga.");
  if (!comps.length) return flash("crear", "err", "Marca al menos una competición.");
  const { data, error } = await sb.rpc("crear_liga", { p_nombre: n, p_competiciones: comps });
  if (error) return flash("crear", "err", "No se ha podido crear la liga.");
  nuevaLiga.nombre = ""; nuevaLiga.comps = null;
  S.liga = data.id; store.set("liga", S.liga);
  await recargar();
  flash("liga_" + data.id, "ok", "Liga creada. Invita a tus amigos.");
}
async function unirse(codigo, silencioso){
  codigo = (codigo || "").trim().toUpperCase();
  if (!codigo) return flash("unirse", "err", "Escribe el código de la liga.");
  const { data, error } = await sb.rpc("unirse_liga", { p_codigo: codigo });
  if (error){ if (!silencioso) flash("unirse", "err", "No existe ninguna liga con ese código."); return false; }
  S.liga = data.id; store.set("liga", S.liga);
  await recargar();
  flash("liga_" + data.id, "ok", `Ya estás en "${data.nombre}".`);
  return true;
}
async function salirLiga(l){
  const k = "salir_" + l.id;
  if (!S.msg[k]){ S.msg[k] = { k: "err", t: "" }; render(); setTimeout(() => { S.msg[k] = null; render(); }, 4000); return; }
  S.msg[k] = null;
  const { error } = await sb.from("miembros").delete().eq("liga_id", l.id).eq("user_id", S.user.id);
  if (error) return flash("liga_" + l.id, "err", "No se ha podido salir.");
  await recargar();
}

/* ---------- arranque ---------- */
/* Si Supabase no contesta (bloqueos de LaLiga, sin cobertura…), no se queda esperando para siempre */
function conTiempo(p, ms){
  return Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("sin respuesta")), ms))]);
}
async function recargar(suave){
  try { await conTiempo(cargar(), 20000); S.error = null; S.sinConexion = false; }
  catch(e){ console.error(e); if (!suave) S.error = "No se han podido cargar los datos. Revisa la conexión: en días de partido de LaLiga algunas operadoras bloquean webs como esta."; }
  render(suave);
}
async function arrancar(){
  S.loading = true; render();
  await recargar();
  // Jugador recién creado: su perfil se crea solo con el apodo que eligió
  if (!S.error && !S.perfil && S.user.user_metadata && S.user.user_metadata.alias){
    await sb.from("perfiles").upsert({ id: S.user.id, alias: S.user.user_metadata.alias });
    await recargar();
  }
  S.loading = false;
  comprobarAvisos();
  const pendiente = store.get("unirse");
  if (pendiente && S.perfil && !S.error){
    store.set("unirse", null);
    const ya = S.ligas.find(l => l.codigo === pendiente);
    if (ya){ S.liga = ya.id; } else if (await unirse(pendiente, true)) { S.tab = "ligas"; }
  }
  render();
}
async function salir(){
  // Este móvil deja de recibir los avisos del jugador que sale
  if (AV.estado === "si") await quitarAvisos(true);
  await sb.auth.signOut();
  S.user = null; S.perfil = null; S.login = { modo: "entrar" };
  S.draft = {};   // el siguiente jugador de este móvil no ve lo que escribió este
  render();
}

async function boot(){
  if (!sb){ S.loading = false; render(); return; }
  const qs = new URLSearchParams(location.search);
  const cod = qs.get("unirse");
  if (cod) store.set("unirse", cod.trim().toUpperCase());
  let data;
  try { ({ data } = await conTiempo(sb.auth.getSession(), 20000)); }
  catch(e){ console.error(e); S.sinConexion = true; S.loading = false; render(); return; }
  if (cod || location.hash.includes("access_token")) history.replaceState(null, "", location.pathname);
  S.user = data.session ? data.session.user : null;
  sb.auth.onAuthStateChange((_ev, session) => {
    const u = session ? session.user : null;
    if ((u && u.id) === (S.user && S.user.id)) return;
    S.user = u;
    if (u) arrancar(); else { S.perfil = null; render(); }
  });
  if (S.user) await arrancar();
  else { S.loading = false; render(); }
}

/* Relojes y refresco: cuenta atrás cada 20 s; datos cada 2 min (cada 45 s si hay partidos en juego) */
let ultimaCarga = ahora(), abiertasAntes = null;
setInterval(() => {
  document.querySelectorAll("[data-falta]").forEach(el => { el.textContent = falta(el.dataset.falta); });
  if (!S.user || !S.perfil || document.hidden) return;
  const abiertas = S.jornadas.filter(j => !cerrada(j))
    .map(j => j.id + ":" + partidosDe(j).filter(p => !cerradoP(p, j)).length).join(",");
  const vivo = S.partidos.some(p => EN_JUEGO.has(p.estado));
  if (abiertasAntes !== null && abiertas !== abiertasAntes){ ultimaCarga = ahora(); recargar(true); }
  else if (ahora() - ultimaCarga > (vivo ? 45e3 : 120e3)){ ultimaCarga = ahora(); recargar(true); }
  abiertasAntes = abiertas;
}, 20000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && S.user && S.perfil && ahora() - ultimaCarga > 30e3){ ultimaCarga = ahora(); recargar(true); }
});

boot();
