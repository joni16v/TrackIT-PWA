# TrackIT PWA — Prototipo Funcional (Ingeniería de Software · ULA)

**Autor:** Jonathan Patiño Tamayo  
**Asignatura:** Ingeniería de Software — Actividad Integradora Final  
**Docente:** Julio César Cosgalla Escalante  

## Descripción
**TrackIT** es una Aplicación Web Progresiva (PWA) con arquitectura **offline-first**, trazabilidad de hardware mediante **códigos QR**, gestión de incidencias con **motor de SLA**, mantenimiento preventivo con alertas a 48 h, **analítica predictiva de fallas recurrentes** y **bitácora de auditoría inmutable**.

## Estructura del Repositorio
- `index.html`, `manifest.webmanifest`, `sw.js`: App Shell PWA instalable y Service Worker (Cache-First + Background Sync).
- `css/styles.css`: Diseño responsivo *mobile-first* y tablero gerencial.
- `js/core.js`: Lógica de negocio pura (RBAC, SLA, RN-01, RN-02, analítica predictiva, SHA-256, idempotencia y resolución de conflictos).
- `js/db.js`: Persistencia local real en **IndexedDB** (con respaldo automático en `localStorage`).
- `js/app.js`: Controlador UI, firma táctil HTML5 Canvas, generador de etiquetas QR en SVG y exportación CSV.
- `database/trackit_postgresql.sql`: Esquema físico completo en PostgreSQL 16 (3FN), incluyendo `BITACORA_AUDITORIA` inmutable, llaves de idempotencia, control de versión y política de retención de evidencias.
- `tests/trackit.test.mjs`: Suite automatizada de pruebas unitarias e integración (`CP-01` a `CP-16`).
- `tests/load_test_k6.js`: Escenario reproducible de pruebas de carga (250 usuarios virtuales, umbral `p95 < 2 s`).

## Ejecución Rápida
1. **Abrir localmente:** Abre `index.html` en Chrome, Edge o Firefox (o sirve la carpeta con `npx serve .` / Live Server para activar el Service Worker).
2. **Publicar en GitHub Pages:** Sube el contenido de `trackit-pwa/` a un repositorio público de GitHub y activa **Settings → Pages → Branch: main / root**. La PWA quedará accesible vía HTTPS con Service Worker activo.
3. **Ejecutar pruebas unitarias:** `node --test tests/trackit.test.mjs`
4. **Ejecutar prueba de carga reproducible:** `k6 run -e BASE_URL=http://localhost:3000 tests/load_test_k6.js`
