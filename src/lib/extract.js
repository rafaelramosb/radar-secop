// Extracción de texto en el navegador (los originales no salen del control del usuario hasta subirlos).
// PDF con pdf.js, Word y Excel desde su XML interno, ZIP con lectura de los archivos que contiene.
import JSZip from 'jszip';

export const MAX_BYTES = 20 * 1024 * 1024;
export const MAX_PAGES = 150;
export const MAX_CHARS = 150_000;

export const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.zip';
const EXT_MIME = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', zip: 'application/zip',
};

let pdfjs;
async function loadPdf() {
  if (!pdfjs) {
    pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }
  return pdfjs;
}

const extOf = (name) => (String(name).toLowerCase().match(/\.([a-z0-9]{2,5})$/) || [])[1] || '';

/** Valida tipo por extensión y por firma real del archivo. */
export async function validateFile(file) {
  const ext = extOf(file.name);
  const mime = EXT_MIME[ext];
  if (!mime) throw new Error(`«${file.name}»: tipo no admitido. Usa PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, JPG, PNG o ZIP.`);
  if (file.size <= 0) throw new Error(`«${file.name}» está vacío.`);
  if (file.size > MAX_BYTES) throw new Error(`«${file.name}» supera 20 MiB.`);
  const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const sig = {
    pdf: b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46,
    zipLike: b[0] === 0x50 && b[1] === 0x4b,
    ole: b[0] === 0xd0 && b[1] === 0xcf,
    png: b[0] === 0x89 && b[1] === 0x50,
    jpg: b[0] === 0xff && b[1] === 0xd8,
  };
  const ok = { pdf: sig.pdf, docx: sig.zipLike, xlsx: sig.zipLike, zip: sig.zipLike, doc: sig.ole, xls: sig.ole, png: sig.png, jpg: sig.jpg, jpeg: sig.jpg, csv: true, txt: true }[ext];
  if (!ok) throw new Error(`«${file.name}» no corresponde a un archivo ${ext.toUpperCase()} válido.`);
  return { ext, mime };
}

const xmlText = (xml) => xml.replace(/<w:tab\/>/g, ' ').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

function chunk(text, label, size = 3500) {
  const out = []; const clean = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  for (let i = 0, n = 1; i < clean.length; i += size, n++) out.push({ loc: `${label} ${n}`, text: clean.slice(i, i + size) });
  return out;
}

async function pdfSegments(buf, prefix = '', onProgress) {
  const lib = await loadPdf();
  const doc = await lib.getDocument({ data: buf, isEvalSupported: false, disableFontFace: true }).promise;
  const pages = Math.min(doc.numPages, MAX_PAGES);
  const segs = [];
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let text = '', lastY = null;
    for (const it of content.items) {
      if (!('str' in it)) continue;
      const y = it.transform?.[5];
      if (lastY !== null && Math.abs(y - lastY) > 4) text += '\n';
      text += it.str + (it.hasEOL ? '\n' : ' ');
      lastY = y;
    }
    text = text.replace(/[ \t]+/g, ' ').trim();
    if (text) segs.push({ loc: `${prefix}Página ${p}`, text });
    onProgress?.(p / pages);
  }
  return { segs, pages: doc.numPages, truncated: doc.numPages > MAX_PAGES };
}

async function officeSegments(buf, ext, prefix = '') {
  const zip = await JSZip.loadAsync(buf);
  if (ext === 'docx') {
    const xml = await zip.file('word/document.xml')?.async('string');
    if (!xml) return [];
    return chunk(xmlText(xml), prefix + 'Sección');
  }
  // XLSX: textos compartidos + celdas por hoja
  const shared = [];
  const ss = await zip.file('xl/sharedStrings.xml')?.async('string');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText(m[1]).trim());
  const segs = [];
  const sheets = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
  for (const [i, name] of sheets.entries()) {
    const xml = await zip.file(name).async('string');
    const rows = [];
    for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const v = (c[2].match(/<v>([\s\S]*?)<\/v>/) || c[2].match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
        if (v === undefined) continue;
        cells.push(/t="s"/.test(c[1]) ? shared[Number(v)] ?? '' : xmlText(v));
      }
      if (cells.some((x) => String(x).trim())) rows.push(cells.join(' | '));
    }
    if (rows.length) segs.push(...chunk(rows.join('\n'), `${prefix}Hoja ${i + 1} · parte`));
  }
  return segs;
}

/**
 * Texto de un Word 97-2003 (.doc) sin librerías: el contenido está en UTF-16LE o en 8 bits (cp1252)
 * dentro del flujo WordDocument. Se toman los tramos legibles más largos y se descartan restos binarios.
 */
