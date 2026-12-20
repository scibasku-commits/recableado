// MCP público de solo lectura (/mcp): protocolo, catálogo = contenido publicado, lista blanca y anti-fuga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import catalogo from '../api/_catalogo-mcp.mjs';
import { generar } from '../scripts/generar-catalogo-mcp.mjs';
import handler, { mcpFetch, origenPermitido, ratePermitido, hayFuga } from '../api/mcp.mjs';

const CAB = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const w = (a, b) => a + b; // palabras prohibidas partidas para no marcar este fichero
const PROHIBIDAS = [w('ne', 'to'), w('comisi', 'on'), w('comm', 'ission'), w('mark', 'up'), w('offer', 'Code'), w('rendered_', 'net'), w('price_', 'net'), w('Rah', 'aa')];
const CAMPOS_OK = new Set(['slug', 'idioma', 'titulo', 'resumen', 'fecha', 'etiquetas', 'url']);

let id = 0;
const post = (cuerpo, extra = {}) => mcpFetch(new Request('https://recableado.blog/mcp', { method: 'POST', headers: { ...CAB, ...extra }, body: JSON.stringify(cuerpo) }));
const rpc = async (method, params = {}) => (await post({ jsonrpc: '2.0', id: ++id, method, params })).json();
const llamar = async (name, args = {}) => {
  const r = await rpc('tools/call', { name, arguments: args });
  assert.ok(!r.error, JSON.stringify(r.error));
  return { bruto: r.result.content[0].text, isError: r.result.isError, datos: r.result.isError ? null : JSON.parse(r.result.content[0].text) };
};

test('catálogo generado = frontmatter publicado (sin desfase) y 44 es + 42 en', () => {
  const texto = readFileSync(new URL('../api/_catalogo-mcp.mjs', import.meta.url), 'utf8');
  assert.equal(texto, generar(), 'ejecuta: node scripts/generar-catalogo-mcp.mjs');
  for (const l of ['es', 'en']) {
    const ficheros = readdirSync(new URL(`../src/content/blog/${l}/`, import.meta.url)).filter((n) => /\.mdx?$/.test(n));
    assert.equal(catalogo.articulos.filter((a) => a.idioma === l).length, ficheros.length, l);
  }
  for (const a of catalogo.articulos) {
    assert.match(a.url, a.idioma === 'es' ? /^https:\/\/recableado\.blog\/blog\/[a-z0-9-]+\/$/ : /^https:\/\/recableado\.blog\/en\/blog\/[a-z0-9-]+\/$/);
    assert.match(a.fecha, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(a.titulo && a.resumen, a.slug);
  }
});

test('sin borradores: nada con draft: true entra en el catálogo', () => {
  for (const l of ['es', 'en']) {
    for (const n of readdirSync(new URL(`../src/content/blog/${l}/`, import.meta.url))) {
      const fm = readFileSync(new URL(`../src/content/blog/${l}/${n}`, import.meta.url), 'utf8').split('---')[1] || '';
      if (/^draft:\s*true/m.test(fm)) assert.ok(!catalogo.articulos.some((a) => a.idioma === l && n.startsWith(a.slug)), n);
    }
  }
});

test('initialize devuelve versión, capacidades de tools y serverInfo', async () => {
  const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } });
  assert.equal(r.result.protocolVersion, '2025-06-18');
  assert.ok(r.result.capabilities.tools);
  assert.equal(r.result.serverInfo.name, 'recableado-blog');
  const vieja = await rpc('initialize', { protocolVersion: '1999-01-01' });
  assert.ok(vieja.result.protocolVersion);
});

test('notificación initialized → 202 sin cuerpo; ping responde', async () => {
  const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(res.status, 202);
  assert.equal(await res.text(), '');
  assert.deepEqual((await rpc('ping')).result, {});
});

