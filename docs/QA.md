# Reporte de QA · Radar SECOP

Fecha: 28 de noviembre de 2026. Entorno: backend de producción (Supabase `dnjstdxcnnyettvsucxt`, Datos Abiertos en vivo), frontend compilado servido localmente, Chromium (Playwright) en escritorio 1360×900 y móvil 390×844 en modo oscuro.

## Resultado

| Suite | Resultado |
|---|---|
| Pruebas unitarias de reglas (`npm test`): SoQL, enlaces, tipos de documento, fechas, afinidad, dictamen | 9/9 |
| Extremo a extremo (matriz F01–F14 + móvil + errores JS) | 29/29 |
| Pruebas de seguridad contra el backend | 8/8 |

## Extremo a extremo

| Caso | Resultado |
|---|---|
| Registro rechaza contraseña débil; registro e ingreso llevan a Mi perfil | Pasa |
| F04 Guardar perfil con catálogo; Para mi perfil explica afinidad (18 afines de 24) | Pasa |
| Filtro «solo correspondencia suficiente» oculta candidatos | Pasa |
| F01 Búsqueda con dos términos y presupuesto (máx. 24 por página) | Pasa |
| F13 Exportar CSV | Pasa |
| F06 Guardar con la estrella; estado y nota persisten | Pasa |
| F07 Crear alerta desde la búsqueda; regla con última consulta; bandeja con avisos | Pasa |
| F02 Disponibilidad «Todos» consulta históricos | Pasa |
| F03 Ficha con enlace al expediente oficial | Pasa |
| F08 Caso abierto con revisión inicial y documentos oficiales | Pasa |
| F10 Cargar pliego PDF con lectura de texto; adjuntar soporte a un requisito | Pasa |
| F09 Dictamen con fuentes, brechas y pendientes; 8 requisitos citados con ubicación | Pasa |
| Informe Word descargable (.docx válido) | Pasa |
| F11 Justificación mínima; pausar con justificación | Pasa |
| Bandeja de análisis; Inicio con indicadores (2.227 vigentes) | Pasa |
| F13 Exportar cuenta en JSON; F14 acceso oficial a SECOP II; Guía | Pasa |
| Móvil sin desbordamiento horizontal en las 9 secciones | Pasa |
| Sin errores de JavaScript en toda la sesión | Pasa |

## Seguridad

| Prueba | Resultado esperado | Obtenido |
|---|---|---|
| Invocar `sync-secop` con secreto de cron falso | 401 | 401 |
| Insertar un dictamen desde el cliente | Rechazo RLS | 403 |
| Cambiar `cases.status` desde el cliente | Rechazo | 403 |
| Leer el espejo sin sesión | Rechazo | 401 |
| Solicitar análisis sin documentos | Error claro | «Carga al menos un documento…» |
| Asistente web hacia 169.254.169.254 | Bloqueo SSRF | Bloqueado |
| Registro con contraseña débil | 400 | 400 |
| CORS desde origen no permitido | Sin eco del origen | Origen por defecto |

## Piloto automático, estados y oferta (v2 · 28 nov 2026)

| Caso | Resultado |
|---|---|
| Guardar perfil ejecuta el piloto: revisó 2.215 vigentes, 23 afines abiertos para oferta, abrió 8 casos con viabilidad estimada | Pasa |
| Bandeja con leyenda de colores, viabilidad estimada en cada caso, etiqueta «Automático» y filtros por estado | Pasa |
| La IA completa las estimaciones y la bandeja se refresca sola | Pasa |
| Para mi perfil revisa todos los vigentes (57 afines) y muestra viabilidad estimada o estado del caso en cada tarjeta | Pasa |
| Ficha con viabilidad estimada, bloqueos, fortalezas, riesgos y requisitos probables | Pasa |
| Cargar el pliego lanza el análisis sin pulsar botones; dictamen documental generado | Pasa |
| Borradores por aprobar, paquete Word (8 secciones), aprobación con nombre, kit de 10 pasos, registro de presentación | Pasa |
| Mi seguimiento queda en «Oferta presentada»; la bandeja la marca en verde | Pasa |
| Descartados ocultos por defecto; al mostrarlos la tarjeta dice «Descartado» | Pasa |
| El cliente no puede cambiar `offer_status` (403) ni escribir revisiones de IA (403) | Pasa |
| Móvil sin desbordamiento; sin errores de JavaScript | Pasa |
| Pruebas unitarias de estimación y estado del caso | 8/8 |

Hallazgos corregidos: la lista no se refrescaba al cerrar la ficha (ahora se recarga); un caso con oferta presentada podía descartarse (bloqueado en la RPC y oculto en la interfaz); procesos en fase de observaciones ahora advierten que aún no reciben ofertas.

## v3 · 30 nov 2026 · Etapas, resúmenes por documento y correcciones de producción

