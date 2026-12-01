// Puente con SECOP II en el navegador del usuario.
// SECOP bloquea las descargas automatizadas desde servidores (verificación anti-robots), pero en el
// navegador del usuario el botón «Descargar» funciona. El puente usa esa misma sesión:
//   1. Radar abre el expediente público en una ventana nueva (con referencia a Radar como «opener»).
//   2. En esa ventana el usuario pulsa el marcador «Radar · enviar documentos» (se instala una vez).
//   3. El marcador avisa a Radar, Radar le pide solo archivos del expediente (RetrieveFile de SECOP)
//      y el marcador se los devuelve. Radar los carga al caso y el análisis arranca solo.
// No usa credenciales, no resuelve captchas y solo descarga rutas públicas de SECOP que Radar pide.

export const SECOP_ORIGIN = 'https://community.secop.gov.co';
const FILE_PATH = /^\/Public\/Archive\/RetrieveFile\/Index\?DocumentId=\d+/;

/** Código del marcador: solo responde a la ventana de Radar que lo abrió y solo descarga rutas de archivos de SECOP. */
export function bookmarkletCode(radarOrigin = location.origin) {
  const src = `(()=>{const R=${JSON.stringify(radarOrigin)};const w=window.opener;
if(location.origin!=='${SECOP_ORIGIN}'){alert('Usa este marcador en la página del proceso en SECOP II.');return}
if(!w){alert('Abre el expediente desde el botón «Traer documentos de SECOP» de Radar y vuelve a pulsar el marcador.');return}
if(window.__radarBridge){w.postMessage({type:'radar:secop-ready',href:location.href},R);return}window.__radarBridge=1;
addEventListener('message',async e=>{if(e.origin!==R||!e.data||e.data.type!=='radar:fetch')return;
for(const d of e.data.docs||[]){if(!/^\\/Public\\/Archive\\/RetrieveFile\\/Index\\?DocumentId=\\d+/.test(d.path||''))continue;
try{const r=await fetch(d.path,{credentials:'include'});const b=await r.blob();const ok=r.ok&&!/text\\/html/.test(b.type);
e.source.postMessage({type:'radar:file',id:d.id,name:d.name,ok,blob:ok?b:null,status:r.status},R)}catch(x){e.source.postMessage({type:'radar:file',id:d.id,name:d.name,ok:false,error:String(x)},R)}}
e.source.postMessage({type:'radar:done'},R);document.title='✓ Enviado a Radar';});
w.postMessage({type:'radar:secop-ready',href:location.href},R);document.title='Enviando a Radar…';})()`;
  return 'javascript:' + encodeURIComponent(src.replace(/\n/g, ''));
}

/**
 * Abre el expediente y espera al marcador. Devuelve una función para cancelar.
 * @param {string} url enlace público del expediente
 * @param {{id:string,name:string,url:string}[]} docs archivos a traer
 * @param {{onReady?:Function,onFile?:(f:{id:string,name:string,ok:boolean,file?:File,status?:number,error?:string})=>void,onDone?:Function,onTimeout?:Function}} h
 */
export function pullFromSecop(url, docs, h = {}) {
  const list = docs.map((d) => { try { const u = new URL(d.url); return u.origin === SECOP_ORIGIN && FILE_PATH.test(u.pathname + u.search) ? { id: d.id, name: d.name, path: u.pathname + u.search } : null; } catch { return null; } }).filter(Boolean);
  const win = window.open(url, 'radar-secop-expediente');
  let started = false; let finished = false;
  const timer = setTimeout(() => { if (!started) { stop(); h.onTimeout?.(); } }, 10 * 60_000);
  function onMsg(e) {
    if (e.origin !== SECOP_ORIGIN || !e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'radar:secop-ready' && !started) {
      started = true; h.onReady?.(list.length);
      e.source.postMessage({ type: 'radar:fetch', docs: list }, SECOP_ORIGIN);
    } else if (e.data.type === 'radar:file') {
      const d = e.data;
      const ok = d.ok && d.blob instanceof Blob && d.blob.size > 0;
      h.onFile?.({ id: String(d.id), name: String(d.name || 'documento').slice(0, 250), ok, file: ok ? new File([d.blob], String(d.name).slice(0, 250), { type: d.blob.type || 'application/octet-stream' }) : undefined, status: d.status, error: d.error });
    } else if (e.data.type === 'radar:done' && !finished) {
      finished = true; stop(); h.onDone?.();
    }
  }
  function stop() { clearTimeout(timer); window.removeEventListener('message', onMsg); }
  window.addEventListener('message', onMsg);
  return { window: win, cancel: stop, count: list.length };
}
