"""
Avisos de El Porrazo: manda una notificación al móvil 2 h antes de que
empiece cada jornada (la hora del primer partido, que es cuando se cierra
la quiniela).

Lo lanza GitHub Actions cada 15 min (.github/workflows/avisos-pruebas.yml).
En cada pasada busca las jornadas que empiezan dentro de las próximas 2 h y
de las que aún no se ha avisado, y avisa a todos los jugadores que tienen
los avisos activados y juegan esa competición en alguna de sus ligas.
Si en la misma pasada coinciden varias jornadas, va todo en un solo aviso.
Los partidos adelantados se cierran a su hora, así que llevan su propio aviso.

Variables:
  SUPABASE_URL, SUPABASE_SERVICE_KEY   como el robot de resultados
  PRUEBA=1   no mira jornadas: manda un aviso de prueba a todos los móviles
  SOLO_LALIGA=1   base de datos sin competiciones (la web buena hasta que
                  se le pasen las migraciones 001-003): todo es LaLiga
La clave privada de los avisos (VAPID) está en la tabla ajustes_privados de
Supabase, así no hace falta otro secreto en GitHub.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from pywebpush import WebPushException, webpush

SB_URL = os.environ["SUPABASE_URL"].strip().rstrip("/")
SB_KEY = os.environ["SUPABASE_SERVICE_KEY"].strip()
PRUEBA = os.environ.get("PRUEBA", "").lower() in {"1", "si", "true"}
ANTES = timedelta(hours=float(os.environ.get("HORAS_ANTES", "2")))
WEB = os.environ.get("WEB", "https://natxodel92.github.io/Quiniela/pruebas/")
SOLO_LALIGA = os.environ.get("SOLO_LALIGA", "").lower() in {"1", "si", "true"}
MADRID = ZoneInfo("Europe/Madrid")
SIN_JUGAR = {"POSTPONED", "CANCELLED", "SUSPENDED"}


def supabase(method, path, body=None, prefer=None):
    headers = {"apikey": SB_KEY, "Content-Type": "application/json"}
    if SB_KEY.startswith("eyJ"):          # clave "service_role" clásica (JWT)
        headers["Authorization"] = f"Bearer {SB_KEY}"
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{SB_URL}/rest/v1/{path}", data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            txt = r.read().decode()
            return json.loads(txt) if txt else None
    except urllib.error.HTTPError as e:
        print(f"Error {e.code} en {method} {path}:\n{e.read().decode()[:500]}", file=sys.stderr)
        raise


def lista(valores):
    """Para filtros 'in.(...)' de Supabase"""
    return "(" + ",".join(f'"{v}"' for v in valores) + ")"


def fecha(txt):
    return datetime.fromisoformat(txt.replace("Z", "+00:00"))


def hora(dt):
    return dt.astimezone(MADRID).strftime("%H:%M")


def enviar(sub, aviso, vapid):
    """Devuelve True si ha llegado al servicio de avisos; borra los móviles que ya no existen"""
    try:
        webpush(
            subscription_info={"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
            data=json.dumps(aviso, ensure_ascii=False),
            vapid_private_key=vapid,
            vapid_claims={"sub": "https://natxodel92.github.io"},
            ttl=2 * 3600,                 # si el móvil está apagado, que no llegue tarde
            headers={"Urgency": "high"},
        )
        return True
    except WebPushException as e:
        code = e.response.status_code if e.response is not None else None
        if code in (404, 410):            # el móvil se ha desapuntado o ha borrado la web
            supabase("DELETE", "suscripciones_push?endpoint=eq." + urllib.parse.quote(sub["endpoint"], safe=""))
            print(f"  móvil caducado, lo quito ({sub['endpoint'][:40]}…)")
        else:
            print(f"  no se ha podido avisar ({code}): {e}", file=sys.stderr)
        return False


def nombre_jornada(j, comps):
    comp = comps.get(j["competicion"], j["competicion"])
    return f"{comp} · {j['nombre'] or 'Jornada ' + str(j['num'])}"


def clave(j):
    """Una jornada puede dar varios avisos: el suyo y el de cada adelantado"""
    return j["id"], fecha(j["cierre"])


def estado_quiniela(uid, j, partidos, picks):
    ps = [p for p in partidos.get(j["id"], []) if p["estado"] not in SIN_JUGAR]
    if j.get("adelantado"):               # solo los que se cierran a esa hora
        ps = [p for p in ps if fecha(p["inicio"]) == fecha(j["cierre"])]
    else:                                 # los adelantados ya se han cerrado aparte
        ps = [p for p in ps if fecha(p["inicio"]) >= fecha(j["cierre"])]
    hechos = sum(1 for p in ps if (uid, p["id"]) in picks)
    return hechos, len(ps)


def mensaje(uid, js, comps, partidos, picks):
    if len(js) == 1:
        j = js[0]
        hechos, total = estado_quiniela(uid, j, partidos, picks)
        titulo = f"⏰ {nombre_jornada(j, comps)} empieza a las {hora(fecha(j['cierre']))}"
        if j.get("adelantado"):
            titulo = f"⏰ Adelantado de {nombre_jornada(j, comps)}: empieza a las {hora(fecha(j['cierre']))}"
        if total and hechos >= total:
            cuerpo = "Ya tienes tu quiniela entregada ✅ Puedes cambiarla hasta el pitido."
        elif hechos:
            cuerpo = f"Te faltan {total - hechos} de {total} partidos. ¡Rellénala antes del pitido!"
        else:
            cuerpo = "Aún no has rellenado tu quiniela. ¡Que no se te pase!"
        return {"title": titulo, "body": cuerpo, "tag": f"{j['id']}-{j['cierre']}", "url": WEB}
    lineas = []
    for j in js:
        hechos, total = estado_quiniela(uid, j, partidos, picks)
        falta = "✅" if total and hechos >= total else f"te faltan {total - hechos}"
        lineas.append(f"{'Adelantado ' if j.get('adelantado') else ''}{nombre_jornada(j, comps)} · {hora(fecha(j['cierre']))} · {falta}")
    que = "cierres" if any(j.get("adelantado") for j in js) else "jornadas"
    return {"title": f"⏰ {len(js)} {que} en menos de 2 h", "body": "\n".join(lineas),
            "tag": "varias-" + js[0]["id"], "url": WEB}


def adelantados(campos, desde, hasta):
    """Partidos que empiezan en esa franja antes de que se cierre su jornada"""
    ps = supabase("GET", "partidos?select=jornada_id,inicio,estado"
                  f"&inicio=gt.{urllib.parse.quote(desde)}&inicio=lte.{urllib.parse.quote(hasta)}&order=inicio")
    ps = [p for p in ps if p["estado"] not in SIN_JUGAR]
    if not ps:
        return []
    de = {j["id"]: j for j in supabase("GET", f"jornadas?select={campos}&id=in.{lista({p['jornada_id'] for p in ps})}")}
    salida = {}
    for p in ps:
        j = de[p["jornada_id"]]
        if fecha(p["inicio"]) < fecha(j["cierre"]):
            a = {**j, "cierre": p["inicio"], "adelantado": True}
            salida[clave(a)] = a
    return list(salida.values())


def main():
    ajustes = {a["clave"]: a["valor"] for a in supabase("GET", "ajustes_privados?select=clave,valor")}
    vapid = ajustes.get("vapid_privada")
    if not vapid:
        sys.exit("Falta la clave vapid_privada en la tabla ajustes_privados de Supabase.")
    subs = supabase("GET", "suscripciones_push?select=endpoint,user_id,p256dh,auth")

    if PRUEBA:
        aviso = {"title": "🔔 Prueba de El Porrazo", "body": "Si ves esto, los avisos funcionan en este móvil.",
                 "tag": "prueba", "url": WEB}
        ok = sum(enviar(s, aviso, vapid) for s in subs)
        print(f"Aviso de prueba: {ok} de {len(subs)} móviles")
        return

    ahora = datetime.now(timezone.utc)
    desde, hasta = ahora.isoformat(), (ahora + ANTES).isoformat()
    campos = "id,num,cierre" if SOLO_LALIGA else "id,competicion,num,nombre,cierre"
    js = supabase("GET", f"jornadas?select={campos}"
                  f"&cierre=gt.{urllib.parse.quote(desde)}&cierre=lte.{urllib.parse.quote(hasta)}&order=cierre")
    js += adelantados(campos, desde, hasta)
    if not js:
        print("Ninguna jornada empieza en las próximas horas.")
        return
    if SOLO_LALIGA:
        for j in js:
            j.update(competicion="PD", nombre=None)
    hechos = supabase("GET", f"avisos_enviados?select=jornada_id,cierre&jornada_id=in.{lista({j['id'] for j in js})}")
    ya = {(a["jornada_id"], fecha(a["cierre"])) for a in hechos}
    nuevas = [j for j in js if clave(j) not in ya]
    if not nuevas:
        print("Ya se ha avisado de todas las jornadas próximas.")
        return

    comps = {"PD": "LaLiga"} if SOLO_LALIGA else \
        {c["codigo"]: c["corto"] for c in supabase("GET", "competiciones?select=codigo,corto")}
    usuarios = sorted({s["user_id"] for s in subs})
    partidos, picks, comps_de = {}, set(), {}
    if usuarios:
        for p in supabase("GET", f"partidos?select=id,jornada_id,inicio,estado&jornada_id=in.{lista({j['id'] for j in nuevas})}"):
            partidos.setdefault(p["jornada_id"], []).append(p)
        ids = [p["id"] for ps in partidos.values() for p in ps]
        if ids:
            for f in supabase("GET", "pronosticos?select=user_id,partido_id"
                              f"&user_id=in.{lista(usuarios)}&partido_id=in.({','.join(map(str, ids))})"):
                picks.add((f["user_id"], f["partido_id"]))
        if SOLO_LALIGA:
            comps_de = {u: {"PD"} for u in usuarios}
        else:
            ligas = {l["id"]: l["competiciones"] for l in supabase("GET", "ligas?select=id,competiciones")}
            for m in supabase("GET", f"miembros?select=liga_id,user_id&user_id=in.{lista(usuarios)}"):
                comps_de.setdefault(m["user_id"], set()).update(ligas.get(m["liga_id"], []))

    enviados = {clave(j): 0 for j in nuevas}
    for uid in usuarios:
        suyas = [j for j in nuevas if j["competicion"] in comps_de.get(uid, set())]
        if not suyas:
            continue
        aviso = mensaje(uid, suyas, comps, partidos, picks)
        for s in (s for s in subs if s["user_id"] == uid):
            if enviar(s, aviso, vapid):
                for j in suyas:
                    enviados[clave(j)] += 1
        print(f"  {aviso['title']}")

    supabase("POST", "avisos_enviados", [
        {"jornada_id": j["id"], "cierre": j["cierre"], "moviles": enviados[clave(j)]} for j in nuevas
    ], prefer="resolution=ignore-duplicates")
    for j in nuevas:
        print(f"{nombre_jornada(j, comps)} ({hora(fecha(j['cierre']))}): avisados {enviados[clave(j)]} móviles")


if __name__ == "__main__":
    main()
