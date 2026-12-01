// Guía SECOP: conexión con SECOP II, ruta de participación, modalidades y fuentes oficiales.
import { bookmarkletCode } from '../lib/secopbridge.js';
import { $, esc, toast } from '../lib/ui.js';

export async function render(view) {
  view.innerHTML = `<div class="page-head"><h1>Guía SECOP</h1><p>Orientación general para participar en procesos de SECOP II. Las reglas de cada proceso las fija su pliego o invitación y sus adendas: ante cualquier diferencia, manda el expediente oficial.</p></div>
  <section class="panel stack pull-box" style="margin-bottom:14px"><div class="sec-title" style="margin:0">Conecta SECOP II con Radar (una sola vez)</div>
    <p style="margin:0">SECOP II no deja que un servidor descargue sus archivos, pero tu navegador sí. Con el marcador <b>«Enviar a Radar»</b>, Radar trae los documentos del expediente directamente al caso: no descargas ni cargas nada, y el análisis arranca solo.</p>
    <ol style="margin:0;padding-left:18px;display:grid;gap:4px">
      <li>Muestra la barra de marcadores del navegador (Ctrl+Shift+B en Windows, Cmd+Shift+B en Mac).</li>
      <li>Arrastra este botón a la barra: <a class="btn sm pri" id="gd-bm" href="${esc(bookmarkletCode())}">Enviar a Radar</a></li>
      <li>En cualquier proceso de SECOP II, pulsa «Enviar a Radar». Radar abre el caso, elige pliego, estudios previos, anexos, formatos y adendas, los carga y los analiza.</li>
      <li>Desde la ficha de un caso también puedes pulsar «Traer documentos de SECOP».</li>
    </ol>
    <p class="small muted" style="margin:0">El marcador funciona en tu propio navegador, solo descarga los archivos públicos del proceso abierto y no usa tus credenciales de SECOP II. Si SECOP te pide verificar que eres humano, hazlo y vuelve a pulsarlo. Permite ventanas emergentes de community.secop.gov.co.</p>
  </section>
  <div class="grid2">
    <section class="panel stack"><div class="sec-title">Ruta de participación</div>
      <ol class="steps">
        <li><div><b>Afinidad.</b> Radar relaciona el objeto del proceso con tu catálogo y explica el motivo.</div></li>
        <li><div><b>Lectura documental.</b> Con «Enviar a Radar» o «Traer documentos de SECOP», Radar carga el pliego o invitación, el anexo técnico, los estudios previos, los formatos y las adendas, resume cada uno y lo cruza con tu perfil.</div></li>
        <li><div><b>Dictamen.</b> Radar identifica requisitos con cita y ubicación, los contrasta con tu perfil y soportes y genera el informe Word.</div></li>
        <li><div><b>Preparación.</b> Reúne formatos y soportes; adjunta en el caso lo que el análisis marque como pendiente.</div></li>
        <li><div><b>Validación de la empresa.</b> Revisa anexos, precio, vigencias, firmas, adendas y facultades del representante.</div></li>
        <li><div><b>Presentación en SECOP II.</b> Con tu cuenta de proveedor diligencia el cuestionario, adjunta los documentos y confirma el envío antes del cierre.</div></li>
        <li><div><b>Seguimiento.</b> Conserva el comprobante y revisa observaciones, evaluaciones, adjudicación y notificaciones en el portal.</div></li>
      </ol></section>
    <section class="panel stack"><div class="sec-title">Modalidades más frecuentes</div>
      <div class="scroll-x"><table class="t"><thead><tr><th>Modalidad</th><th>Qué tener en cuenta</th></tr></thead><tbody>
        <tr><td>Mínima cuantía</td><td>Plazos cortos. Normalmente no exige RUP y se adjudica a la oferta de menor precio que cumpla.</td></tr>
        <tr><td>Selección abreviada de menor cuantía</td><td>Suele exigir RUP. Puede haber manifestación de interés previa y sorteo si hay muchos interesados.</td></tr>
        <tr><td>Selección abreviada · subasta inversa</td><td>Bienes y servicios de características técnicas uniformes; la evaluación es por precio con lances a la baja.</td></tr>
        <tr><td>Licitación pública</td><td>Requisitos habilitantes y ponderables; observaciones al proyecto de pliego, audiencias y garantía de seriedad.</td></tr>
        <tr><td>Concurso de méritos</td><td>Consultoría e interventoría: se califican experiencia y equipo; el precio no otorga puntaje.</td></tr>
        <tr><td>Régimen especial</td><td>La entidad aplica su propio manual de contratación; lee con cuidado los términos de referencia.</td></tr>
        <tr><td>Solicitud de información</td><td>Estudio de mercado: responder no adjudica, pero te da visibilidad ante la entidad.</td></tr>
      </tbody></table></div>
      <p class="small muted">Orientación general. Los requisitos, plazos y garantías de cada proceso son los del pliego vigente.</p></section>
    <section class="panel stack"><div class="sec-title">Contratos y empleo público</div>
      <p>SECOP II publica procesos de contratación estatal: compra de bienes, obras y servicios, incluidos los contratos de prestación de servicios profesionales. El valor publicado es el presupuesto total del contrato, no un salario.</p>
      <p>Los empleos públicos de carrera se proveen por concurso de méritos de la Comisión Nacional del Servicio Civil (CNSC), no por SECOP.</p></section>
    <section class="panel stack"><div class="sec-title">Fuentes oficiales</div>
      <ul style="margin:0;padding-left:18px;display:grid;gap:6px">
        <li><a href="https://community.secop.gov.co/STS/Users/Login/Index" target="_blank" rel="noopener">SECOP II · ingreso de proveedores</a></li>
        <li><a href="https://www.colombiacompra.gov.co" target="_blank" rel="noopener">Colombia Compra Eficiente (ANCP-CCE)</a>: guías, manuales y documentos tipo</li>
        <li><a href="https://www.datos.gov.co/resource/p6dx-8zbt.json?$limit=5" target="_blank" rel="noopener">Datos Abiertos · SECOP II Procesos de Contratación</a> (fuente de Radar)</li>
        <li><a href="https://www.datos.gov.co/resource/dmgg-8hin.json?$limit=5" target="_blank" rel="noopener">Datos Abiertos · SECOP II Archivos</a> (catálogo de documentos)</li>
        <li><a href="https://www.cnsc.gov.co" target="_blank" rel="noopener">Comisión Nacional del Servicio Civil</a>: concursos de empleo público</li>
      </ul>
      <p class="small muted">Datos Abiertos puede tener rezagos frente al portal. La entidad y el expediente vigente determinan el estado del proceso.</p></section>
  </div>`;
  $('#gd-bm', view)?.addEventListener('click', (e) => { e.preventDefault(); toast('Arrástralo a tu barra de marcadores y úsalo en la página del proceso en SECOP II.'); });
}
