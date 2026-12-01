// Puente con SECOP II en el navegador del usuario.
// SECOP bloquea las descargas automatizadas desde servidores (verificación anti-robots), pero en el
// navegador del usuario el botón «Descargar» funciona. El marcador «Enviar a Radar» usa esa misma sesión:
//   · Desde cualquier proceso en SECOP II: abre Radar, Radar abre o crea el caso y pide los documentos.
//   · Desde Radar («Traer documentos de SECOP»): Radar abre el expediente y espera el marcador.
// En ambos casos el marcador lista los documentos de la página, Radar elige los que sirven para la
// oferta y el marcador los descarga igual que el botón «Descargar» y se los entrega por postMessage.
// Radar los carga al caso y el análisis arranca solo. Sin credenciales, sin captchas, solo archivos
// públicos del expediente abierto.

export const SECOP_ORIGIN = import.meta.env?.VITE_SECOP_ORIGIN || 'https://community.secop.gov.co';

/** Código del marcador. Solo habla con la ventana de Radar (su origen exacto). */
export function bookmarkletCode(radarOrigin = location.origin) {
  const src = `(()=>{const R=${JSON.stringify(radarOrigin)};
if(location.origin!==${JSON.stringify(SECOP_ORIGIN)}){alert('Usa «Enviar a Radar» en la página de un proceso en SECOP II.');return}
const lit=s=>[...String(s||'').matchAll(/'([^']*)'/g)].map(m=>m[1]).join('');
const docs=[...document.querySelectorAll('a[id^="lnkDownloadLink"]')].map((a,i)=>({id:'p'+i,name:((a.closest('tr')||{}).cells||[{innerText:''}])[0].innerText.trim().slice(0,250),dl:lit(a.getAttribute('onclick'))})).filter(d=>/^\\/Public\\/Tendering\\/OpportunityDetail\\/DownloadFile\\?documentFileId=\\d+/.test(d.dl));
const RF=/^\\/Public\\/Archive\\/RetrieveFile\\/Index\\?DocumentId=\\d+[^'"<>\\s]*$/;
async function get(d){let p=d.path;if(!p){const x=docs.find(y=>y.id===d.id);if(!x)throw Error('no está en la página');const t=await (await fetch(x.dl,{credentials:'include'})).text();const m=t.match(/'(\\/Public\\/Archive\\/RetrieveFile\\/Index\\?[^']+)'/);if(!m)throw Error('SECOP no entregó el enlace');p=m[1]}
if(!RF.test(p))throw Error('ruta no permitida');const r=await fetch(p,{credentials:'include'});const b=await r.blob();if(!r.ok||/text\\/html/.test(b.type))throw Error('SECOP respondió '+r.status);return b}
const ready=t=>t.postMessage({type:'radar:secop-ready',href:location.href,docs:docs.map(d=>({id:d.id,name:d.name}))},R);
if(!window.__radarBridge){window.__radarBridge=1;addEventListener('message',async e=>{if(e.origin!==R||!e.data)return;window.__radarHeard=1;
if(e.data.type==='radar:receiver-ready'){ready(e.source);return}
if(e.data.type!=='radar:fetch')return;
for(const d of (e.data.docs||[]).slice(0,20)){try{const b=await get(d);e.source.postMessage({type:'radar:file',id:d.id,name:d.name,ok:true,blob:b},R)}catch(x){e.source.postMessage({type:'radar:file',id:d.id,name:d.name,ok:false,error:String(x&&x.message||x)},R)}}
e.source.postMessage({type:'radar:done'},R);document.title='✓ Enviado a Radar';})}
document.title='Enviando a Radar…';
const n=(location.search.match(/noticeUID=(CO1\\.NTC\\.\\d+)/i)||[])[1];
const open=()=>{if(!n){alert('Abre la página de detalle del proceso en SECOP II y vuelve a pulsar «Enviar a Radar».');return}if(!window.open(R+'/#/recibir/'+n,'radar-recibir'))alert('Tu navegador bloqueó la ventana de Radar: permite ventanas emergentes de community.secop.gov.co y vuelve a pulsar «Enviar a Radar».')};
const w=window.opener;
if(w&&!w.closed){window.__radarHeard=0;ready(w);setTimeout(()=>{if(!window.__radarHeard)open()},1500)}else open();})()`;
  return 'javascript:' + encodeURIComponent(src.replace(/\n/g, ''));
}

/**
 * Conecta con una ventana de SECOP: espera la lista del marcador, elige y recibe los archivos.
 * @param {Window|null} win ventana de SECOP (abierta por Radar o la que abrió a Radar)
 * @param {(pageDocs:{id:string,name:string}[]) => {id:string,name:string,url?:string}[]} choose
 * @param {{onReady?:(n:number)=>void,onFile?:(f:{id:string,name:string,ok:boolean,file?:File,error?:string})=>void,onDone?:Function,onTimeout?:Function}} h
 * @param {{hello?:boolean}} opts hello: Radar saluda primero (cuando SECOP abrió a Radar).
 */
export function connectSecop(win, choose, h = {}, { hello = false } = {}) {
  let started = false; let finished = false; let helloTimer = null;
  const timer = setTimeout(() => { if (!finished) { stop(); h.onTimeout?.(); } }, 10 * 60_000);
  function onMsg(e) {
    if (e.origin !== SECOP_ORIGIN || !e.data || typeof e.data !== 'object') return;
    if (win && e.source !== win) return;
    if (e.data.type === 'radar:secop-ready' && !started) {
      started = true; clearInterval(helloTimer);
      const pageDocs = (Array.isArray(e.data.docs) ? e.data.docs : []).map((d) => ({ id: String(d.id), name: String(d.name || '').slice(0, 250) })).filter((d) => d.name);
      const picked = choose(pageDocs).slice(0, 20).map((d) => {
        if (!d.url) return { id: d.id, name: d.name };
        try { const u = new URL(d.url); return u.origin === SECOP_ORIGIN ? { id: d.id, name: d.name, path: u.pathname + u.search } : null; } catch { return null; }
      }).filter(Boolean);
      h.onReady?.(picked.length);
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
  function stop() { clearTimeout(timer); clearInterval(helloTimer); window.removeEventListener('message', onMsg); }
  window.addEventListener('message', onMsg);
  if (hello && win) {
    let n = 0;
    const say = () => { try { win.postMessage({ type: 'radar:receiver-ready' }, SECOP_ORIGIN); } catch { /* ventana cerrada */ } if (++n > 30) clearInterval(helloTimer); };
    say(); helloTimer = setInterval(say, 1000);
  }
  return { window: win, cancel: stop };
}

/** Abre el expediente desde Radar y espera a que el usuario pulse «Enviar a Radar». */
export function pullFromSecop(url, choose, h = {}) {
  const win = window.open(url, 'radar-secop-expediente');
  if (!win) return { window: null, cancel() {} };
  return connectSecop(win, choose, h);
}