Resultado en el sitio publicado: 34/34 (piloto, etapas, filtros, oferta) y 29/29 (F01–F14); 20/20 pruebas unitarias.

Errores encontrados en los registros de Supabase y corregidos:
- 56 llamadas a IA rechazadas por «credit balance too low» (cuenta de Anthropic sin saldo): ahora un disyuntor pausa la IA, la app sigue con reglas y «Mi cuenta» muestra el motivo.
- `sync-secop` terminó con «CPU Time exceeded» (HTTP 546): reglas de alerta precompiladas sobre el texto ya normalizado, fases separadas (espejo y alertas) y el descubrimiento por perfil quedó solo en el piloto.
- Falsos positivos del piloto (p. ej. capacitación a mineros o licencias Adobe para una empresa de analítica IBM SPSS): los conceptos amplios ahora exigen un término de dominio en común; el piloto retira los casos automáticos no tocados que dejan de ser afines.
- «Para mi perfil» conservaba términos de un perfil anterior: ahora siguen siempre al perfil guardado.

## Defectos encontrados y corregidos en QA

1. El inicio mostraba 1.000 vigentes en lugar de 2.227 (tope de 1.000 filas de PostgREST): ahora pagina en paralelo.
2. En móvil las tarjetas desbordaban el ancho (columna implícita de grid): corregido en `.stack` y `.list`.
3. Un segundo evento de sesión o un `hashchange` tardío volvía a dibujar Mi perfil y borraba lo que el usuario estaba escribiendo: el arranque y el enrutador ahora ignoran repeticiones.
4. Una búsqueda lenta podía sobrescribir una más reciente: se descartan respuestas obsoletas.
5. La estrella de guardado no se actualizaba si la lista se redibujaba durante el guardado.
6. Falsos positivos de afinidad («licencias de construcción», «pasajes») y un falso negativo (licencias de software para ANLA): reglas ajustadas y cubiertas por pruebas.
7. La lectura por patrones no mostraba qué parte del perfil o qué soporte se relacionaba con cada requisito: ahora lo muestra sin declarar cumplimiento.

## Limitaciones conocidas

- Sin `ANTHROPIC_API_KEY` el análisis usa patrones: identifica requisitos con cita pero deja el cumplimiento como pendiente (nunca «viable»).
- La descarga de documentos desde SECOP II exige CAPTCHA: el usuario los descarga del portal y los carga en el caso.
- PDF escaneados sin texto requieren OCR previo.
- Recuperación de contraseña por correo requiere configurar SMTP propio.

## v4 · 30 nov 2026 · Estado oficial, resultado y competencia

Resultado en producción (Vercel): 29/29 (F01–F14), 34/34 (piloto, etapas, oferta), 27/27 pruebas unitarias; ficha sin desbordamiento en móvil.

- Proceso SED-OTIC-CD-005-2026 (soporte IBM SPSS Statistics, contratación directa): Radar lo mostraba «Afín · Documentos». Ahora consulta el registro de contratos electrónicos y muestra «Ganado por tu empresa · INFORMESE SAS» ($62.980.949, en ejecución) cuando INFORMESE está registrada como empresa del grupo; si no, «Adjudicado a INFORMESE SAS».
- Estados oficiales: recibe ofertas, observaciones, manifestación de interés, cierre vencido, en evaluación, seleccionado, adjudicado, ganado, cancelado, suspendido, contratación directa, acuerdo marco y estudio de mercado. Los que ya no reciben ofertas no piden documentos ni estiman viabilidad.
- Flujo por modalidad (Ley 1150 de 2007, Decreto 1082 de 2015, guías de Colombia Compra Eficiente) con la etapa actual marcada.
- Antecedentes: quién gana contratos similares (búsqueda de texto completo en contratos electrónicos, 3 años). Para IBM SPSS: INFORMESE SAS 37 contratos.
- Documentos del expediente agrupados en «para ofertar», «referencia» y «ejecución del contrato», con lo que contiene cada uno.
- SECOP II bloquea la descarga automatizada de archivos (verificación anti-robots de Azure, HTTP 403 desde el servidor). Radar no la evade: el usuario descarga con un clic y carga; Radar resume y cruza con el perfil.
- Piloto: no abre contratación directa; cada 12 h revisa el estado oficial de los casos, retira los automáticos sin trabajo cuando el proceso se cierra y avisa cuando una oferta se adjudica.
- Corregido: el botón «Recargar» usaba un manejador en línea bloqueado por la CSP; tras una publicación nueva la app recarga sola si falta un fragmento de la versión anterior.
- Migración 0005 aplicada (resúmenes por documento, estado de IA, resultado oficial, empresas del grupo).

## v5 · 30 nov 2026 · «Enviar a Radar»: documentos de SECOP sin descargar ni cargar

