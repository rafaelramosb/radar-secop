# Seguridad de Radar SECOP

## Principios

1. Radar no evade el CAPTCHA de SECOP II, no pide ni almacena credenciales del portal y no presenta ofertas.
2. Cada usuario solo ve y modifica lo suyo: RLS en todas las tablas, políticas con `(select auth.uid())`.
3. Lo que define un resultado (estado del caso, dictamen, decisiones) solo lo escribe el backend.
4. Ningún secreto llega al navegador: la clave pública de Supabase es la única en el frontend; la clave de servicio, la de IA y el secreto de cron viven en el servidor.

## Controles implementados

| Riesgo | Control |
|---|---|
| Acceso a datos de otro usuario | RLS por `user_id`; Storage con carpeta = `auth.uid()`; funciones verifican propiedad antes de actuar |
| Falsificar un dictamen o cambiar el estado de un caso | Sin `insert/update` sobre `reports` y `decisions` para `authenticated`; en `cases` solo la columna `attestations`; trigger `guard_case_update`; RPC `record_decision` y `request_analysis` (SECURITY DEFINER con verificación de dueño) |
| Abuso de recursos | Límites por trigger (100 guardados, 10 alertas, 10 casos activos, 40 documentos); límites de uso por función (registro 5/h por IP y 300/día, análisis 15/h, asistente 20/h, consulta de alertas 20/h, apertura de casos 80/h); el limitador falla cerrado |
| Invocación falsa de tareas programadas | Cabecera `x-cron-secret` de 64 caracteres validada por RPC contra `private.app_secrets` (probado: 401 con secreto falso) |
| Archivos maliciosos o disfrazados | Lista de tipos permitidos en el bucket (20 MiB); validación de firma (magic bytes) en el navegador y de nuevo en el servidor antes de leer; texto extraído en el cliente, nunca se ejecuta |
| SSRF en el asistente web | Solo HTTPS puerto 443, sin credenciales en URL, resolución DNS y bloqueo de rangos privados, link-local, CGNAT y multicast en cada redirección, máximo 4 saltos y 1,5 MB |
| Inyección de instrucciones a la IA | Los documentos y el perfil se envían delimitados como datos sin autoridad; la salida se valida contra el esquema, las citas contra el texto real y la evidencia contra el perfil o los soportes |
| Inyección SoQL | Valores entre comillas con escape de `'`, UNSPSC y montos validados (pruebas unitarias) |
| XSS | Todo dato externo pasa por `esc()`; CSP `script-src 'self'` sin `unsafe-eval`; enlaces del expediente restringidos a dominios de SECOP |
| CSV con fórmulas | Celdas que empiezan por `= + - @` se neutralizan |
| Clickjacking y cabeceras | `frame-ancestors 'none'`, `X-Frame-Options DENY`, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP (Vercel); CSP también en `<meta>` para hosts estáticos |
| CORS | Lista de orígenes permitidos (Vercel del proyecto, GitHub Pages del dueño, localhost) más `ALLOWED_ORIGINS` |
| Eliminación de cuenta | Requiere escribir ELIMINAR; borra archivos de Storage y el usuario (cascada en todas las tablas) |
| Oferta | El cliente no puede escribir `offer_status` ni `estimate` (sin permiso de columna); solo la RPC `offer_action` con verificación de dueño, motivo o nombre del aprobador y transición válida (por aprobar → aprobada → presentada). Una oferta presentada no se puede descartar. Radar nunca recibe credenciales de SECOP II ni envía ofertas |
| Revisión con IA | `ai_screenings` solo la escribe el servidor; el usuario solo lee las suyas. Las descripciones de procesos y el perfil se envían como datos sin autoridad |
| Código desplegado | Las funciones cargadas desde GitHub se fijan a un SHA de commit (inmutable), no a una rama |
| Contraseñas | Mínimo 10 caracteres con letras y números; registro mediante función con límites de uso |

## Pendientes recomendados para el dueño

- Configurar SMTP propio en Supabase Auth (Resend, SES, etc.) para recuperación de contraseña a cualquier correo; el SMTP por defecto solo envía a miembros del equipo.
- Activar *Leaked password protection* en Auth (plan Pro).
- La clave `ANTHROPIC_API_KEY` ya está configurada como secreto de funciones; rótala desde la consola de Anthropic si se expone.
- Si se publica en un dominio propio, agregarlo a `ALLOWED_ORIGINS` y a la URL del sitio en Auth.
- Revisar periódicamente los asesores de seguridad de Supabase (hoy solo señalan las dos RPC SECURITY DEFINER, intencionales).
