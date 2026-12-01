"""
Folia · API de ejemplo con FastAPI + SQLite.

Si usas Supabase, no necesitas este servidor: la función supabase/functions/servicios ofrece la IA, el portal de
autofacturación y los mapas con tus mismos usuarios (docs/servicios-supabase.md). Este ejemplo es para quien prefiera
su propio servidor en lugar de Supabase.

Implementa exactamente lo que espera el adaptador 'api' de src/storage.js:
  POST /auth/signup  {email, password, nombre} -> {token}
  POST /auth/login   {email, password}         -> {token}
  POST /auth/logout                            -> 204
  GET  /auth/me                                -> {email, nombre}
  GET    /docs/{id}                -> {data} | 404
  PUT    /docs/{id}  {acct, coll, data}
  DELETE /docs/{id}
  GET    /docs?acct=&coll=         -> [{data}, ...]
  POST   /ia/chat  {messages, contexto}  -> {respuesta}   (asistente de ayuda; requiere ANTHROPIC_API_KEY)
  POST   /ia/borrador {texto}            -> {cliente, conceptos, metodoPago, formaPago, nota}
  GET|PUT /portal                        -> {codigo, nombre}   (portal de autofacturación del usuario)
  GET    /portal/solicitudes             -> [solicitud, ...]
  DELETE /portal/solicitudes/{id}
  POST   /ia/mercancias {items} | {pdf, nombre} -> {mercancias: [...], nota}   (Carta Porte: lee la factura y estima pesos)
  POST   /mapas/ruta {puntos: [{calle, colonia, cp, municipio, estado, texto}]} -> {tramos_km, total_km, fuente}
         Usa Google Routes API si existe GOOGLE_MAPS_API_KEY; si no, OpenStreetMap (Nominatim + OSRM).
  Públicos (sin sesión, para autofactura.html):
  GET    /portal/{codigo}                -> {nombre}
  POST   /portal/{codigo}/solicitudes    {ticket, total, rfc, nombre, regimen, cp, uso, email, forma}

Ejecutar:
  pip install -r requirements.txt
  ANTHROPIC_API_KEY=sk-ant-... FOLIA_ORIGINS="https://tu-usuario.github.io,http://localhost:8000" uvicorn main:app --reload --port 8080

Para producción cambia SQLite por PostgreSQL y sirve la API detrás de HTTPS.
"""
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
import urllib.parse
import urllib.request
from contextlib import contextmanager
from typing import Literal, Optional

import anthropic

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field

DB_PATH = os.environ.get("FOLIA_DB", "folia.db")
SESSION_DAYS = int(os.environ.get("FOLIA_SESSION_DAYS", "30"))
IA_MODEL = os.environ.get("FOLIA_IA_MODEL", "claude-opus-5-5")
ORIGINS = [o.strip() for o in os.environ.get("FOLIA_ORIGINS", "http://localhost:8000").split(",") if o.strip()]

