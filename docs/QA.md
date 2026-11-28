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
