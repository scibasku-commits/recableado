// Genera api/_catalogo-mcp.mjs a partir de los artículos PUBLICADOS del blog.
// Solo lee el encabezado (título, resumen, fecha, etiquetas) de src/content/blog/{es,en}.
// No lee el cuerpo de los artículos ni nada interno. No hay campo "borrador" en este blog:
// todo lo que está en esas carpetas sale en la web; si alguien añade `draft`, `borrador` o
// `published: false`, el generador lo salta.
// Uso: node scripts/generar-catalogo-mcp.mjs [--check]   (--check no escribe: falla si está desfasado)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SALIDA = join(RAIZ, 'api', '_catalogo-mcp.mjs');
const SITIO = 'https://recableado.blog';
const IDIOMAS = { es: '/blog/', en: '/en/blog/' };

function valor(crudo) {
  const v = crudo.trim();
  if (v.startsWith('"') || v.startsWith('[')) return JSON.parse(v);
  if (v.startsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

function cabecera(texto, ruta) {
  const m = texto.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) throw new Error(`Sin encabezado: ${ruta}`);
  const datos = {};
  for (const linea of m[1].split(/\r?\n/)) {
    const k = linea.match(/^([A-Za-z]+):\s*(.*)$/);
    if (k) datos[k[1]] = valor(k[2]);
  }
  return datos;
}

const oculto = (d) => ['draft', 'borrador'].some((c) => String(d[c]).toLowerCase() === 'true') || String(d.published).toLowerCase() === 'false';

export function construir(raiz = RAIZ) {
  const articulos = [];
  for (const [idioma, prefijo] of Object.entries(IDIOMAS)) {
    const dir = join(raiz, 'src', 'content', 'blog', idioma);
    for (const fichero of readdirSync(dir).filter((f) => /\.(md|mdx)$/.test(f)).sort()) {
      const d = cabecera(readFileSync(join(dir, fichero), 'utf8'), fichero);
      if (oculto(d)) continue;
      if (!d.title || !d.description || !/^\d{4}-\d{2}-\d{2}$/.test(d.pubDate)) throw new Error(`Encabezado incompleto: ${idioma}/${fichero}`);
      const slug = fichero.replace(/\.(md|mdx)$/, '');
      articulos.push({
        slug,
        idioma,
        titulo: d.title,
        resumen: d.description,
        fecha: d.pubDate,
        url: `${SITIO}${prefijo}${slug}/`,
        etiquetas: Array.isArray(d.tags) ? d.tags : [],
      });
    }
  }
  articulos.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.slug.localeCompare(b.slug));
  return { sitio: SITIO, articulos };
}

export function generar(raiz = RAIZ) {
  return `// GENERADO por scripts/generar-catalogo-mcp.mjs. No editar a mano.\nexport default ${JSON.stringify(construir(raiz), null, 2)};\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const nuevo = generar();
  if (process.argv.includes('--check')) {
    if (!existsSync(SALIDA) || readFileSync(SALIDA, 'utf8') !== nuevo) {
      console.error('api/_catalogo-mcp.mjs está desfasado: ejecuta node scripts/generar-catalogo-mcp.mjs');
      process.exit(1);
    }
    console.log('Catálogo MCP al día.');
  } else {
    writeFileSync(SALIDA, nuevo);
    console.log(`Catálogo MCP escrito: ${construir().articulos.length} artículos.`);
  }
}