app = FastAPI(title="Folia API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["*"], allow_headers=["*"])


@contextmanager
def db():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    try:
        yield con
        con.commit()
    finally:
        con.close()


with db() as c:
    c.executescript(
        """
        create table if not exists users (id integer primary key, email text unique not null, nombre text, salt text not null, hash text not null, created real);
        create table if not exists sessions (token text primary key, user_id integer not null, expires real not null);
        create table if not exists docs (user_id integer not null, id text not null, acct text not null default '', coll text not null default '',
                                         data text not null, updated real, primary key (user_id, id));
        create index if not exists docs_ac on docs (user_id, acct, coll);
        create table if not exists portales (user_id integer primary key, codigo text unique not null, nombre text not null);
        create table if not exists solicitudes (id text primary key, user_id integer not null, data text not null, creada real not null);
        create index if not exists solicitudes_u on solicitudes (user_id, creada);
        """
    )


def pw_hash(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 310_000).hex()


def new_session(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    with db() as c:
        c.execute("insert into sessions values (?,?,?)", (token, user_id, time.time() + SESSION_DAYS * 86400))
    return token


def current_user(authorization: str = Header(default="")) -> int:
    token = authorization.removeprefix("Bearer ").strip()
    with db() as c:
        row = c.execute("select user_id, expires from sessions where token = ?", (token,)).fetchone()
    if not row or row["expires"] < time.time():
        raise HTTPException(401, "Tu sesión expiró. Vuelve a iniciar sesión.")
    return row["user_id"]


class Signup(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    nombre: str = ""


class Login(BaseModel):
    email: EmailStr
    password: str


class Doc(BaseModel):
    acct: str = ""
    coll: str = ""
    data: dict


@app.post("/auth/signup")
def signup(body: Signup):
    salt = secrets.token_hex(16)
    try:
        with db() as c:
            cur = c.execute("insert into users (email, nombre, salt, hash, created) values (?,?,?,?,?)",
                            (body.email.lower(), body.nombre, salt, pw_hash(body.password, salt), time.time()))
            uid = cur.lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Ya existe una cuenta con ese correo. Inicia sesión.")
    return {"token": new_session(uid)}


@app.post("/auth/login")
def login(body: Login):
    with db() as c:
        u = c.execute("select * from users where email = ?", (body.email.lower(),)).fetchone()
    if not u or not hmac.compare_digest(u["hash"], pw_hash(body.password, u["salt"])):
        raise HTTPException(401, "Correo o contraseña incorrectos.")
    return {"token": new_session(u["id"])}


@app.post("/auth/logout", status_code=204)
def logout(authorization: str = Header(default="")):
    with db() as c:
        c.execute("delete from sessions where token = ?", (authorization.removeprefix("Bearer ").strip(),))
    return Response(status_code=204)


@app.get("/auth/me")
def me(uid: int = Depends(current_user)):
    with db() as c:
        u = c.execute("select email, nombre from users where id = ?", (uid,)).fetchone()
    return {"email": u["email"], "nombre": u["nombre"]}


@app.get("/docs/{doc_id}")
def get_doc(doc_id: str, uid: int = Depends(current_user)):
    with db() as c:
        row = c.execute("select data from docs where user_id = ? and id = ?", (uid, doc_id)).fetchone()
    if not row:
        raise HTTPException(404, "No existe")
    return {"data": json.loads(row["data"])}


@app.put("/docs/{doc_id}", status_code=204)
def put_doc(doc_id: str, body: Doc, uid: int = Depends(current_user)):
    with db() as c:
        c.execute(
            "insert into docs (user_id, id, acct, coll, data, updated) values (?,?,?,?,?,?) "
            "on conflict(user_id, id) do update set acct = excluded.acct, coll = excluded.coll, data = excluded.data, updated = excluded.updated",
            (uid, doc_id, body.acct, body.coll, json.dumps(body.data, ensure_ascii=False), time.time()),
        )
    return Response(status_code=204)


@app.delete("/docs/{doc_id}", status_code=204)
def del_doc(doc_id: str, uid: int = Depends(current_user)):
    with db() as c:
        c.execute("delete from docs where user_id = ? and id = ?", (uid, doc_id))
    return Response(status_code=204)


@app.get("/docs")
def list_docs(acct: str, coll: str, uid: int = Depends(current_user)):
    with db() as c:
        rows = c.execute("select data from docs where user_id = ? and acct = ? and coll = ? order by id", (uid, acct, coll)).fetchall()
    return [{"data": json.loads(r["data"])} for r in rows]


# ------------------------------------------------------------------
# Asistente de ayuda (src/ayuda.js). La clave de Anthropic vive solo en el
# servidor; el navegador nunca la ve. Solo usuarios con sesión pueden usarlo.
# ------------------------------------------------------------------
IA_INSTRUCCIONES = """Eres el asistente de ayuda de Folia, un programa mexicano de facturación electrónica CFDI 4.0 \
(ingreso, egreso, traslado, Carta Porte 3.1, complemento de pagos 2.0 y retenciones 2.0).
Responde en español de México, en lenguaje sencillo para alguien que no es contador, en pocas líneas \
(máximo unas 120 palabras salvo que pidan detalle). Usa listas cortas cuando haya pasos.
Cuando la pregunta sea sobre cómo hacer algo en el programa, indica dónde: el menú tiene Inicio, Nueva factura, \
Cobros (complemento de pago), Comprobantes, Clientes, Productos y "Más opciones" (Carta Porte, Retenciones, \
Series y folios, Recurrentes, Autofacturación, Facturación masiva, Flota y rutas, Guía, Perfil fiscal). \
Funciones útiles: en Inicio "Crear una factura escribiéndola" y "Cobros vencidos"; en cada comprobante \
"Enviar al cliente", "Recordar cobro", "Hacer recurrente" y "Duplicar".
Si algo depende de la situación fiscal particular, dilo y sugiere confirmarlo con su contador. \
No inventes claves ni reglas del SAT: si no estás seguro, dilo.
El mensaje del sistema puede incluir el contexto de la pantalla del usuario en JSON; úsalo solo como referencia."""

_ia_client = None


def ia_client() -> anthropic.Anthropic:
    global _ia_client
    if _ia_client is None:
        _ia_client = anthropic.Anthropic()  # lee ANTHROPIC_API_KEY
    return _ia_client


class Turno(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class Chat(BaseModel):
    messages: list[Turno] = Field(min_length=1, max_length=20)
    contexto: dict = {}


@app.post("/ia/chat")
def ia_chat(body: Chat, uid: int = Depends(current_user)):
    msgs = [m.model_dump() for m in body.messages if m.content.strip()]
    if not msgs or msgs[-1]["role"] != "user":
        raise HTTPException(400, "Falta la pregunta.")
    system = IA_INSTRUCCIONES + "\n\nContexto de la pantalla (JSON): " + json.dumps(body.contexto, ensure_ascii=False)[:4000]
    try:
        resp = ia_client().beta.messages.create(
            model=IA_MODEL,
            max_tokens=16000,
            system=system,
            output_config={"effort": "low"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=msgs,
        )
    except anthropic.AuthenticationError:
        raise HTTPException(503, "El asistente no está configurado (revisa ANTHROPIC_API_KEY en el servidor).")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Hay muchas preguntas seguidas. Espera unos segundos e inténtalo de nuevo.")
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"El asistente no respondió ({e.status_code}). Inténtalo de nuevo.")
    except anthropic.APIConnectionError:
        raise HTTPException(503, "No se pudo conectar con el asistente. Inténtalo de nuevo.")
    if resp.stop_reason == "refusal":
        return {"respuesta": "No puedo ayudarte con esa pregunta. Intenta reformularla o consulta a tu contador."}
    texto = "".join(b.text for b in resp.content if b.type == "text").strip()
    return {"respuesta": texto or "No obtuve respuesta. Inténtalo de nuevo."}


BORRADOR_ESQUEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["cliente", "conceptos", "metodoPago", "formaPago", "nota"],
    "properties": {
        "cliente": {"type": "string", "description": "Nombre o RFC del cliente tal como lo escribió la persona; vacío si no lo dijo"},
        "conceptos": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["descripcion", "cantidad", "precioUnitario"],
                "properties": {
                    "descripcion": {"type": "string"},
                    "cantidad": {"type": "number"},
                    "precioUnitario": {"type": "number", "description": "Precio por unidad sin IVA; 0 si no lo dijo"},
                },
            },
        },
        "metodoPago": {"type": "string", "enum": ["PUE", "PPD", ""]},
        "formaPago": {"type": "string", "description": "Clave c_FormaPago de dos dígitos (01 efectivo, 03 transferencia, 04 tarjeta de crédito, 28 tarjeta de débito, 99 por definir) o vacío"},
        "nota": {"type": "string", "description": "Aclaración breve si algo no quedó claro; vacío si todo está claro"},
    },
}
BORRADOR_INSTRUCCIONES = (
    "Convierte la descripción de una factura mexicana (CFDI 4.0) en datos estructurados. "
    'Si el precio incluye IVA ("con IVA", "IVA incluido"), divídelo entre 1.16. '
    '"A crédito", "me paga después" o "en parcialidades" es PPD con forma 99; "ya me pagó" o "de contado" es PUE. '
    "No inventes datos que no estén en el texto. La nota va en español de México."
)


class Borrador(BaseModel):
    texto: str = Field(min_length=3, max_length=2000)


@app.post("/ia/borrador")
def ia_borrador(body: Borrador, uid: int = Depends(current_user)):
    try:
        resp = ia_client().beta.messages.create(
            model=IA_MODEL,
            max_tokens=16000,
            system=BORRADOR_INSTRUCCIONES,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": BORRADOR_ESQUEMA}},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": body.texto}],
        )
    except anthropic.AuthenticationError:
        raise HTTPException(503, "El asistente no está configurado (revisa ANTHROPIC_API_KEY en el servidor).")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Hay muchas solicitudes seguidas. Espera unos segundos e inténtalo de nuevo.")
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"El asistente no respondió ({e.status_code}). Inténtalo de nuevo.")
    except anthropic.APIConnectionError:
        raise HTTPException(503, "No se pudo conectar con el asistente. Inténtalo de nuevo.")
    if resp.stop_reason == "refusal":
        raise HTTPException(422, "No se pudo interpretar ese texto. Escríbelo de otra forma.")
    if resp.stop_reason == "max_tokens":
        raise HTTPException(422, "El texto es demasiado largo. Divide la factura en partes más cortas.")
    texto = next((b.text for b in resp.content if b.type == "text"), "")
    try:
        return json.loads(texto)
    except json.JSONDecodeError:
        raise HTTPException(502, "El asistente devolvió una respuesta incompleta. Inténtalo de nuevo.")