function legacyDocText(buf) {
  const bytes = new Uint8Array(buf);
  const runs16 = []; let cur = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = bytes[i] | (bytes[i + 1] << 8);
    const ok = (c >= 32 && c < 0x2000) || c === 9 || c === 10 || c === 13;
    if (ok) cur += c === 13 ? '\n' : String.fromCharCode(c); else { if (cur.length >= 20) runs16.push(cur); cur = ''; }
  }
  if (cur.length >= 20) runs16.push(cur);
  const latin = new TextDecoder('windows-1252').decode(bytes);
  const runs8 = latin.match(/[\t\r\n -~¡-ÿ]{20,}/g) || [];
  const score = (rs) => rs.join(' ').replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ ]/g, '').length;
  const best = score(runs16) >= score(runs8) ? runs16 : runs8;
  const words = (r) => (r.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/g) || []).length;
  return best.filter((r) => words(r) >= 3 && words(r) / Math.max(1, r.length / 6) > 0.4).map((r) => r.replace(/\r/g, '\n')).join('\n').trim();
}

/**
 * Extrae el texto de un archivo. Devuelve { segments:[{loc,text}], pages, chars, status:'read'|'partial'|'blocked', detail }.
 */
export async function extractText(file, onProgress) {
  const { ext } = await validateFile(file);
  const buf = await file.arrayBuffer();
  let segments = [], pages = null, detail = '', truncated = false;
  try {
    if (ext === 'pdf') { const r = await pdfSegments(buf, '', onProgress); segments = r.segs; pages = r.pages; truncated = r.truncated; }
    else if (ext === 'docx' || ext === 'xlsx') segments = await officeSegments(buf, ext);
    else if (ext === 'txt' || ext === 'csv') segments = chunk(new TextDecoder().decode(buf), ext === 'csv' ? 'Filas' : 'Parte');
    else if (ext === 'doc') { const t = legacyDocText(buf); segments = t.length > 80 ? chunk(t, 'Sección') : []; if (!segments.length) detail = 'No se pudo leer el texto de este Word antiguo: guárdalo como DOCX para una lectura completa.'; }
    else if (ext === 'zip') {
      const zip = await JSZip.loadAsync(buf);
      const entries = Object.values(zip.files).filter((f) => !f.dir && !/(^|\/)(__MACOSX|\.)/.test(f.name)).slice(0, 30);
      for (const [i, entry] of entries.entries()) {
        const iext = extOf(entry.name);
        if (!['pdf', 'doc', 'docx', 'xlsx', 'txt', 'csv'].includes(iext)) continue;
        const ibuf = await entry.async('arraybuffer');
        if (ibuf.byteLength > MAX_BYTES) continue;
        const pre = `${entry.name.split('/').pop()} › `;
        if (iext === 'pdf') segments.push(...(await pdfSegments(ibuf, pre)).segs);
        else if (iext === 'docx' || iext === 'xlsx') segments.push(...(await officeSegments(ibuf, iext, pre)));
        else if (iext === 'doc') { const t = legacyDocText(ibuf); if (t.length > 80) segments.push(...chunk(t, pre + 'Sección')); }
        else segments.push(...chunk(new TextDecoder().decode(ibuf), pre + 'Parte'));
        onProgress?.((i + 1) / entries.length);
      }
      if (!segments.length) detail = 'El ZIP no contiene PDF, Word, Excel o texto legibles.';
    } else {
      detail = ext === 'xls' || ext === 'doc' ? 'Formato antiguo de Office: guarda el archivo como DOCX o XLSX para leer su texto.' : 'Imagen: se conserva como soporte; su texto no se lee automáticamente.';
    }
  } catch (e) {
    console.error(e);
    detail = 'No se pudo leer el contenido (archivo protegido o dañado).';
    segments = [];
  }
  // Límite total de caracteres extraídos
  let chars = 0; const kept = [];
  for (const s of segments) { if (chars + s.text.length > MAX_CHARS) { truncated = true; const rest = MAX_CHARS - chars; if (rest > 200) kept.push({ loc: s.loc, text: s.text.slice(0, rest) }); chars = MAX_CHARS; break; } kept.push(s); chars += s.text.length; }
  let status = kept.length ? (truncated ? 'partial' : 'read') : 'blocked';
  if (ext === 'pdf' && pages && chars < pages * 60) { status = kept.length ? 'partial' : 'blocked'; detail = detail || 'Varias páginas casi no tienen texto: puede ser un escaneo. Aplica OCR para una lectura completa.'; }
  if (truncated && !detail) detail = `Se leyeron los primeros ${MAX_PAGES} páginas o ${MAX_CHARS.toLocaleString('es-CO')} caracteres.`;
  return { segments: kept, pages, chars, status, detail };
}

export const safeName = (name) => String(name).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120);
export const mimeOf = (name) => EXT_MIME[extOf(name)] || 'application/octet-stream';
