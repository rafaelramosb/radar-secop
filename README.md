# Radar SECOP

Plataforma para proveedores del Estado colombiano: encuentra procesos vigentes de SECOP II afines a tu catálogo, crea alertas, abre casos de análisis, carga los documentos del expediente y obtén un dictamen de viabilidad con citas textuales y un informe Word.

Reimplementación productiva de la especificación funcional *Radar SECOP v26* (F01–F14) sobre **Supabase** (Auth, Postgres con RLS, Storage, Edge Functions, pg_cron) y un frontend estático (Vite) publicable en **Vercel** o **GitHub Pages**.

## Qué hace

| Módulo | Función |
|---|---|
| Inicio | Indicadores del día, candidatos afines, cierres próximos y análisis en curso |
| Explorar / Para mi perfil / Servicios profesionales | Búsqueda en Datos Abiertos SECOP II (`p6dx-8zbt`) con filtros, afinidad explicada, CSV, guardado y alertas |
| Ficha del proceso | Enlace público al expediente, documentos oficiales publicados (`dmgg-8hin`), hitos, calendario (.ics) y caso de análisis |
| Análisis de viabilidad | Lectura de pliegos (PDF, Word, Excel, ZIP), requisitos con cita y ubicación, contraste con perfil y soportes, dictamen y Word |
| Mi seguimiento | Estados (por revisar, preparando, presentada, descartado) y notas |
| Alertas | Reglas guardadas evaluadas cada hora contra el espejo de procesos vigentes, bandeja de avisos |
| Mi perfil | Catálogo de productos/servicios, datos jurídicos, financieros y de experiencia; asistente desde sitio web o PDF |
| Mi cuenta | Acceso oficial a SECOP II, exportar/importar JSON (incluye formato v26), contraseña, eliminar cuenta |

Radar **no** evade el CAPTCHA de SECOP II, **no** pide ni guarda credenciales de SECOP y **no** presenta ofertas: el proveedor descarga los documentos del portal, los carga en el caso y presenta su oferta con su propia cuenta.

## Estructura

```
src/                 Frontend (vanilla JS, módulos ES)
  shared/            Reglas compartidas con el backend: consulta SoQL, afinidad v2, dictamen
  lib/               Cliente Supabase, UI, extracción de texto, informe Word
  views/             Pantallas
supabase/
  migrations/        Modelo de datos, RLS, RPC, Storage y tareas programadas
  functions/         Edge Functions (Deno): signup, case-open, analyze, sync-secop, profile-assist, account, health
docs/                Arquitectura, seguridad y reporte de QA
```

## Despliegue

1. **Base de datos**: aplica `supabase/migrations/0001..0003` en orden (`supabase db push` o el editor SQL).
2. **Funciones**: `supabase functions deploy <nombre> --no-verify-jwt` para las siete funciones (cada una valida su propia sesión o el secreto de cron).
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
