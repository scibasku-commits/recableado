// MCP público de SOLO LECTURA para recableado.blog (/mcp). JSON-RPC 2.0 sobre HTTP, sin estado y sin dependencias.
// Catálogo: artículos publicados del blog (título, resumen, fecha, URL). Sin precios, sin formularios, sin datos de clientes.
import catalogo from './_catalogo-mcp.mjs';

const ORIGENES = new Set(['https://recableado.blog', 'https://www.recableado.blog']);
const LIMITE = 60;
const VENTANA_MS = 10 * 60_000;
const MAX_BODY = 64 * 1024;
const VERSIONES = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVIDOR = { name: 'recableado-blog', version: '1.0.0' };
const SOLO_LECTURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const rateMap = new Map();
let rateChecks = 0;

export function origenPermitido(origin) {
  return !origin || ORIGENES.has(origin);
}

export function ratePermitido(ip, now = Date.now()) {
  rateChecks += 1;
  if (rateChecks % 256 === 0) {
    for (const [key, value] of rateMap) if (now - value.inicio >= VENTANA_MS) rateMap.delete(key);
  }
  if (!rateMap.has(ip) && rateMap.size >= 10_000) rateMap.delete(rateMap.keys().next().value);
  const anterior = rateMap.get(ip);
  if (!anterior || now - anterior.inicio >= VENTANA_MS) {
    rateMap.set(ip, { inicio: now, contador: 1 });
    return true;
  }
  anterior.contador += 1;
  return anterior.contador <= LIMITE;
}

// Lista blanca: solo salen estos campos. Lo que no esté aquí no existe para el MCP.
const CAMPOS = ['slug', 'idioma', 'titulo', 'resumen', 'fecha', 'etiquetas', 'url'];
const FUGA = /\b(net[oa]s?|net|comisi[oó]n|commission|markup|margen|tarifario|offerCode|rendered_net|price_net)\b|_net\b/i;
const publico = (a) => Object.fromEntries(CAMPOS.filter((c) => c in a).map((c) => [c, a[c]]));
const articulos = () => catalogo.articulos;
const normalizar = (v) => String(v ?? '').trim().toLocaleLowerCase('es-ES').normalize('NFD').replace(/\p{M}/gu, '');

const CONTACTO = {
  sitio: 'https://recableado.blog',
  titular: 'Giora Gilead Elenberg',
  telefono: '+34 619 40 10 41',
  whatsapp: 'https://wa.me/34619401041',
  email: 'info@viajesscibasku.com',
  email_blog: 'reca@viajesscibasku.com',
  pagina_contacto: 'https://recableado.blog/about/',
  nota: 'Solo datos de contacto. Este servidor no envía mensajes, no guarda datos y no reserva nada.',
};

const IDIOMA = { type: 'string', enum: ['es', 'en', 'todos'], default: 'es' };
const TOOLS = [
  {
    name: 'listar_articulos',
    title: 'Listar artículos del blog',
    description: 'Lista los artículos publicados en recableado.blog (más recientes primero) con título, resumen, fecha y URL. Filtra por idioma (es/en/todos), por texto en título/resumen/etiquetas y limita el número.',
    inputSchema: {
      type: 'object',
      properties: {
        idioma: IDIOMA,
        consulta: { type: 'string', maxLength: 120, default: '' },
        limite: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Listar artículos del blog', ...SOLO_LECTURA },
  },
  {
    name: 'detalle_articulo',
    title: 'Ficha de un artículo',
    description: 'Ficha pública de un artículo por su slug (título, resumen, fecha, etiquetas, URL). Si el slug no existe, devuelve los slugs disponibles.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', pattern: '^[a-z0-9-]+$', maxLength: 120 }, idioma: { type: 'string', enum: ['es', 'en'], default: 'es' } },
      required: ['slug'],
      additionalProperties: false,
    },
    annotations: { title: 'Ficha de un artículo', ...SOLO_LECTURA },
  },
  {
    name: 'contacto',
    title: 'Datos de contacto',
    description: 'Devuelve los datos de contacto públicos de recableado.blog / Viajes Scibasku. No envía mensajes ni guarda nada.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Datos de contacto', ...SOLO_LECTURA },
  },
];

class ErrorParametros extends Error {}

function entero(v, def, min, max) {
  if (v === undefined) return def;
  if (!Number.isInteger(v) || v < min || v > max) throw new ErrorParametros(`Valor fuera de rango (${min}-${max})`);
  return v;
}
function idioma(v, permitidos, def) {
  if (v === undefined) return def;
  if (!permitidos.includes(v)) throw new ErrorParametros(`idioma debe ser uno de: ${permitidos.join(', ')}`);
  return v;
}

