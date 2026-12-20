# TrackIT PWA — Prototipo funcional (Ingeniería de Software · ULA)

**Autor:** Jonathan Patiño Tamayo  
**Asignatura:** Ingeniería de Software (INGE00031) — Actividad integradora final  
**Docente:** Julio César Cosgalla Escalante  

## Descripción
**TrackIT** es una aplicación web progresiva (PWA) con enfoque **offline-first** para soporte técnico multisucursal: incidencias con **motor de SLA**, inventario con **códigos QR**, mantenimiento preventivo con alerta a 48 h, **análisis de fallas recurrentes** y **bitácora de auditoría** de solo inserción.

## Estructura del repositorio
- `index.html`, `manifest.webmanifest`, `sw.js`: PWA instalable y Service Worker (Cache-First y Background Sync).
- `css/styles.css`: diseño adaptable (móvil primero) y tablero.
- `js/core.js`: lógica de negocio (RBAC, SLA, RN-01, RN-02, fallas recurrentes, SHA-256, idempotencia, conflictos y KPIs).
- `js/db.js`: persistencia en **IndexedDB** (con respaldo en `localStorage`) y datos de ejemplo.
- `js/app.js`: interfaz, firma táctil (canvas), etiquetas QR en SVG y exportación CSV.
- `assets/icon.svg`: ícono de la aplicación.
- `database/trackit_postgresql.sql`: esquema físico para PostgreSQL 16 (3FN) con `BITACORA_AUDITORIA` de solo inserción.
- `tests/trackit.test.mjs`: pruebas automáticas (Node.js).
- `tests/load_test_k6.js`: escenario de carga en k6.

## Ejecución rápida
1. **Abrir:** abre `index.html` en Chrome, Edge o Firefox. Para activar el Service Worker sirve la carpeta con `npx serve .` o con Live Server.
2. **GitHub Pages (opcional):** en **Settings → Pages**, elige la rama `main` y la carpeta `/ (root)`.
3. **Pruebas automáticas:** `node --test tests/trackit.test.mjs`
4. **Prueba de carga:** `k6 run -e BASE_URL=http://localhost:3000 tests/load_test_k6.js` (requiere una API en `BASE_URL`).

## Estado de las pruebas
| Casos | Cómo se verifican | Estado |
|---|---|---|
| CP-01, 03, 04, 07, 08, 09, 14, 15 y 16 | Automáticos con `node --test` (más la prueba de integración INT-01) | Aprobados (10 de 10) |
| CP-02, 05, 06 y 13 | Manuales, en el navegador (demostración) | Por verificar en la demostración |
| CP-10 | Requiere ejecutar el script en PostgreSQL | Pendiente |
| CP-11 | `load_test_k6.js` necesita una API; el prototipo es solo cliente | Escenario listo, pendiente de ejecutar |
| CP-12 | RBAC y SHA-256 se verifican en CP-01 y CP-07; cifrado y TLS son de diseño | Parcial |
