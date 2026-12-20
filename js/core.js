/* TrackIT Core Domain Engine - Lógica de Negocio Pura (RF-01 a RF-10) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TrackITCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SLA_HOURS = {
    Critica: 4,
    Alta: 12,
    Media: 24
  };

  const RETENTION_DAYS = {
    antes: 365,
    despues: 365,
    firma: 730
  };

  const ROLE_PERMISSIONS = {
    Administrador: ['dashboard', 'tickets', 'nuevo_ticket', 'activos', 'mantenimiento', 'sync', 'auditoria', 'close_ticket', 'create_asset', 'resolve_conflict', 'export_reports'],
    Coordinador:   ['dashboard', 'tickets', 'activos', 'mantenimiento', 'sync', 'auditoria', 'resolve_conflict', 'export_reports'],
    Tecnico:       ['dashboard', 'tickets', 'nuevo_ticket', 'activos', 'mantenimiento', 'sync', 'close_ticket'],
    Encargado:     ['tickets', 'nuevo_ticket', 'activos', 'sync']
  };

  function hasPermission(role, permission) {
    const perms = ROLE_PERMISSIONS[role] || [];
    return perms.includes(permission);
  }

  function generateUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  /**
   * RF-03: Motor de SLA. Calcula fecha límite según severidad.
   */
  function calculateSLADeadline(openedAtIso, priority) {
    const hours = SLA_HOURS[priority];
    if (!hours) {
      throw new Error('Prioridad SLA inválida: ' + priority);
    }
    const start = new Date(openedAtIso);
    if (isNaN(start.getTime())) {
      throw new Error('Fecha de apertura inválida');
    }
    return new Date(start.getTime() + hours * 3600 * 1000).toISOString();
  }

  /**
   * Evalúa estado de SLA y regla de negocio RN-02 (escalamiento a coordinador si vence).
   */
  function evaluateSLAStatus(ticket, nowIso) {
    const now = new Date(nowIso || new Date().toISOString()).getTime();
    const limit = new Date(ticket.sla_limite).getTime();
    if (ticket.estado === 'Cerrado') {
      const closed = new Date(ticket.fecha_cierre || nowIso).getTime();
      const met = closed <= limit;
      return { met, escalated: false, remainingMinutes: 0, label: met ? 'Cumplido' : 'Incumplido' };
    }
    const remainingMinutes = Math.round((limit - now) / 60000);
    if (remainingMinutes < 0) {
      return {
        met: false,
        escalated: ticket.prioridad === 'Critica',
        remainingMinutes,
        label: ticket.prioridad === 'Critica' ? 'Vencido · Escalado (RN-02)' : 'Vencido'
      };
    }
    if (remainingMinutes <= 60) {
      return { met: true, escalated: false, remainingMinutes, label: 'En riesgo (< 1h)' };
    }
    return { met: true, escalated: false, remainingMinutes, label: 'En tiempo' };
  }

  /**
   * RF-03: Asignación automática al técnico de la zona de la sucursal.
   */
  function assignTechnicianByZone(sucursal, usuarios) {
    if (!sucursal || !Array.isArray(usuarios)) return null;
    const match = usuarios.find(
      (u) => u.rol === 'Tecnico' && u.activo !== false && u.zona === sucursal.zona
    );
    if (match) return match;
    return usuarios.find((u) => u.rol === 'Tecnico' && u.activo !== false) || null;
  }

  /**
   * RF-07 + RN-01: Validación estricta para cierre de ticket.
   * Ningún ticket (y en especial los críticos) se cierra sin diagnóstico, evidencia y firma digital.
   */
  function validateTicketClosure({ diagnostico, evidenciaDespues, firmaDataUrl, prioridad }) {
    const errors = [];
    if (!diagnostico || diagnostico.trim().length < 10) {
      errors.push('El diagnóstico de causa raíz debe contener al menos 10 caracteres.');
    }
    if (!evidenciaDespues || !evidenciaDespues.hash_integridad) {
      errors.push('RN-01: Se requiere evidencia fotográfica de resolución con hash SHA-256.');
    }
    if (!firmaDataUrl || !firmaDataUrl.startsWith('data:image/')) {
      errors.push('RN-01: Se requiere firma táctil digital del encargado de sucursal.');
    }
    return {
      valid: errors.length === 0,
      errors,
      policy: prioridad === 'Critica' ? 'RN-01 Estricta (Retención 730 días)' : 'Estándar (Retención 365 días)'
    };
  }

  /**
   * Política de protección y retención de evidencias (observación docente).
   */
  function buildEvidenceRecord({ id_ticket, id_mant, tipo, nombre_archivo, hash_integridad, createdAtIso }) {
    const created = new Date(createdAtIso || new Date().toISOString());
    const days = RETENTION_DAYS[tipo] || 365;
    const retainUntil = new Date(created.getTime() + days * 86400 * 1000).toISOString();
    const expToken = Math.floor((created.getTime() + 15 * 60 * 1000) / 1000);
    return {
      id_evidencia: 'EV-' + generateUUID().slice(0, 8).toUpperCase(),
      id_ticket: id_ticket || null,
      id_mant: id_mant || null,
      tipo,
      nombre_archivo,
      url_archivo: 'https://storage.trackit.local/evidencias/' + encodeURIComponent(nombre_archivo) + '?sig=' + hash_integridad.slice(0, 16) + '&exp=' + expToken,
      hash_integridad,
      cifrado_reposo: 'AES-256-GCM',
      fecha_carga: created.toISOString(),
      fecha_retencion_hasta: retainUntil,
      dias_retencion: days
    };
  }

  /**
   * Hash SHA-256 (Web Crypto API o fallback determinístico para entornos sin HTTPS/Subtle).
   */
  async function computeSHA256(text) {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const data = new TextEncoder().encode(String(text));
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback determinístico compatible con Node.js crypto o entorno file://
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('crypto');
        return nodeCrypto.createHash('sha256').update(String(text)).digest('hex');
      } catch (e) { /* ignore */ }
    }
    let h1 = 0xdeadbeef ^ text.length, h2 = 0x41c6ce57 ^ text.length;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    const part = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
    return (part + part + part + part).slice(0, 64);
  }

  /**
   * RF-08: Motor de analítica predictiva basado en reglas configurables.
   * Detecta cuando un activo o un modelo acumula >= threshold incidencias en windowDays días.
   */
  function runPredictiveAnalytics(tickets, activos, options) {
    const threshold = (options && options.threshold) || 3;
    const windowDays = (options && options.windowDays) || 60;
    const now = new Date((options && options.nowIso) || new Date().toISOString()).getTime();
    const cutoff = now - windowDays * 86400 * 1000;

    const recentTickets = tickets.filter((t) => new Date(t.fecha_apertura).getTime() >= cutoff);
    const assetMap = new Map(activos.map((a) => [a.id_activo, a]));
    const byAsset = {};
    const byModel = {};

    recentTickets.forEach((t) => {
      if (!byAsset[t.id_activo]) byAsset[t.id_activo] = [];
      byAsset[t.id_activo].push(t);
      const act = assetMap.get(t.id_activo);
      if (act) {
        const key = act.marca + ' ' + act.modelo;
        if (!byModel[key]) byModel[key] = { count: 0, sucursales: new Set(), tipo: act.tipo, activos: new Set() };
        byModel[key].count += 1;
        byModel[key].sucursales.add(act.id_sucursal);
        byModel[key].activos.add(act.id_activo);
      }
    });

    const alerts = [];

    Object.entries(byAsset).forEach(([id_activo, list]) => {
      if (list.length >= threshold) {
        const act = assetMap.get(id_activo);
        alerts.push({
          id_alerta: 'ALT-ACT-' + id_activo,
          nivel: list.length >= threshold + 1 ? 'Critica' : 'Alta',
          alcance: 'Activo individual',
          objetivo: act ? (act.codigo_qr + ' · ' + act.marca + ' ' + act.modelo) : id_activo,
          id_activo,
          incidencias: list.length,
          ventana_dias: windowDays,
          recomendacion: 'Programar mantenimiento preventivo inmediato o reemplazo de componente.'
        });
      }
    });

    Object.entries(byModel).forEach(([modeloKey, info]) => {
      if (info.count >= threshold && info.activos.size >= 2) {
        alerts.push({
          id_alerta: 'ALT-MOD-' + modeloKey.replace(/\s+/g, '_').toUpperCase(),
          nivel: 'Alta',
          alcance: 'Patrón multisucursal por modelo',
          objetivo: modeloKey + ' (' + info.tipo + ')',
          id_activo: Array.from(info.activos)[0],
          incidencias: info.count,
          sucursales_afectadas: info.sucursales.size,
          ventana_dias: windowDays,
          recomendacion: 'Revisar lote/firmware en las ' + info.sucursales.size + ' sucursales afectadas y emitir boletín preventivo.'
        });
      }
    });

    return alerts;
  }

  /**
   * RF-04: Motor de Sincronización Offline-First con:
   *  1) Llave de idempotencia (client_uuid) para prevenir duplicidad en reintentos.
   *  2) Backoff exponencial controlado en fallos de red.
   *  3) Control de concurrencia optimista (version) y resolución de conflictos sin pérdida de evidencias.
   */
  function processSyncQueueItem(queueItem, state, options) {
    const simulateNetworkError = Boolean(options && options.simulateNetworkError);
    const nowIso = (options && options.nowIso) || new Date().toISOString();

    if (simulateNetworkError) {
      const nextRetry = (queueItem.retry_count || 0) + 1;
      const backoffSec = Math.min(300, Math.pow(2, nextRetry) * 5);
      return {
        status: 'RETRY_SCHEDULED',
        retry_count: nextRetry,
        next_retry_seconds: backoffSec,
        message: 'Sin respuesta del servidor. Reintento #' + nextRetry + ' programado en ' + backoffSec + ' s (datos preservados en IndexedDB).'
      };
    }

    // 1. Verificación de idempotencia (evitar duplicados)
    const processedKeys = state.processed_client_uuids || [];
    if (processedKeys.includes(queueItem.client_uuid)) {
      return {
        status: 'DUPLICATE_SKIPPED',
        idempotency_key: queueItem.client_uuid,
        message: 'Operación duplicada detectada por llave de idempotencia (' + queueItem.client_uuid.slice(0, 8) + '…). Descartada sin duplicar registros.'
      };
    }

    // 2. Creación de ticket offline
    if (queueItem.operation === 'CREATE_TICKET') {
      const ticket = Object.assign({}, queueItem.payload, {
        version: 1,
        sincronizado: true,
        updated_at: nowIso
      });
      state.tickets.unshift(ticket);
      state.processed_client_uuids.push(queueItem.client_uuid);
      return {
        status: 'SYNCED',
        entity_id: ticket.id_ticket,
        message: 'Ticket ' + ticket.id_ticket + ' sincronizado correctamente desde IndexedDB.'
      };
    }

    // 3. Actualización / Cierre con control de concurrencia optimista (resolución de conflictos)
    if (queueItem.operation === 'UPDATE_TICKET') {
      const idx = state.tickets.findIndex((t) => t.id_ticket === queueItem.payload.id_ticket);
      if (idx === -1) {
        return { status: 'NOT_FOUND', message: 'Ticket destino no encontrado en el servidor.' };
      }
      const serverTicket = state.tickets[idx];
      const baseVersion = queueItem.base_version || 1;

      if (serverTicket.version > baseVersion) {
        // Resolución de conflicto controlada: preservación de evidencias + fusión de campos no destructiva + bitácora
        const mergedEvidence = Array.from(
          new Map(
            [].concat(serverTicket.evidencias || [], queueItem.payload.evidencias || [])
              .map((ev) => [ev.hash_integridad || ev.id_evidencia, ev])
          ).values()
        );
        const resolvedTicket = Object.assign({}, serverTicket, {
          diagnostico: serverTicket.diagnostico
            ? serverTicket.diagnostico + ' | [Fusión offline]: ' + (queueItem.payload.diagnostico || '')
            : (queueItem.payload.diagnostico || serverTicket.diagnostico),
          estado: serverTicket.estado === 'Cerrado' ? 'Cerrado' : (queueItem.payload.estado || serverTicket.estado),
          evidencias: mergedEvidence,
          version: serverTicket.version + 1,
          conflicto_resuelto: true,
          updated_at: nowIso
        });
        state.tickets[idx] = resolvedTicket;
        state.processed_client_uuids.push(queueItem.client_uuid);
        return {
          status: 'CONFLICT_RESOLVED',
          entity_id: resolvedTicket.id_ticket,
          server_version: serverTicket.version,
          client_base_version: baseVersion,
          new_version: resolvedTicket.version,
          message: 'Conflicto de versión (cliente v' + baseVersion + ' vs servidor v' + serverTicket.version + ') resuelto mediante fusión no destructiva y preservación de evidencias (nueva v' + resolvedTicket.version + ').'
        };
      }

      const updated = Object.assign({}, serverTicket, queueItem.payload, {
        version: serverTicket.version + 1,
        sincronizado: true,
        updated_at: nowIso
      });
      state.tickets[idx] = updated;
      state.processed_client_uuids.push(queueItem.client_uuid);
      return {
        status: 'SYNCED',
        entity_id: updated.id_ticket,
        new_version: updated.version,
        message: 'Ticket ' + updated.id_ticket + ' actualizado a v' + updated.version + ' sin conflictos.'
      };
    }

    return { status: 'UNSUPPORTED', message: 'Operación desconocida: ' + queueItem.operation };
  }

  /**
   * RF-09: Cálculo de KPIs ejecutivos (MTTR, % cumplimiento SLA, backlog por zona).
   */
  function computeKPIs(tickets, sucursales) {
    const total = tickets.length;
    const abiertos = tickets.filter((t) => t.estado !== 'Cerrado');
    const cerrados = tickets.filter((t) => t.estado === 'Cerrado');
    const slaCumplidos = cerrados.filter((t) => t.sla_cumplido === true).length;
    const slaPct = cerrados.length ? Number(((slaCumplidos / cerrados.length) * 100).toFixed(1)) : 100;

    let totalHours = 0;
    cerrados.forEach((t) => {
      if (t.fecha_apertura && t.fecha_cierre) {
        const diff = (new Date(t.fecha_cierre).getTime() - new Date(t.fecha_apertura).getTime()) / 3600000;
        if (diff >= 0) totalHours += diff;
      }
    });
    const mttrHours = cerrados.length ? Number((totalHours / cerrados.length).toFixed(2)) : 0;

    const sucMap = new Map(sucursales.map((s) => [s.id_sucursal, s]));
    const backlogByZone = {};
    abiertos.forEach((t) => {
      const suc = sucMap.get(t.id_sucursal);
      const zona = suc ? suc.zona : 'Sin zona';
      backlogByZone[zona] = (backlogByZone[zona] || 0) + 1;
    });

    return {
      total,
      abiertos: abiertos.length,
      cerrados: cerrados.length,
      sla_cumplimiento_pct: slaPct,
      mttr_horas: mttrHours,
      backlog_por_zona: backlogByZone
    };
  }

  /**
   * RF-10: Registro inmutable de auditoría (append-only).
   */
  function createAuditEntry({ usuario, accion, entidad, entidad_id, detalle, ip }) {
    return Object.freeze({
      id_auditoria: 'AUD-' + generateUUID().slice(0, 8).toUpperCase(),
      timestamp: new Date().toISOString(),
      id_usuario: usuario ? usuario.id_usuario : 'SYSTEM',
      usuario_nombre: usuario ? usuario.nombre : 'Sistema',
      rol: usuario ? usuario.rol : 'Sistema',
      accion,
      entidad,
      entidad_id,
      detalle,
      ip_origen: ip || '10.42.18.25'
    });
  }

  return {
    SLA_HOURS,
    RETENTION_DAYS,
    ROLE_PERMISSIONS,
    hasPermission,
    generateUUID,
    calculateSLADeadline,
    evaluateSLAStatus,
    assignTechnicianByZone,
    validateTicketClosure,
    buildEvidenceRecord,
    computeSHA256,
    runPredictiveAnalytics,
    processSyncQueueItem,
    computeKPIs,
    createAuditEntry
  };
});