const HERRAMIENTAS = {
  listar_articulos(args) {
    const lang = idioma(args.idioma, ['es', 'en', 'todos'], 'es');
    const limite = entero(args.limite, 20, 1, 100);
    if (args.consulta !== undefined && (typeof args.consulta !== 'string' || args.consulta.length > 120)) throw new ErrorParametros('consulta: texto de hasta 120 caracteres');
    const q = normalizar(args.consulta);
    const todos = articulos()
      .filter((a) => lang === 'todos' || a.idioma === lang)
      .filter((a) => !q || normalizar(`${a.titulo} ${a.resumen} ${a.etiquetas.join(' ')}`).includes(q));
    return { total: todos.length, articulos: todos.slice(0, limite).map(publico) };
  },
  detalle_articulo(args) {
    if (typeof args.slug !== 'string' || !/^[a-z0-9-]{1,120}$/.test(args.slug)) throw new ErrorParametros('slug: solo minúsculas, números y guiones');
    const lang = idioma(args.idioma, ['es', 'en'], 'es');
    const a = articulos().find((x) => x.slug === args.slug && x.idioma === lang);
    return a ? { articulo: publico(a) } : { articulo: null, slugsDisponibles: articulos().filter((x) => x.idioma === lang).map((x) => x.slug) };
  },
  contacto() {
    return { contacto: CONTACTO };
  },
};

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fallo = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

// Devuelve el objeto de respuesta, o null si era una notificación.
export function procesar(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return fallo(msg && typeof msg === 'object' ? msg.id : null, -32600, 'Petición JSON-RPC no válida');
  }
  const { id, method } = msg;
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
  if (id === undefined) return null; // notificación (p. ej. notifications/initialized)
  switch (method) {
    case 'initialize': {
      const pedida = params.protocolVersion;
      return ok(id, {
        protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVIDOR,
        instructions: 'Servidor de solo lectura de recableado.blog: artículos publicados y datos de contacto. No hay precios, reservas ni formularios.',
      });
    }
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: TOOLS });
    case 'tools/call': {
      const fn = typeof params.name === 'string' && Object.hasOwn(HERRAMIENTAS, params.name) ? HERRAMIENTAS[params.name] : null;
      if (!fn) return fallo(id, -32602, `Herramienta desconocida: ${String(params.name).slice(0, 60)}`);
      const args = params.arguments ?? {};
      if (typeof args !== 'object' || Array.isArray(args)) return fallo(id, -32602, 'arguments debe ser un objeto');
      try {
        const datos = fn(args);
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(datos) }], isError: false });
      } catch (e) {
        if (e instanceof ErrorParametros) return ok(id, { content: [{ type: 'text', text: e.message }], isError: true });
        throw e;
      }
    }
    default: return fallo(id, -32601, `Método no soportado: ${method.slice(0, 60)}`);
  }
}

// Tests y comprobaciones: la salida nunca debe contener palabras de dinero interno.
export const hayFuga = (texto) => FUGA.test(texto);

function respuesta(status, cuerpo, extra = {}) {
  return new Response(cuerpo === null ? null : JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
}

// Núcleo con Request/Response estándar (lo usan el handler de Vercel y las pruebas).
export async function mcpFetch(request) {
  const origin = request.headers.get('origin') || '';
  const cors = origin && ORIGENES.has(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id' } });
  }
  if (request.method !== 'POST') return respuesta(405, fallo(null, -32000, 'Usa POST con JSON-RPC'), { ...cors, allow: 'POST, OPTIONS' });
  const texto = await request.text();
  if (texto.length > MAX_BODY) return respuesta(413, fallo(null, -32600, 'Petición demasiado grande'), cors);
  let msg;
  try { msg = JSON.parse(texto); } catch { return respuesta(400, fallo(null, -32700, 'JSON no válido'), cors); }
  try {
    if (Array.isArray(msg)) {
      if (!msg.length || msg.length > 20) return respuesta(400, fallo(null, -32600, 'Lote vacío o demasiado largo'), cors);
      const out = msg.map(procesar).filter((r) => r !== null);
      return out.length ? respuesta(200, out, cors) : respuesta(202, null, cors);
    }
    const out = procesar(msg);
    return out ? respuesta(200, out, cors) : respuesta(202, null, cors);
  } catch {
    return respuesta(500, fallo(msg?.id, -32603, 'Error interno'), cors);
  }
}

export default async function handler(req, res) {
  const origin = req.headers?.origin || '';
  const ip = req.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  if (!origenPermitido(origin)) return res.status(403).json({ error: 'Origen no permitido' });
  if (!ratePermitido(ip)) {
    res.setHeader('Retry-After', '600');
    return res.status(429).json({ error: 'Demasiadas solicitudes. Inténtalo dentro de diez minutos.' });
  }
  const method = req.method || 'POST';
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers || {})) if (typeof v === 'string') headers.set(k, v);
  const body = method === 'GET' || method === 'HEAD' ? undefined : typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
  const response = await mcpFetch(new Request('https://recableado.blog/mcp', { method, headers, body }));
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  return res.send(Buffer.from(await response.arrayBuffer()));
}
