/**
 * TrackIT - Escenario Reproducible de Pruebas de Carga y Estrés (k6)
 * Vinculado a: RNF-01 (p95 < 2 s con 250 usuarios concurrentes), RNF-02 (Disponibilidad >= 99.5%)
 * y RNF-06 (Escalabilidad hasta 1,500 sucursales).
 *
 * Ejecución reproducible:
 *   k6 run -e BASE_URL=https://api.trackit.local tests/load_test_k6.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '1m', target: 50 },   // Calentamiento progresivo
    { duration: '2m', target: 250 },  // Carga nominal concurrente (RNF-01)
    { duration: '2m', target: 250 },  // Sostenimiento para validar estabilidad (RNF-02)
    { duration: '1m', target: 400 },  // Pico de estrés multisucursal (RNF-06)
    { duration: '1m', target: 0 }     // Enfriamiento
  ],
  thresholds: {
    http_req_duration: ['p(95)<2000', 'p(99)<3500'], // RNF-01: p95 < 2 s
    http_req_failed: ['rate<0.005']                  // RNF-02: error < 0.5% (>= 99.5% éxito)
  }
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export default function () {
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer demo-jwt-token'
  };

  // 1. Consulta de inventario por código QR (RF-05)
  const resAsset = http.get(`${BASE_URL}/api/v1/activos?qr=QR-TRK-104-NVR01`, { headers });
  check(resAsset, {
    'consulta QR status 200': (r) => r.status === 200,
    'consulta QR < 2s': (r) => r.timings.duration < 2000
  });

  // 2. Consulta del tablero de KPIs y backlog (RF-09)
  const resDash = http.get(`${BASE_URL}/api/v1/dashboard/kpis`, { headers });
  check(resDash, {
    'dashboard status 200': (r) => r.status === 200,
    'dashboard < 2s': (r) => r.timings.duration < 2000
  });

  // 3. Sincronización idempotente de ticket offline (RF-04)
  const payload = JSON.stringify({
    client_uuid: `vu-${__VU}-iter-${__ITER}`,
    id_activo: 1,
    categoria: 'CCTV / Videovigilancia',
    prioridad: 'Alta',
    descripcion: 'Sincronización de carga reproducible k6'
  });
  const resSync = http.post(`${BASE_URL}/api/v1/tickets/sync`, payload, { headers });
  check(resSync, {
    'sync idempotente 200/201': (r) => r.status === 200 || r.status === 201
  });

  sleep(1);
}