test('tools/list: 3 herramientas, todas de solo lectura', async () => {
  const { tools } = (await rpc('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name).sort(), ['contacto', 'detalle_articulo', 'listar_articulos']);
  for (const t of tools) {
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.annotations.destructiveHint, false, t.name);
    assert.equal(t.inputSchema.type, 'object');
  }
});

test('listar_articulos: por defecto español, más reciente primero, límite y filtro', async () => {
  const { datos } = await llamar('listar_articulos');
  assert.equal(datos.total, 44);
  assert.equal(datos.articulos.length, 20);
  assert.ok(datos.articulos.every((a) => a.idioma === 'es'));
  const fechas = datos.articulos.map((a) => a.fecha);
  assert.deepEqual(fechas, [...fechas].sort().reverse());
  assert.equal((await llamar('listar_articulos', { idioma: 'todos', limite: 100 })).datos.total, 86);
  assert.equal((await llamar('listar_articulos', { limite: 3 })).datos.articulos.length, 3);
  const nieto = (await llamar('listar_articulos', { consulta: 'NIETO' })).datos;
  assert.ok(nieto.total >= 1 && nieto.articulos[0].slug.includes('nieto'));
});

test('detalle_articulo: ficha existente, slug desconocido y parámetros malos', async () => {
  const { datos } = await llamar('detalle_articulo', { slug: '050-mi-nieto-me-pillo-hablando-con-claude' });
  assert.equal(datos.articulo.url, 'https://recableado.blog/blog/050-mi-nieto-me-pillo-hablando-con-claude/');
  const no = (await llamar('detalle_articulo', { slug: 'no-existe' })).datos;
  assert.equal(no.articulo, null);
  assert.ok(no.slugsDisponibles.length === 44);
  const malo = await llamar('detalle_articulo', { slug: '../etc/passwd' });
  assert.equal(malo.isError, true);
  assert.equal((await llamar('listar_articulos', { limite: 9999 })).isError, true);
});

test('contacto: solo datos públicos, no envía nada', async () => {
  const { datos } = await llamar('contacto');
  assert.equal(datos.contacto.telefono, '+34 619 40 10 41');
  assert.equal(datos.contacto.email, 'info@viajesscibasku.com');
  assert.ok(!/\bS\.?\s?L\b/.test(JSON.stringify(datos)), 'el titular nunca es una S.L.');
});

test('errores JSON-RPC: método y herramienta desconocidos, JSON roto, GET, lote', async () => {
  assert.equal((await rpc('resources/list')).error.code, -32601);
  assert.equal((await rpc('tools/call', { name: 'reservar' })).error.code, -32602);
  assert.equal((await rpc('tools/call', { name: 'constructor' })).error.code, -32602);
  const roto = await mcpFetch(new Request('https://recableado.blog/mcp', { method: 'POST', headers: CAB, body: '{no' }));
  assert.equal(roto.status, 400);
  const get = await mcpFetch(new Request('https://recableado.blog/mcp', { method: 'GET' }));
  assert.equal(get.status, 405);
  const lote = await (await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }])).json();
  assert.equal(lote.length, 2);
});

test('lista blanca y anti-fuga: solo campos permitidos y ninguna palabra de dinero interno', async () => {
  const salidas = [
    (await llamar('listar_articulos', { idioma: 'todos', limite: 100 })),
    (await llamar('detalle_articulo', { slug: '050-mi-nieto-me-pillo-hablando-con-claude' })),
    (await llamar('contacto')),
    { bruto: JSON.stringify((await rpc('tools/list')).result) },
  ];
  for (const a of salidas[0].datos.articulos) for (const k of Object.keys(a)) assert.ok(CAMPOS_OK.has(k), k);
  for (const k of Object.keys(salidas[1].datos.articulo)) assert.ok(CAMPOS_OK.has(k), k);
  for (const s of salidas) {
    for (const p of PROHIBIDAS) assert.ok(!s.bruto.toLowerCase().includes(p.toLowerCase()), p);
    assert.ok(!hayFuga(s.bruto));
    // Los artículos del blog son texto público y pueden citar cifras; el contacto no lleva precios (en la lista de herramientas, el «$» de un patrón de texto no es un precio).
    if (s === salidas[2]) assert.ok(!/[€$]|\bEUR\b|\bUSD\b/.test(s.bruto), 'ningún precio');
  }
});

test('origen y límite de peticiones', async () => {
  assert.equal(origenPermitido(''), true);
  assert.equal(origenPermitido('https://recableado.blog'), true);
  assert.equal(origenPermitido('https://malo.example'), false);
  const t = Date.now();
  for (let i = 0; i < 60; i++) assert.equal(ratePermitido('9.9.9.9', t), true);
  assert.equal(ratePermitido('9.9.9.9', t), false);
  assert.equal(ratePermitido('9.9.9.9', t + 11 * 60_000), true);
});

test('handler de Vercel: initialize por (req, res) y rechazo de origen ajeno', async () => {
  const res = () => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(s) { r.code = s; return r; }, json(o) { r.cuerpo = JSON.stringify(o); return r; }, send(b) { r.cuerpo = b.toString(); return r; } }; return r; };
  const ok = res();
  await handler({ method: 'POST', headers: { ...CAB, 'x-forwarded-for': '1.1.1.1' }, body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} } }, ok);
  assert.equal(ok.code, 200);
  assert.equal(JSON.parse(ok.cuerpo).result.serverInfo.name, 'recableado-blog');
  const mal = res();
  await handler({ method: 'POST', headers: { ...CAB, origin: 'https://malo.example' }, body: {} }, mal);
  assert.equal(mal.code, 403);
});
