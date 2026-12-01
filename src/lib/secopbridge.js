// Puente con SECOP II en el navegador del usuario.
// SECOP bloquea las descargas automatizadas desde servidores (verificación anti-robots), pero en el
// navegador del usuario el botón «Descargar» funciona. El puente usa esa misma sesión:
//   1. Radar abre el expediente público en una ventana nueva (con referencia a Radar como «opener»).
//   2. En esa ventana el usuario pulsa el marcador «Radar · enviar documentos» (se instala una vez).
//   3. El marcador lista los documentos de la página y se los muestra a Radar; Radar elige los que
//      sirven para la oferta y el marcador los descarga igual que el botón «Descargar» y se los entrega.
//   4. Radar los carga al caso y el análisis arranca solo.
// No usa credenciales, no resuelve captchas y solo descarga archivos públicos del expediente abierto.

export const SECOP_ORIGIN = 'https://community.secop.gov.co';

/** Código del marcador. Solo habla con la ventana de Radar que abrió el expediente. */
export function bookmarkletCode(radarOrigin = location.origin) {
  const src = `(()=>{const R=${JSON.stringify(radarOrigin)};const w=window.opener;
if(location.origin!=='${SECOP_ORIGIN}'){alert('Usa este marcador en la página del proceso en SECOP II.');return}
if(!w){alert('Abre el expediente desde el botón «Traer documentos de SECOP» de Radar y vuelve a pulsar el marcador.');return}
const lit=s=>[...String(s||'').matchAll(/'([^']*)'/g)].map(m=>m[1]).join('');
const docs=[...document.querySelectorAll('a[id^="lnkDownloadLink"]')].map((a,i)=>({id:'p'+i,name:((a.closest('tr')||{}).cells||[{innerText:''}])[0].innerText.trim().slice(0,250),dl:lit(a.getAttribute('onclick'))})).filter(d=>/^\\/Public\\/Tendering\\/OpportunityDetail\\/DownloadFile\\?documentFileId=\\d+/.test(d.dl));
const RF=/^\\/Public\\/Archive\\/RetrieveFile\\/Index\\?DocumentId=\\d+[^'"<>\\s]*$/;
async function get(d){let p=d.path;if(!p){const x=docs.find(y=>y.id===d.id);if(!x)throw Error('no está en la página');const t=await (await fetch(x.dl,{credentials:'include'})).text();const m=t.match(/'(\\/Public\\/Archive\\/RetrieveFile\\/Index\\?[^']+)'/);if(!m)throw Error('SECOP no entregó el enlace');p=m[1]}
if(!RF.test(p))throw Error('ruta no permitida');const r=await fetch(p,{credentials:'include'});const b=await r.blob();if(!r.ok||/text\\/html/.test(b.type))throw Error('SECOP respondió '+r.status);return b}
if(!window.__radarBridge){window.__radarBridge=1;addEventListener('message',async e=>{if(e.origin!==R||!e.data||e.data.type!=='radar:fetch')return;
for(const d of (e.data.docs||[]).slice(0,20)){try{const b=await get(d);e.source.postMessage({type:'radar:file',id:d.id,name:d.name,ok:true,blob:b},R)}catch(x){e.source.postMessage({type:'radar:file',id:d.id,name:d.name,ok:false,error:String(x&&x.message||x)},R)}}
e.source.postMessage({type:'radar:done'},R);document.title='✓ Enviado a Radar';})}
w.postMessage({type:'radar:secop-ready',href:location.href,docs:docs.map(d=>({id:d.id,name:d.name}))},R);document.title='Enviando a Radar…';})()`;
  return 'javascript:' + encodeURIComponent(src.replace(/\n/g, ''));
}

/**
 * Abre el expediente y espera al marcador. Devuelve { window, cancel }.
 * @param {string} url enlace público del expediente
 * @param {(pageDocs:{id:string,name:string}[]) => {id:string,name:string,url?:string}[]} choose elige qué traer (lista de la página o del catálogo)
 * @param {{onReady?:(n:number)=>void,onFile?:(f:{id:string,name:string,ok:boolean,file?:File,error?:string})=>void,onDone?:Function,onTimeout?:Function}} h
 */
export function pullFromSecop(url, choose, h = {}) {
  const win = window.open(url, 'radar-secop-expediente');
  let started = false; let finished = false;
  const timer = setTimeout(() => { if (!finished) { stop(); h.onTimeout?.(); } }, 10 * 60_000);
  function onMsg(e) {
    if (e.origin !== SECOP_ORIGIN || !e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'radar:secop-ready' && !started) {
      const pageDocs = (Array.isArray(e.data.docs) ? e.data.docs : []).map((d) => ({ id: String(d.id), name: String(d.name || '').slice(0, 250) })).filter((d) => d.name);
      const picked = choose(pageDocs).slice(0, 20).map((d) => {
        if (!d.url) return { id: d.id, name: d.name };
        try { const u = new URL(d.url); return u.origin === SECOP_ORIGIN ? { id: d.id, name: d.name, path: u.pathname + u.search } : null; } catch { return null; }
      }).filter(Boolean);
      started = true; h.onReady?.(picked.length);
      if (!picked.length) { finished = true; stop(); h.onDone?.(); return; }
      e.source.postMessage({ type: 'radar:fetch', docs: picked }, SECOP_ORIGIN);
    } else if (e.data.type === 'radar:file' && started) {
      const d = e.data;
      const ok = d.ok && d.blob instanceof Blob && d.blob.size > 0;
      const name = String(d.name || 'documento').slice(0, 250);
      h.onFile?.({ id: String(d.id), name, ok, file: ok ? new File([d.blob], name, { type: d.blob.type || 'application/octet-stream' }) : undefined, error: d.error });
    } else if (e.data.type === 'radar:done' && started && !finished) {
      finished = true; stop(); h.onDone?.();
    }
  }
  function stop() { clearTimeout(timer); window.removeEventListener('message', onMsg); }
  window.addEventListener('message', onMsg);
  return { window: win, cancel: stop };
}