- Prueba real en el navegador del usuario (proceso A-SAMC-108-2026, Aeropuerto Matecaña): Radar abrió el expediente, el marcador listó 22 documentos de la página, Radar eligió los necesarios para ofertar y recibió 12 archivos; se cargaron y el análisis corrió solo.
- Corregido en esa prueba: SECOP entrega `.doc` y `.xlsx` con tipo genérico y el almacenamiento los rechazaba (ahora el tipo se fija por extensión); prioridad pliego → estudios previos → anexo técnico → formatos; «EP» se reconoce como estudios previos; matriz de riesgos, SDP, cotizaciones y RUP de cotizantes quedan como referencia.
- Prueba de extremo a extremo con un SECOP simulado (mismo HTML y rutas que el portal): desde la página del proceso, «Enviar a Radar» abre Radar, identifica el proceso por el noticeUID, abre el caso, recibe el archivo y lo carga (tipo `application/pdf`), sin errores de JavaScript.

## v6 · 30 nov 2026 · Procesos cerrados, ofertas propias e historial

- Procesos adjudicados, ganados, ofertados, cancelados o de contratación directa: la ficha muestra «Cerrado en SECOP II» con el contratista y ya no ofrece Continuar, Pausar ni Marcar no viable; el recorrido de 7 pasos queda cerrado o completo (ganado).
- Las listas (Explorar, Para mi perfil, Inicio, Mi seguimiento) consultan por lotes los contratos firmados y las ofertas de tu empresa: «Ganado por tu empresa · INFORMESE SAS», «Adjudicado a X», «Ofertaste · en evaluación» u «Ofertaste · adjudicado a X».
- Nueva sección **Historial SECOP**: ofertas de la empresa y su grupo (3 años) con resultado, contratos firmados y contratos por renovar. Para Cala/INFORMESE: 55 contratos, 5 por renovar en los próximos 4 meses.
- El piloto incluye las ofertas propias al revisar cada 12 h el estado de los casos y avisa cuando una oferta se gana o se pierde.
- Pruebas unitarias: 28/28.

## v7 · 2 dic 2026 · Resumen detallado por documento y «Lo que piden en esta oferta»

- Cada documento cargado muestra **qué se contrata** (el objeto en palabras de la entidad), un resumen y **lo que pide**, agrupado en alcance, componentes técnicos y licencias, soporte y niveles de servicio, entregables, personal, experiencia, capacidad financiera, documentos, puntaje y garantías/plazo/pago, con su página.
- En las secciones técnicas (especificaciones, alcance, obligaciones, entregables) cada numeral se presenta con sus literales; los formatos de la oferta y los riesgos a cargo del contratista se listan aparte.
- Cada exigencia se cruza con el perfil: «Lo cubres» (producto del catálogo o dato que la respalda), «Parcial», «No está en tu perfil», «Por aportar» o «Informativo». Los indicadores financieros se comparan con los registrados (p. ej. «endeudamiento: exigen ≤ 0,51, tienes 0,45 ✓»).
- Arriba del caso, **Lo que piden en esta oferta** consolida el objeto y las exigencias de todos los documentos, sin duplicados, con la cobertura del perfil.
- Con IA el resumen sigue el mismo esquema y se valida (categorías, estados, ubicaciones y productos del catálogo); sin IA lo hace el motor de reglas.
- Word 97-2003 (.doc), también dentro de ZIP, ahora se lee; si no tiene texto legible, se describe por su nombre.
- Prueba con el pliego real del Aeropuerto Matecaña (72 páginas): objeto exacto, 15 exigencias técnicas con literales, indicadores comparados, 9 documentos por aportar y 6 formatos. Pruebas unitarias: 34/34.

## v8 · 3 dic 2026 · Resúmenes v5, cruce más estricto y pausa respetada

- PDF unido en líneas lógicas; membretes, direcciones y «Página X de Y» repetidos fuera. En anexos técnicos cada numeral es una exigencia con sus literales; los rótulos de tabla («Marca y Modelo») se completan con su dato.
- El cruce con el perfil ignora palabras funcionales («con», «los», «del») y una palabra suelta solo cuenta como «Parcial» si está en el **nombre** del producto del catálogo o si coinciden dos o más palabras con habilidades, actividad o certificaciones. Ejemplo DIAN (mantenimiento de infraestructura IBM) frente a un perfil de analítica: antes «75 parciales», ahora la mayoría «No está en tu perfil», que es lo correcto.
- Corrección: una pausa o un «no viable» registrado mientras el análisis termina ya no se sobrescribe con «Informe disponible».
- Móvil: el kit de presentación con enlaces largos ya no desborda la ficha (390 px sin desplazamiento horizontal).
- Regresión en producción: e2e 29/29, automatización 34/34, unitarias 37/37, sin errores de JavaScript.