# ------------------------------------------------------------------
# Portal de autofacturación: tus clientes envían sus datos desde
# autofactura.html y tú emites desde la vista "Autofacturación".
# ------------------------------------------------------------------
MAX_PENDIENTES = 500


class Portal(BaseModel):
    nombre: str = Field(min_length=1, max_length=254)


class Solicitud(BaseModel):
    ticket: str = Field(min_length=1, max_length=40)
    total: float = Field(gt=0, le=1_000_000_000)
    rfc: str = Field(pattern=r"^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$")
    nombre: str = Field(min_length=1, max_length=254)
    regimen: str = Field(pattern=r"^\d{3}$")
    cp: str = Field(pattern=r"^\d{5}$")
    uso: str = Field(pattern=r"^[A-Z]\d{2}$|^CP01$|^CN01$")
    email: Optional[EmailStr] = None
    forma: Optional[str] = Field(default=None, pattern=r"^\d{2}$")
    fecha: Optional[str] = Field(default=None, max_length=10)


def portal_de(uid: int):
    with db() as c:
        return c.execute("select codigo, nombre from portales where user_id = ?", (uid,)).fetchone()


@app.get("/portal")
def get_portal(uid: int = Depends(current_user)):
    p = portal_de(uid)
    return {"codigo": p["codigo"], "nombre": p["nombre"]} if p else {}


