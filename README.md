# Radar SECOP

Plataforma para proveedores del Estado colombiano: encuentra procesos vigentes de SECOP II afines a tu catálogo, crea alertas, abre casos de análisis, carga los documentos del expediente y obtén un dictamen de viabilidad con citas textuales y un informe Word.

Reimplementación productiva de la especificación funcional *Radar SECOP v26* (F01–F14) sobre **Supabase** (Auth, Postgres con RLS, Storage, Edge Functions, pg_cron) y un frontend estático (Vite) publicable en **Vercel** o **GitHub Pages**.

## Qué hace

| Módulo | Función |
|---|---|
| Inicio | Indicadores del día, candidatos afines, cierres próximos y análisis en curso |
| Explorar / Para mi perfil / Servicios profesionales | Búsqueda en Datos Abiertos SECOP II (`p6dx-8zbt`); «Para mi perfil» evalúa todos los vigentes y ordena los afines por viabilidad estimada; cada tarjeta muestra el estado de tu caso (descartado, en análisis, viable, oferta por aprobar…) y los descartados se ocultan |
| Ficha del proceso | Enlace público al expediente, documentos oficiales publicados (`dmgg-8hin`), hitos, calendario (.ics) y caso de análisis |
| Piloto automático | Al guardar el perfil (y cada 15 min) abre casos para los procesos vigentes afines al catálogo, estima su viabilidad (reglas + IA) y, con IA, revisa candidatos que solo coinciden por palabra clave |
| Análisis de viabilidad | Bandeja por colores; lectura de pliegos (PDF, Word, Excel, ZIP) que arranca sola al cargar; requisitos con cita y ubicación; dictamen y Word |
| Oferta con aprobación | Si el dictamen es viable (> 80 % con cobertura completa), Radar diligencia carta de presentación, anticorrupción, aportes, inhabilidades, experiencia, propuesta económica y checklist; la empresa aprueba, recibe el kit de presentación y registra el comprobante |
| Mi seguimiento | Estados (por revisar, preparando, presentada, descartado) y notas |
| Alertas | Reglas guardadas evaluadas cada hora contra el espejo de procesos vigentes, bandeja de avisos |
| Mi perfil | Catálogo de productos/servicios, datos jurídicos, financieros y de experiencia; asistente desde sitio web o PDF |
| Mi cuenta | Acceso oficial a SECOP II, exportar/importar JSON (incluye formato v26), contraseña, eliminar cuenta |

Radar **no** evade el CAPTCHA de SECOP II, **no** pide ni guarda credenciales de SECOP y **no** presenta ofertas: el proveedor descarga los documentos del portal, los carga en el caso, aprueba los borradores y presenta la oferta con su propia cuenta (la firma y el envío son del proponente).

## Estructura

```
src/                 Frontend (vanilla JS, módulos ES)
  shared/            Reglas compartidas con el backend: consulta SoQL, afinidad v2, dictamen
  lib/               Cliente Supabase, UI, extracción de texto, informe Word
  views/             Pantallas
supabase/
  migrations/        Modelo de datos, RLS, RPC, Storage y tareas programadas
  functions/         Edge Functions (Deno): signup, case-open, analyze, autopilot, sync-secop, profile-assist, account, health
docs/                Arquitectura, seguridad y reporte de QA
```

## Despliegue

1. **Base de datos**: aplica `supabase/migrations/0001..0004` en orden (`supabase db push` o el editor SQL).
2. **Funciones**: `supabase functions deploy <nombre> --no-verify-jwt` para las ocho funciones (cada una valida su propia sesión o el secreto de cron). En el proyecto actual, `autopilot`, `case-open` y `analyze` se publican como un cargador fijado a un commit de este repositorio (`import 'https://raw.githubusercontent.com/rafaelramosb/radar-secop/<sha>/supabase/functions/<nombre>/index.ts'`), de modo que el código desplegado es exactamente el del commit.
3. **IA (opcional, recomendado)**: `supabase secrets set ANTHROPIC_API_KEY=...` (y `ANTHROPIC_MODEL` si quieres fijar el modelo). Sin clave, el análisis usa lectura por patrones.
4. **Frontend**: `npm ci && npm run build`. Variables opcionales `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `BASE_PATH`.
   - Vercel: importa el repositorio; `vercel.json` fija build, salida y cabeceras de seguridad.
   - GitHub Pages: el flujo `.github/workflows/pages.yml` compila con `BASE_PATH=/radar-secop/` y publica.
5. Si publicas en otro dominio, añádelo a `ALLOWED_ORIGINS` (secreto de funciones, separado por comas).

## Desarrollo

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build
```
