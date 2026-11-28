# Arquitectura de Radar SECOP

## Decisión

El paquete v26 proponía Azure (App Service, Functions, Cosmos/SQL, Blob, Key Vault). Para dejar la plataforma operando de inmediato y con costo inicial bajo se implementó el mismo modelo funcional sobre:

| Capa | Servicio | Motivo |
|---|---|---|
| Frontend | SPA estática (Vite, JS sin framework) en Vercel o GitHub Pages | Carga rápida, CDN global, sin servidor que mantener |
| Identidad | Supabase Auth (correo y contraseña) | Sesiones JWT, RLS por usuario |
| Datos | Postgres 17 con RLS | Modelo relacional, políticas por fila, triggers de integridad |
| Archivos | Supabase Storage, bucket privado `expedientes` | Carpeta por usuario, políticas por `auth.uid()` |
| Lógica de servidor | 7 Edge Functions (Deno) | Operaciones con privilegios, integración con Datos Abiertos e IA |
| Tareas | pg_cron + pg_net | Sincronización horaria, cola de análisis cada 5 min, limpieza |
| IA | API de Claude (opcional) | Extracción de requisitos con cita verificada; sin clave se usa lectura por patrones |

## Flujo de datos

```
Datos Abiertos SECOP II ──(SoQL, CORS)──► Navegador: Explorar / Para mi perfil / Servicios
        │
        └─(cada hora, sync-secop)──► secop_processes (espejo de vigentes)
                                         │
                                         ├─► reglas de alerta ─► notifications
                                         ├─► candidatos por catálogo ─► notifications
                                         └─► Inicio (indicadores y afines)

Usuario descarga del portal SECOP II ─► carga en el caso (Storage, carpeta propia)
        │ el navegador extrae texto (pdf.js, docx, xlsx, zip) y guarda segmentos con ubicación
        ▼
request_analysis (RPC) ─► cases.status = queued ─► analyze (inmediato o cron)
        │ verifica tipo real del archivo, lee segmentos, IA o patrones
        ▼
reports (requisitos con cita + ubicación, cobertura, dictamen) ─► Word en el navegador
```

## Modelo de datos

| Tabla | Contenido | Acceso |
|---|---|---|
| `profiles` | Datos del proveedor, catálogo (≤ 20), referencias de soporte, preferencias | Dueño |
| `saved_processes` | Seguimiento (≤ 100), estado y nota | Dueño |
| `alert_rules` | Filtros guardados (≤ 10), última ejecución | Dueño |
| `notifications` | Avisos (match, perfil, análisis, cierre); firma única por usuario; 200 más recientes | Dueño lee; solo puede marcar `read_at` |
| `secop_processes` | Espejo de procesos vigentes con texto normalizado (índice trigram) | Usuarios autenticados, solo lectura |
| `cases` | Caso de análisis por proceso (≤ 10 activos), estado, afinidad, documentos oficiales, confirmaciones | Dueño; solo puede editar `attestations` |
| `case_documents` | Archivos del expediente y soportes (≤ 40 por caso), texto extraído | Dueño |
| `reports` | Dictámenes (motor, modelo, cobertura, requisitos) | Dueño, solo lectura |
| `decisions` | Continuar, pausar, descartar con justificación | Dueño, vía RPC |
| `private.*` | Secreto de cron, contadores de límite de uso | Solo backend |

## Reglas de negocio (v26)

- **Afinidad v2**: requiere catálogo; relaciona la necesidad del objeto con un producto por conceptos (27 familias), frase exacta o coincidencia fuerte de términos. Bloquea falsos positivos (licencias de construcción, ambientales, pasajes; ofertas digitales frente a objetos físicos). No acredita viabilidad.
- **Dictamen**: cumplimiento acreditado = Σ peso cumple / Σ peso aplicable. *Proyecto viable (preliminar)* solo con cobertura completa (6 categorías, pliego, anexo técnico, estudios, cronograma, formatos, adendas, cuestionario e identidad confirmados), proceso abierto para oferta, > 80 % y ningún obligatorio incumplido o pendiente. Un obligatorio incumplido da *No viable*.
- **Citas verificadas**: cada requisito de la IA se descarta si su cita no aparece textualmente en el documento; un *cumple* sin evidencia textual del perfil o de un soporte baja a *pendiente*.

## Piloto automático y oferta (v2)

```
Guardar perfil ─► autopilot {run}           cron cada 15 min ─► autopilot (todos los usuarios con piloto)
        │  afinidad v2 sobre todos los vigentes del espejo (abiertos para oferta, ≥ 24 h al cierre)
        │  con IA: revisa candidatos solo por palabra clave (tabla ai_screenings, una vez por versión del perfil)
        ▼
cases (auto = true, hasta 15 activos) + estimate (reglas → IA) + aviso en la bandeja
        │  el proveedor carga pliego/soportes → request_analysis automático → analyze
        ▼
reports (dictamen) ── viable > 80 % y cobertura completa ──► offer_status = pending_approval + aviso
        │  offer_action: prepare (por excepción, con motivo) · approve (nombre de quien aprueba) · submit (comprobante) · withdraw
        ▼
Borradores .docx generados en el navegador + kit de presentación ─► el proponente presenta en SECOP II con su cuenta
```

- **Viabilidad estimada** (`src/shared/estimate.js`, compartido con el servidor): afinidad (30), habilitantes jurídicos (20, RUP según modalidad), experiencia (20), capacidad financiera (15), tiempo al cierre (10) y modalidad (5). Topes: sin afinidad ≤ 35 %; bloqueos (RUP exigido y no declarado) ≤ 45 %; solicitudes de información o plazo vencido ≤ 10 %. La IA refina el valor y los requisitos probables, pero no puede superar en más de 10 puntos un bloqueo objetivo.
- **Estado visible del caso** (`src/shared/casestate.js`): une estado de trabajo, dictamen, estimación y oferta en una etiqueta con color que aparece en todas las tarjetas.
- Un análisis que termina con archivos nuevos cargados durante la lectura vuelve solo a la cola.

## Operación

- `sync-secop` (minuto 7 de cada hora): descarga hasta 50 000 vigentes, actualiza el espejo, borra vencidos, ejecuta alertas, candidatos y recordatorios de cierre (≤ 3 días).
- `analyze` (cada 5 min): procesa un caso en cola; marca *requiere atención* los que lleven más de 30 min sin avanzar.
- `autopilot` (minutos 12, 27, 42 y 57): abre casos afines y completa estimaciones con IA.
- `health`: estado de Datos Abiertos, espejo e IA (visible en Mi cuenta).
