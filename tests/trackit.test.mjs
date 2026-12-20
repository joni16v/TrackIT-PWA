/**
 * TrackIT - Suite de Pruebas Automatizadas (Unitarias e Integración de Componentes)
 * Compatible con Node.js test runner (`node --test tests/trackit.test.mjs`) y adaptable a Jest/Vitest.
 * Automatiza CP-01, CP-03, CP-04, CP-07, CP-08, CP-09, CP-14, CP-15 y CP-16, y una prueba de integración (INT-01).
 * Los demás casos (CP-02, 05, 06, 10, 11, 12 y 13) dependen de la interfaz, de PostgreSQL o de un backend; ver README.md.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import Core from '../js/core.js';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

test('CP-01: Control de acceso por roles RBAC (RF-01)', () => {
  assert.equal(Core.hasPermission('Administrador', 'auditoria'), true);
  assert.equal(Core.hasPermission('Encargado', 'auditoria'), false);
  assert.equal(Core.hasPermission('Tecnico', 'close_ticket'), true);
  assert.equal(Core.hasPermission('Encargado', 'close_ticket'), false);
});

test('CP-03: Motor de SLA calcula plazos exactos (4h, 12h, 24h) y escalamiento RN-02 (RF-03)', () => {
  const base = '2026-12-15T10:00:00.000Z';
  assert.equal(Core.calculateSLADeadline(base, 'Critica'), '2026-12-15T14:00:00.000Z');
  assert.equal(Core.calculateSLADeadline(base, 'Alta'), '2026-12-15T22:00:00.000Z');
  assert.equal(Core.calculateSLADeadline(base, 'Media'), '2026-12-16T10:00:00.000Z');

  const status = Core.evaluateSLAStatus(
    { prioridad: 'Critica', estado: 'Asignado', sla_limite: '2026-12-15T14:00:00.000Z' },
    '2026-12-15T14:30:00.000Z'
  );
  assert.equal(status.met, false);
  assert.equal(status.escalated, true);
});

test('CP-07: Cierre de ticket aplica regla RN-01 (diagnóstico + evidencia SHA-256 + firma) (RF-07)', async () => {
  const invalid = Core.validateTicketClosure({
    diagnostico: 'Corto',
    evidenciaDespues: null,
    firmaDataUrl: '',
    prioridad: 'Critica'
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.errors.length, 3);

  const hash = await Core.computeSHA256('foto_resolucion_ok');
  const ev = Core.buildEvidenceRecord({ id_ticket: 'TCK-1', tipo: 'despues', nombre_archivo: 'ok.jpg', hash_integridad: hash });
  assert.equal(ev.cifrado_reposo, 'AES-256-GCM');
  assert.equal(ev.dias_retencion, 365);

  const valid = Core.validateTicketClosure({
    diagnostico: 'Se reemplazó disco duro SMART dañado y se verificó grabación.',
    evidenciaDespues: ev,
    firmaDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    prioridad: 'Critica'
  });
  assert.equal(valid.valid, true);
});

test('CP-08: Motor predictivo dispara alerta cuando un activo acumula >= 3 fallas en 60 días (RF-08)', () => {
  const now = '2026-12-15T12:00:00.000Z';
  const activos = [{ id_activo: 'ACT-1', id_sucursal: 'SUC-1', codigo_qr: 'QR-1', marca: 'Dahua', modelo: 'NVR4108', tipo: 'CCTV' }];
  const tickets = [
    { id_ticket: 'T1', id_activo: 'ACT-1', fecha_apertura: '2026-12-01T10:00:00.000Z' },
    { id_ticket: 'T2', id_activo: 'ACT-1', fecha_apertura: '2026-12-05T10:00:00.000Z' },
    { id_ticket: 'T3', id_activo: 'ACT-1', fecha_apertura: '2026-12-10T10:00:00.000Z' }
  ];
  const alerts = Core.runPredictiveAnalytics(tickets, activos, { nowIso: now });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].incidencias, 3);
});

test('CP-14: Reintento offline con backoff exponencial conserva datos sin pérdida (RF-04)', () => {
  const state = { tickets: [], processed_client_uuids: [] };
  const item = { client_uuid: Core.generateUUID(), operation: 'CREATE_TICKET', retry_count: 0, payload: { id_ticket: 'TCK-OFF-1' } };
  const r1 = Core.processSyncQueueItem(item, state, { simulateNetworkError: true });
  assert.equal(r1.status, 'RETRY_SCHEDULED');
  assert.equal(r1.retry_count, 1);
  assert.equal(r1.next_retry_seconds, 10);
});

test('CP-15: Prevención de duplicidad mediante llave de idempotencia client_uuid (RF-04)', () => {
  const state = { tickets: [], processed_client_uuids: [] };
  const sharedUuid = Core.generateUUID();
  const payload = { id_ticket: 'TCK-IDEM-1', prioridad: 'Alta', estado: 'Asignado' };

  const first = Core.processSyncQueueItem({ client_uuid: sharedUuid, operation: 'CREATE_TICKET', payload }, state);
  const second = Core.processSyncQueueItem({ client_uuid: sharedUuid, operation: 'CREATE_TICKET', payload }, state);

  assert.equal(first.status, 'SYNCED');
  assert.equal(second.status, 'DUPLICATE_SKIPPED');
  assert.equal(state.tickets.length, 1);
});

test('CP-16: Resolución de conflictos por versión optimista preserva evidencias y fusiona diagnóstico (RF-04)', () => {
  const state = {
    tickets: [{
      id_ticket: 'TCK-CONF-1',
      estado: 'En proceso',
      diagnostico: 'Edición remota en servidor v2',
      version: 2,
      evidencias: [{ id_evidencia: 'EV-SRV', hash_integridad: 'aaa111' }]
    }],
    processed_client_uuids: []
  };

  const res = Core.processSyncQueueItem({
    client_uuid: Core.generateUUID(),
    operation: 'UPDATE_TICKET',
    base_version: 1,
    payload: {
      id_ticket: 'TCK-CONF-1',
      diagnostico: 'Nota técnica capturada sin señal',
      evidencias: [{ id_evidencia: 'EV-OFF', hash_integridad: 'bbb222' }]
    }
  }, state);

  assert.equal(res.status, 'CONFLICT_RESOLVED');
  assert.equal(res.new_version, 3);
  assert.equal(state.tickets[0].evidencias.length, 2);
  assert.match(state.tickets[0].diagnostico, /Fusión offline/);
});

test('CP-04: Ticket creado sin conexión queda en cola y se sincroniza al reconectar (RF-04)', () => {
  const state = { tickets: [], processed_client_uuids: [] };
  const item = { client_uuid: Core.generateUUID(), operation: 'CREATE_TICKET', retry_count: 0, payload: { id_ticket: 'TCK-OFF-1', prioridad: 'Media', estado: 'Asignado' } };

  const sinRed = Core.processSyncQueueItem(item, state, { simulateNetworkError: true });
  assert.equal(sinRed.status, 'RETRY_SCHEDULED');
  assert.equal(state.tickets.length, 0);

  const conRed = Core.processSyncQueueItem(item, state);
  assert.equal(conRed.status, 'SYNCED');
  assert.equal(state.tickets.length, 1);
  assert.equal(state.tickets[0].sincronizado, true);
});

test('CP-09: KPIs ejecutivos (MTTR, % de SLA y backlog) con los datos de ejemplo (RF-09)', async () => {
  globalThis.self = globalThis;
  await import('../js/db.js');
  const seed = globalThis.TrackITDB.getInitialSeed();
  assert.equal(seed.sucursales.length, 4);
  assert.equal(seed.activos.length, 6);
  assert.equal(seed.tickets.length, 6);
  assert.equal(seed.mantenimientos.length, 3);

  const k = Core.computeKPIs(seed.tickets, seed.sucursales);
  assert.equal(k.total, 6);
  assert.equal(k.abiertos, 2);
  assert.equal(k.cerrados, 4);
  assert.equal(k.sla_cumplimiento_pct, 100);
  assert.ok(Math.abs(k.mttr_horas - 3.72) < 0.02);
  assert.deepEqual(k.backlog_por_zona, { Norte: 1, Poniente: 1 });
});

test('INT-01: Los 55 identificadores que usa app.js existen en index.html (integración DOM-controlador)', () => {
  const html = leer('../index.html');
  const app = leer('../js/app.js');
  const usados = new Set([...app.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]));
  const faltantes = [...usados].filter((id) => !html.includes('id="' + id + '"'));
  assert.deepEqual(faltantes, []);
  assert.equal(usados.size, 55);
});