@app.put("/portal")
def put_portal(body: Portal, uid: int = Depends(current_user)):
    p = portal_de(uid)
    codigo = p["codigo"] if p else secrets.token_urlsafe(8)
    with db() as c:
        c.execute("insert into portales values (?,?,?) on conflict(user_id) do update set nombre = excluded.nombre", (uid, codigo, body.nombre.strip()))
    return {"codigo": codigo, "nombre": body.nombre.strip()}


@app.get("/portal/solicitudes")
def list_solicitudes(uid: int = Depends(current_user)):
    with db() as c:
        rows = c.execute("select id, data, creada from solicitudes where user_id = ? order by creada desc", (uid,)).fetchall()
    return [dict(json.loads(r["data"]), id=r["id"], creada=time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(r["creada"]))) for r in rows]


@app.delete("/portal/solicitudes/{sol_id}", status_code=204)
def del_solicitud(sol_id: str, uid: int = Depends(current_user)):
    with db() as c:
        c.execute("delete from solicitudes where user_id = ? and id = ?", (uid, sol_id))
    return Response(status_code=204)


@app.get("/portal/{codigo}")
def info_portal(codigo: str):
    with db() as c:
        p = c.execute("select nombre from portales where codigo = ?", (codigo,)).fetchone()
    if not p:
        raise HTTPException(404, "Este enlace de facturación no existe o ya no está activo.")
    return {"nombre": p["nombre"]}


@app.post("/portal/{codigo}/solicitudes", status_code=201)
def crear_solicitud(codigo: str, body: Solicitud):
    with db() as c:
        p = c.execute("select user_id from portales where codigo = ?", (codigo,)).fetchone()
        if not p:
            raise HTTPException(404, "Este enlace de facturación no existe o ya no está activo.")
        n = c.execute("select count(*) from solicitudes where user_id = ?", (p["user_id"],)).fetchone()[0]
        if n >= MAX_PENDIENTES:
            raise HTTPException(429, "El negocio tiene muchas solicitudes pendientes. Inténtalo más tarde.")
        dup = c.execute("select 1 from solicitudes where user_id = ? and json_extract(data, '$.ticket') = ?", (p["user_id"], body.ticket.strip())).fetchone()
        if dup:
            raise HTTPException(409, "Ya recibimos una solicitud para ese ticket.")
        data = body.model_dump()
        data["ticket"] = body.ticket.strip()
        data["nombre"] = body.nombre.strip().upper()
        c.execute("insert into solicitudes values (?,?,?,?)", (secrets.token_urlsafe(12), p["user_id"], json.dumps(data, ensure_ascii=False), time.time()))
    return {"ok": True}


