// Guía SECOP: ruta de participación, modalidades y fuentes oficiales.
export async function render(view) {
  view.innerHTML = `<div class="page-head"><h1>Guía SECOP</h1><p>Orientación general para participar en procesos de SECOP II. Las reglas de cada proceso las fija su pliego o invitación y sus adendas: ante cualquier diferencia, manda el expediente oficial.</p></div>
  <div class="grid2">
    <section class="panel stack"><div class="sec-title">Ruta de participación</div>
      <ol class="steps">
        <li><div><b>Afinidad.</b> Radar relaciona el objeto del proceso con tu catálogo y explica el motivo.</div></li>
        <li><div><b>Lectura documental.</b> Descarga del expediente el pliego o invitación, el anexo técnico, los estudios previos, el cronograma, los formatos y las adendas, y cárgalos al caso.</div></li>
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
}