# ------------------------------------------------------------------
# Carta Porte: mercancías desde la factura y peso estimado con IA
# ------------------------------------------------------------------
MERC_ESQUEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["mercancias", "nota"],
    "properties": {
        "mercancias": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["clave", "descripcion", "cantidad", "claveUnidad", "valorMXN", "pesoKg", "supuesto"],
                "properties": {
                    "clave": {"type": "string", "description": "ClaveProdServ de 8 dígitos tal como aparece en la factura"},
                    "descripcion": {"type": "string"},
                    "cantidad": {"type": "number"},
                    "claveUnidad": {"type": "string", "description": "Clave c_ClaveUnidad (H87, KGM, XBX…)"},
                    "valorMXN": {"type": "number", "description": "Importe del concepto en pesos; 0 si no aparece"},
                    "pesoKg": {"type": "number", "description": "Peso bruto total estimado en kg de toda la cantidad; 0 si no es posible"},
                    "supuesto": {"type": "string", "description": "Criterio breve usado para estimar el peso"},
                },
            },
        },
        "nota": {"type": "string", "description": "Aviso breve para el usuario; vacío si no hay"},
    },
}
MERC_INSTRUCCIONES = (
    "Eres un experto en logística de autotransporte en México y en facturas CFDI. "
    "Si recibes un documento, extrae cada concepto de la factura (clave SAT, descripción, cantidad, clave de unidad e importe en pesos; "
    "si la factura está en otra moneda, convierte con su tipo de cambio). Si recibes una lista, respeta exactamente su orden y datos. "
    "Para cada mercancía estima el PESO BRUTO TOTAL en kilogramos de la cantidad indicada, incluido el empaque típico; "
    "si la unidad ya es de peso, conviértela. Explica el criterio en 'supuesto' con pocas palabras. "
    "Si no hay forma razonable de estimarlo, pon 0 y dilo. No inventes conceptos que no estén en la factura. Responde en español de México."
)


class MercItem(BaseModel):
    clave: str = Field(default="", max_length=8)
    descripcion: str = Field(default="", max_length=1000)
    cantidad: float = 0
    claveUnidad: str = Field(default="", max_length=3)


class MercPeticion(BaseModel):
    items: Optional[list[MercItem]] = Field(default=None, max_length=200)
    pdf: Optional[str] = Field(default=None, max_length=28_000_000)
    nombre: str = Field(default="factura.pdf", max_length=200)


@app.post("/ia/mercancias")
def ia_mercancias(body: MercPeticion, uid: int = Depends(current_user)):
    if body.pdf:
        contenido = [
            {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": body.pdf}},
            {"type": "text", "text": f"Factura de la mercancía ({body.nombre}). Extrae los conceptos y estima el peso de cada uno."},
        ]
    elif body.items:
        contenido = "Mercancías (en este orden):\n" + json.dumps([i.model_dump() for i in body.items], ensure_ascii=False)
    else:
        raise HTTPException(400, "Envía la lista de mercancías o el PDF de la factura.")
    try:
        resp = ia_client().beta.messages.create(
            model=IA_MODEL,
            max_tokens=16000,
            system=MERC_INSTRUCCIONES,
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": MERC_ESQUEMA}},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": contenido}],
        )
    except anthropic.AuthenticationError:
        raise HTTPException(503, "El asistente no está configurado (revisa ANTHROPIC_API_KEY en el servidor).")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Hay muchas solicitudes seguidas. Espera unos segundos e inténtalo de nuevo.")
    except anthropic.BadRequestError as e:
        raise HTTPException(422, f"No se pudo leer el archivo ({e.status_code}). Revisa que sea un PDF válido de menos de 100 páginas.")
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"El asistente no respondió ({e.status_code}). Inténtalo de nuevo.")
    except anthropic.APIConnectionError:
        raise HTTPException(503, "No se pudo conectar con el asistente. Inténtalo de nuevo.")
    if resp.stop_reason == "refusal":
        raise HTTPException(422, "No se pudo procesar esta factura.")
    if resp.stop_reason == "max_tokens":
        raise HTTPException(422, "La factura tiene demasiados conceptos para leerla de una vez. Usa el XML o divídela.")
    texto = next((b.text for b in resp.content if b.type == "text"), "")
    try:
        return json.loads(texto)
    except json.JSONDecodeError:
        raise HTTPException(502, "El asistente devolvió una respuesta incompleta. Inténtalo de nuevo.")


# ------------------------------------------------------------------
# Carta Porte: kilómetros estimados entre ubicaciones
# ------------------------------------------------------------------
GOOGLE_MAPS_API_KEY = os.environ.get("GOOGLE_MAPS_API_KEY", "")
UA = {"User-Agent": "Folia-Facturacion/1.0 (carta porte; uso moderado)"}
_geo_cache: dict = {}


class Punto(BaseModel):
    texto: str = Field(max_length=400)
    calle: str = Field(default="", max_length=200)
    colonia: str = Field(default="", max_length=200)
    cp: str = Field(default="", max_length=5)
    municipio: str = Field(default="", max_length=150)
    estado: str = Field(default="", max_length=100)


class Ruta(BaseModel):
    puntos: list[Punto] = Field(min_length=2, max_length=25)


def _http_json(url: str, data: Optional[dict] = None, headers: Optional[dict] = None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None, headers=dict(UA, **(headers or {})))
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def _ruta_google(puntos: list[Punto]) -> list[float]:
    wp = [{"address": p.texto} for p in puntos]
    body = {"origin": wp[0], "destination": wp[-1], "intermediates": wp[1:-1], "travelMode": "DRIVE", "units": "METRIC", "regionCode": "mx"}
    j = _http_json("https://routes.googleapis.com/directions/v2:computeRoutes", body,
                   {"Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY, "X-Goog-FieldMask": "routes.legs.distanceMeters"})
    legs = (j.get("routes") or [{}])[0].get("legs") or []
    if len(legs) != len(puntos) - 1:
        raise HTTPException(422, "Google Maps no encontró una ruta entre las ubicaciones.")
    return [leg.get("distanceMeters", 0) / 1000 for leg in legs]


def _ubicar_osm(p: Punto):
    clave = (p.calle, p.cp, p.municipio, p.estado)
    if clave in _geo_cache:
        return _geo_cache[clave]
    intentos = []
    if p.calle and p.municipio:
        intentos.append({"street": p.calle, "city": p.municipio, "state": p.estado, "postalcode": p.cp})
    if p.cp:
        intentos.append({"postalcode": p.cp, "state": p.estado})
    if p.municipio:
        intentos.append({"q": f"{p.colonia + ', ' if p.colonia else ''}{p.municipio}, {p.estado}, México"})
    for q in intentos:
        res = _http_json("https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(dict(q, format="jsonv2", limit=1, countrycodes="mx")))
        time.sleep(1.1)  # política de uso de Nominatim: máximo 1 consulta por segundo
        if res:
            _geo_cache[clave] = (float(res[0]["lon"]), float(res[0]["lat"]))
            return _geo_cache[clave]
    raise HTTPException(422, f"No se pudo ubicar en el mapa: {p.texto}")


def _ruta_osm(puntos: list[Punto]) -> list[float]:
    coords = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in (_ubicar_osm(p) for p in puntos))
    j = _http_json(f"https://router.project-osrm.org/route/v1/driving/{coords}?overview=false")
    if j.get("code") != "Ok":
        raise HTTPException(502, "El servicio de rutas no respondió. Inténtalo en un momento.")
    return [leg["distance"] / 1000 for leg in j["routes"][0]["legs"]]


@app.post("/mapas/ruta")
def mapas_ruta(body: Ruta, uid: int = Depends(current_user)):
    try:
        if GOOGLE_MAPS_API_KEY:
            tramos, fuente = _ruta_google(body.puntos), "Google Maps (Routes API)"
        else:
            tramos, fuente = _ruta_osm(body.puntos), "OpenStreetMap (Nominatim + OSRM)"
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(502, "No se pudo consultar el servicio de mapas. Inténtalo en un momento.")
    tramos = [round(t, 2) for t in tramos]
    return {"tramos_km": tramos, "total_km": round(sum(tramos), 2), "fuente": fuente}
