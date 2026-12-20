/* TrackIT PWA Controller - Interfaz, Firma Táctil, QR SVG y Sincronización */
(function () {
  'use strict';

  const Core = window.TrackITCore;
  const DB = window.TrackITDB;

  let state = null;
  let activeView = 'dashboard';
  let formTimerStart = null;
  let formTimerInterval = null;
  let sigHasStroke = false;

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard & IA', perm: 'dashboard' },
    { id: 'tickets', label: 'Tickets SLA', perm: 'tickets' },
    { id: 'nuevo_ticket', label: 'Reportar (QR)', perm: 'nuevo_ticket' },
    { id: 'activos', label: 'Inventario QR', perm: 'activos' },
    { id: 'mantenimiento', label: 'Preventivos', perm: 'mantenimiento' },
    { id: 'sync', label: 'Sync Offline', perm: 'sync' },
    { id: 'auditoria', label: 'Auditoría', perm: 'auditoria' }
  ];

  function currentUser() {
    return state.usuarios.find((u) => u.id_usuario === state.current_user_id) || state.usuarios[0];
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3600);
  }

  function logAudit(accion, entidad, entidad_id, detalle) {
    const entry = Core.createAuditEntry({
      usuario: currentUser(),
      accion,
      entidad,
      entidad_id,
      detalle
    });
    state.auditoria.unshift(entry);
  }

  function addSyncLog(level, text) {
    state.sync_logs.unshift({
      time: new Date().toLocaleTimeString('es-MX'),
      level,
      text
    });
    if (state.sync_logs.length > 25) state.sync_logs.pop();
  }

  /**
   * Genera un código QR determinístico visual en SVG a partir de la cadena codigo_qr.
   */
  function generateQRSVG(code) {
    const size = 21;
    let hash = 2166136261;
    for (let i = 0; i < code.length; i++) {
      hash ^= code.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    let rects = '';
    const isFinder = (r, c) =>
      (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);

    const drawFinder = (ox, oy) =>
      `<rect x="${ox}" y="${oy}" width="7" height="7" fill="#1B365D"/>` +
      `<rect x="${ox + 1}" y="${oy + 1}" width="5" height="5" fill="#FFFFFF"/>` +
      `<rect x="${ox + 2}" y="${oy + 2}" width="3" height="3" fill="#1B365D"/>`;

    rects += drawFinder(0, 0) + drawFinder(size - 7, 0) + drawFinder(0, size - 7);

    let seed = hash >>> 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (isFinder(r, c)) continue;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        if ((seed >>> 24) % 2 === 0) {
          rects += `<rect x="${c}" y="${r}" width="1" height="1" fill="#0F172A"/>`;
        }
      }
    }
    return `<svg viewBox="0 0 ${size} ${size}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">${rects}</svg>`;
  }

  function renderTopbar() {
    const sel = document.getElementById('userRoleSelect');
    sel.innerHTML = state.usuarios
      .map((u) => `<option value="${u.id_usuario}" ${u.id_usuario === state.current_user_id ? 'selected' : ''}>${u.nombre} (${u.rol})</option>`)
      .join('');

    const btn = document.getElementById('btnToggleOffline');
    const txt = document.getElementById('statusText');
    const banner = document.getElementById('offlineBanner');
    if (state.offline_mode) {
      btn.className = 'status-pill offline';
      txt.textContent = 'Sin conexión (Offline)';
      banner.classList.add('show');
    } else {
      btn.className = 'status-pill online';
      txt.textContent = 'En línea';
      banner.classList.remove('show');
    }
  }

  function renderNav() {
    const user = currentUser();
    const nav = document.getElementById('mainNav');
    const allowed = NAV_ITEMS.filter((item) => Core.hasPermission(user.rol, item.perm));
    if (!allowed.some((i) => i.id === activeView)) {
      activeView = allowed[0].id;
    }
    nav.innerHTML = allowed
      .map((item) => {
        let extra = '';
        if (item.id === 'sync' && state.sync_queue.length > 0) {
          extra = `<span class="nav-badge">${state.sync_queue.length}</span>`;
        }
        return `<button class="nav-btn ${item.id === activeView ? 'active' : ''}" data-view="${item.id}">${item.label}${extra}</button>`;
      })
      .join('');

    nav.querySelectorAll('.nav-btn').forEach((b) => {
      b.addEventListener('click', () => switchView(b.dataset.view));
    });

    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    const activeSection = document.getElementById('view-' + activeView);
    if (activeSection) activeSection.classList.add('active');
  }

  function switchView(viewId) {
    activeView = viewId;
    if (viewId === 'nuevo_ticket') {
      startUXTimer();
    } else {
      clearInterval(formTimerInterval);
    }
    renderAll();
  }

  function startUXTimer() {
    formTimerStart = Date.now();
    clearInterval(formTimerInterval);
    const badge = document.getElementById('timerBadge');
    formTimerInterval = setInterval(() => {
      const sec = Math.round((Date.now() - formTimerStart) / 1000);
      badge.textContent = `Cronómetro UX: ${sec} s (Meta RNF-04 < 90 s)`;
      badge.className = sec <= 90 ? 'badge b-ok' : 'badge b-alta';
    }, 500);
  }

  function renderDashboard() {
    const kpis = Core.computeKPIs(state.tickets, state.sucursales);
    const alerts = Core.runPredictiveAnalytics(state.tickets, state.activos);
    const soonMaint = state.mantenimientos.filter((m) => {
      if (m.estado === 'Completado') return false;
      const hrs = (new Date(m.fecha_programada).getTime() - Date.now()) / 3600000;
      return hrs <= 48;
    }).length;

    document.getElementById('kpiGrid').innerHTML = `
      <div class="card">
        <div class="kpi-label">Incidencias Activas</div>
        <div class="kpi-value">${kpis.abiertos}</div>
        <div class="kpi-sub">${kpis.total} tickets totales registrados</div>
      </div>
      <div class="card">
        <div class="kpi-label">Cumplimiento de SLA</div>
        <div class="kpi-value">${kpis.sla_cumplimiento_pct}%</div>
        <div class="kpi-sub">Meta operativa ≥ 95%</div>
      </div>
      <div class="card">
        <div class="kpi-label">MTTR Promedio</div>
        <div class="kpi-value">${kpis.mttr_horas} h</div>
        <div class="kpi-sub">Reducción progresiva en campo</div>
      </div>
      <div class="card">
        <div class="kpi-label">Alertas Predictivas (IA)</div>
        <div class="kpi-value" style="color:${alerts.length ? 'var(--amber)' : 'var(--teal)'};">${alerts.length}</div>
        <div class="kpi-sub">${soonMaint} preventivos próximos (&le; 48 h)</div>
      </div>
    `;

    const alertsBox = document.getElementById('predictiveAlerts');
    if (!alerts.length) {
      alertsBox.innerHTML = '<p class="muted">Sin patrones de falla recurrente detectados en los últimos 60 días.</p>';
    } else {
      alertsBox.innerHTML = alerts
        .map((a) => `
          <div class="alert-item ${a.nivel === 'Critica' ? 'critica' : ''}">
            <div>
              <strong>${a.objetivo}</strong> · <span class="badge ${a.nivel === 'Critica' ? 'b-critica' : 'b-alta'}">${a.incidencias} fallas en ${a.ventana_dias} días</span>
              <div class="muted">${a.alcance}: ${a.recomendacion}</div>
            </div>
            <button class="btn btn-sm btn-primary" data-create-prev="${a.id_activo}">Programar Preventivo</button>
          </div>
        `)
        .join('');
      alertsBox.querySelectorAll('[data-create-prev]').forEach((btn) => {
        btn.addEventListener('click', () => createPreventiveFromAlert(btn.dataset.createPrev));
      });
    }

    // Gráfica SVG simple y nítida de backlog por zona
    const zones = Object.keys(kpis.backlog_por_zona);
    const chartBox = document.getElementById('zoneChart');
    if (!zones.length) {
      chartBox.innerHTML = '<p class="muted">Sin backlog activo pendiente.</p>';
    } else {
      const maxVal = Math.max(...Object.values(kpis.backlog_por_zona), 1);
      const bars = zones
        .map((z) => {
          const val = kpis.backlog_por_zona[z];
          const pct = Math.round((val / maxVal) * 100);
          return `
            <div style="margin-bottom:.75rem;">
              <div style="display:flex;justify-content:space-between;font-size:.84rem;font-weight:600;margin-bottom:.25rem;">
                <span>Zona ${z}</span>
                <span>${val} ticket(s) abierto(s)</span>
              </div>
              <div style="background:#E2E8F0;height:14px;border-radius:999px;overflow:hidden;">
                <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#1B365D,#0F766E);"></div>
              </div>
            </div>
          `;
        })
        .join('');
      chartBox.innerHTML = bars + `<p class="muted mt-1">Sincronización pendiente en cola local: <strong>${state.sync_queue.length}</strong> operación(es).</p>`;
    }
  }

  function renderTickets() {
    const filter = document.getElementById('filterStatus').value;
    const user = currentUser();
    const canClose = Core.hasPermission(user.rol, 'close_ticket');
    const sucMap = new Map(state.sucursales.map((s) => [s.id_sucursal, s]));
    const actMap = new Map(state.activos.map((a) => [a.id_activo, a]));
    const usrMap = new Map(state.usuarios.map((u) => [u.id_usuario, u]));

    const rows = state.tickets
      .filter((t) => filter === 'ALL' || t.estado === filter)
      .map((t) => {
        const suc = sucMap.get(t.id_sucursal);
        const act = actMap.get(t.id_activo);
        const tec = usrMap.get(t.id_tecnico);
        const sla = Core.evaluateSLAStatus(t);
        const prioClass = t.prioridad === 'Critica' ? 'b-critica' : t.prioridad === 'Alta' ? 'b-alta' : 'b-media';
        const syncBadge = t.sincronizado === false ? '<span class="badge b-alta">Local (Offline)</span>' : '<span class="badge b-ok">Sync</span>';
        return `
          <tr>
            <td>
              <strong>${t.id_ticket}</strong><br/>
              <span class="mono muted">v${t.version || 1}</span> ${syncBadge}
            </td>
            <td>
              <strong>${suc ? suc.nombre : t.id_sucursal}</strong><br/>
              <span class="muted">${act ? act.codigo_qr + ' · ' + act.marca + ' ' + act.modelo : t.id_activo}</span><br/>
              <span style="font-size:.8rem;">${t.descripcion}</span>
            </td>
            <td>
              <span class="badge ${prioClass}">${t.prioridad}</span><br/>
              <span class="muted">${sla.label}</span><br/>
              <span class="mono muted">Límite: ${new Date(t.sla_limite).toLocaleString('es-MX', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            </td>
            <td>${tec ? tec.nombre : 'Sin asignar'}</td>
            <td>
              <span class="badge ${t.estado === 'Cerrado' ? 'b-ok' : 'b-neutral'}">${t.estado}</span>
              ${t.conflicto_resuelto ? '<br/><span class="badge b-alta">Conflicto fusionado</span>' : ''}
            </td>
            <td>
              ${t.estado !== 'Cerrado' && canClose
                ? `<button class="btn btn-sm btn-teal" data-close-ticket="${t.id_ticket}">Cerrar (RN-01)</button>`
                : `<span class="muted">${t.diagnostico ? 'Diag: ' + t.diagnostico.slice(0, 48) + '…' : 'Solo lectura'}</span>`}
            </td>
          </tr>
        `;
      })
      .join('');

    document.getElementById('ticketsTableBody').innerHTML = rows || '<tr><td colspan="6" class="muted">Sin tickets para este filtro.</td></tr>';
    document.querySelectorAll('[data-close-ticket]').forEach((b) => {
      b.addEventListener('click', () => openCloseModal(b.dataset.closeTicket));
    });
  }

  function renderNewTicketForm() {
    const sel = document.getElementById('qrSelect');
    const prevVal = sel.value;
    const sucMap = new Map(state.sucursales.map((s) => [s.id_sucursal, s]));
    sel.innerHTML = state.activos
      .map((a) => {
        const suc = sucMap.get(a.id_sucursal);
        return `<option value="${a.id_activo}">${a.codigo_qr} · ${a.marca} ${a.modelo} (${suc ? suc.nombre : a.id_sucursal})</option>`;
      })
      .join('');
    if (prevVal && state.activos.some((a) => a.id_activo === prevVal)) {
      sel.value = prevVal;
    }
    updateAssetPreview();
  }

  function updateAssetPreview() {
    const idAct = document.getElementById('qrSelect').value;
    const act = state.activos.find((a) => a.id_activo === idAct);
    const box = document.getElementById('assetPreviewBox');
    const prio = document.getElementById('ticketPriority').value;
    const slaPreview = document.getElementById('slaPreviewText');
    if (!act) return;
    const suc = state.sucursales.find((s) => s.id_sucursal === act.id_sucursal);
    const tec = Core.assignTechnicianByZone(suc, state.usuarios);
    box.innerHTML = `
      <div class="flex-row" style="justify-content:space-between;">
        <div>
          <strong>Activo identificado:</strong> ${act.marca} ${act.modelo} (${act.tipo}) · Serie <span class="mono">${act.serie}</span><br/>
          <span class="muted">Sucursal: ${suc ? suc.nombre + ' (Zona ' + suc.zona + ')' : act.id_sucursal} · Garantía hasta: ${act.garantia_fin}</span>
        </div>
        <span class="badge b-neutral">Técnico asignado: ${tec ? tec.nombre : 'Por asignar'}</span>
      </div>
    `;
    const deadline = Core.calculateSLADeadline(new Date().toISOString(), prio);
    slaPreview.textContent = `SLA calculado: ${Core.SLA_HOURS[prio]} h (vence ${new Date(deadline).toLocaleString('es-MX')})`;
  }

  function renderAssets() {
    const sucMap = new Map(state.sucursales.map((s) => [s.id_sucursal, s]));
    const grid = document.getElementById('assetsGrid');
    grid.innerHTML = state.activos
      .map((a) => {
        const suc = sucMap.get(a.id_sucursal);
        return `
          <div class="qr-card">
            <div class="qr-svg-wrap">${generateQRSVG(a.codigo_qr)}</div>
            <div style="flex:1;">
              <div style="font-weight:700;color:var(--navy);">${a.marca} ${a.modelo}</div>
              <div class="mono muted">${a.codigo_qr}</div>
              <div class="muted">${a.tipo} · Serie: ${a.serie}</div>
              <div class="muted">${suc ? suc.nombre : a.id_sucursal} · Garantía: ${a.garantia_fin}</div>
              <div class="flex-row mt-1">
                <button class="btn btn-sm btn-primary" data-scan-qr="${a.id_activo}">Escanear QR → Reportar</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('[data-scan-qr]').forEach((b) => {
      b.addEventListener('click', () => {
        switchView('nuevo_ticket');
        document.getElementById('qrSelect').value = b.dataset.scanQr;
        updateAssetPreview();
        showToast('Código QR leído correctamente (CU-02).');
      });
    });

    const assetSuc = document.getElementById('assetSucursal');
    assetSuc.innerHTML = state.sucursales.map((s) => `<option value="${s.id_sucursal}">${s.codigo} - ${s.nombre}</option>`).join('');
  }

  function renderMaintenance() {
    const actMap = new Map(state.activos.map((a) => [a.id_activo, a]));
    const sucMap = new Map(state.sucursales.map((s) => [s.id_sucursal, s]));
    const container = document.getElementById('maintenanceList');

    container.innerHTML = state.mantenimientos
      .map((m) => {
        const act = actMap.get(m.id_activo);
        const suc = sucMap.get(m.id_sucursal);
        const hrs = Math.round((new Date(m.fecha_programada).getTime() - Date.now()) / 3600000);
        const alert48 = m.estado !== 'Completado' && hrs <= 48;
        const checks = m.checklist
          .map((c, idx) => `
            <label style="display:block;font-size:.84rem;margin:.25rem 0;">
              <input type="checkbox" ${c.ok ? 'checked' : ''} ${m.estado === 'Completado' ? 'disabled' : ''} data-mant-chk="${m.id_mant}:${idx}" />
              ${c.tarea}
            </label>
          `)
          .join('');
        return `
          <div class="card" style="border-left:4px solid ${m.estado === 'Completado' ? 'var(--teal)' : alert48 ? 'var(--amber)' : 'var(--steel)'};">
            <div class="flex-row" style="justify-content:space-between;">
              <div>
                <strong>${m.id_mant} · ${act ? act.marca + ' ' + act.modelo + ' (' + act.codigo_qr + ')' : m.id_activo}</strong>
                <div class="muted">${suc ? suc.nombre : m.id_sucursal} · Programado: ${new Date(m.fecha_programada).toLocaleString('es-MX')}</div>
              </div>
              <div class="flex-row">
                ${alert48 ? `<span class="badge b-alta">Alerta 48 h (${Math.max(hrs, 0)} h restantes)</span>` : ''}
                <span class="badge ${m.estado === 'Completado' ? 'b-ok' : 'b-neutral'}">${m.estado}</span>
              </div>
            </div>
            <div class="mt-1">${checks}</div>
            ${m.estado !== 'Completado'
              ? `<button class="btn btn-sm btn-teal mt-1" data-complete-mant="${m.id_mant}">Firmar y Completar Preventivo</button>`
              : `<div class="muted mt-1">✓ ${m.firma || 'Completado'}</div>`}
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-mant-chk]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const [idMant, idx] = chk.dataset.mantChk.split(':');
        const m = state.mantenimientos.find((x) => x.id_mant === idMant);
        if (m) {
          m.checklist[Number(idx)].ok = chk.checked;
          await DB.saveState(state);
        }
      });
    });

    container.querySelectorAll('[data-complete-mant]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const m = state.mantenimientos.find((x) => x.id_mant === btn.dataset.completeMant);
        if (!m) return;
        const pending = m.checklist.some((c) => !c.ok);
        if (pending) {
          showToast('Marca todos los puntos del checklist antes de firmar el preventivo.');
          return;
        }
        m.estado = 'Completado';
        m.firma = 'Firmado electrónicamente por ' + currentUser().nombre + ' (' + new Date().toLocaleString('es-MX') + ')';
        logAudit('COMPLETE_MAINTENANCE', 'MANTENIMIENTO', m.id_mant, 'Checklist completado y firmado electrónicamente.');
        await DB.saveState(state);
        showToast('Mantenimiento preventivo ' + m.id_mant + ' cerrado.');
        renderAll();
      });
    });
  }

  function renderSyncView() {
    const tbody = document.getElementById('syncQueueBody');
    tbody.innerHTML = state.sync_queue.length
      ? state.sync_queue
          .map((q) => `
            <tr>
              <td class="mono">${q.client_uuid}</td>
              <td><span class="badge b-media">${q.operation}</span></td>
              <td>${q.payload.id_ticket}</td>
              <td>v${q.base_version || 1}</td>
              <td>${q.retry_count || 0}</td>
              <td><span class="badge b-alta">${q.status || 'PENDIENTE'}</span></td>
            </tr>
          `)
          .join('')
      : '<tr><td colspan="6" class="muted">Cola vacía. Activa "Modo Offline" arriba y crea o cierra un ticket para observar la cola IndexedDB.</td></tr>';

    const logsBox = document.getElementById('syncLogsBox');
    logsBox.innerHTML = state.sync_logs.length
      ? state.sync_logs
          .map((l) => `<div style="padding:.45rem .65rem;border-bottom:1px solid #E2E8F0;font-size:.83rem;"><span class="mono muted">[${l.time}]</span> <strong>${l.level}:</strong> ${l.text}</div>`)
          .join('')
      : '<p class="muted">Aún no se han ejecutado eventos de sincronización en esta sesión.</p>';
  }

  function renderAudit() {
    const tbody = document.getElementById('auditTableBody');
    tbody.innerHTML = state.auditoria
      .map((a) => `
        <tr>
          <td class="mono">${a.id_auditoria}</td>
          <td class="mono">${a.timestamp.replace('T', ' ').slice(0, 19)}</td>
          <td>${a.usuario_nombre} <span class="badge b-neutral">${a.rol}</span></td>
          <td><span class="badge b-media">${a.accion}</span></td>
          <td class="mono">${a.entidad} · ${a.entidad_id}</td>
          <td>${a.detalle}</td>
          <td class="mono">${a.ip_origen}</td>
        </tr>
      `)
      .join('');
  }

  function renderAll() {
    renderTopbar();
    renderNav();
    renderDashboard();
    renderTickets();
    renderNewTicketForm();
    renderAssets();
    renderMaintenance();
    renderSyncView();
    renderAudit();
  }

  async function createPreventiveFromAlert(idActivo) {
    const act = state.activos.find((a) => a.id_activo === idActivo);
    if (!act) return;
    const idMant = 'MNT-2026-' + Math.floor(400 + Math.random() * 500);
    state.mantenimientos.unshift({
      id_mant: idMant,
      id_activo: act.id_activo,
      id_sucursal: act.id_sucursal,
      id_tecnico: currentUser().id_usuario,
      fecha_programada: new Date(Date.now() + 24 * 3600000).toISOString(),
      estado: 'Programado',
      checklist: [
        { tarea: 'Diagnóstico preventivo por alerta de recurrencia (RF-08)', ok: false },
        { tarea: 'Verificación eléctrica, térmica y firmware de ' + act.marca + ' ' + act.modelo, ok: false },
        { tarea: 'Validación operativa con encargado de sucursal', ok: false }
      ],
      firma: null
    });
    logAudit('SCHEDULE_PREDICTIVE_MAINT', 'MANTENIMIENTO', idMant, 'Preventivo generado automáticamente desde alerta predictiva para ' + act.codigo_qr);
    await DB.saveState(state);
    showToast('Preventivo ' + idMant + ' programado desde analítica predictiva.');
    switchView('mantenimiento');
  }

  async function runSync(options) {
    if (state.offline_mode && !(options && options.force)) {
      showToast('Estás en modo Offline. Reconecta primero para enviar la cola.');
      return;
    }
    if (!state.sync_queue.length) {
      showToast('No hay operaciones pendientes en la cola.');
      return;
    }
    const remaining = [];
    for (const item of state.sync_queue) {
      const res = Core.processSyncQueueItem(item, state, options);
      if (res.status === 'RETRY_SCHEDULED') {
        item.retry_count = res.retry_count;
        item.status = 'REINTENTO #' + res.retry_count;
        remaining.push(item);
        addSyncLog('REINTENTO', res.message);
      } else {
        addSyncLog(res.status, res.message);
        logAudit('OFFLINE_SYNC_' + res.status, 'TICKET', item.payload.id_ticket, res.message);
      }
    }
    state.sync_queue = remaining;
    await DB.saveState(state);
    renderAll();
    showToast(remaining.length ? 'Reintento programado (datos intactos en IndexedDB).' : 'Sincronización completada.');
  }

  // Firma táctil HTML5 Canvas
  function initSignaturePad() {
    const canvas = document.getElementById('signatureCanvas');
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#1B365D';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    let drawing = false;

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: ((clientX - rect.left) / rect.width) * canvas.width,
        y: ((clientY - rect.top) / rect.height) * canvas.height
      };
    };

    const start = (e) => {
      e.preventDefault();
      drawing = true;
      sigHasStroke = true;
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    };
    const move = (e) => {
      if (!drawing) return;
      e.preventDefault();
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    const end = () => { drawing = false; };

    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);

    document.getElementById('btnClearSig').addEventListener('click', () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sigHasStroke = false;
    });
  }

  function openCloseModal(idTicket) {
    document.getElementById('closeTicketId').value = idTicket;
    document.getElementById('closeModalTitle').textContent = 'Cerrar Ticket ' + idTicket + ' (RN-01)';
    document.getElementById('closeDiagnostico').value = '';
    document.getElementById('closeErrors').textContent = '';
    const canvas = document.getElementById('signatureCanvas');
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    sigHasStroke = false;
    document.getElementById('closeTicketModal').classList.add('open');
  }

  function exportCSV() {
    const headers = ['id_ticket', 'id_sucursal', 'id_activo', 'categoria', 'prioridad', 'estado', 'fecha_apertura', 'sla_limite', 'fecha_cierre', 'sla_cumplido'];
    const lines = [headers.join(',')].concat(
      state.tickets.map((t) => headers.map((h) => JSON.stringify(t[h] == null ? '' : t[h])).join(','))
    );
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'TrackIT_Reporte_SLA_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
    URL.revokeObjectURL(url);
    logAudit('EXPORT_CSV', 'REPORTE', 'SLA-KPI', 'Exportación CSV de tickets y cumplimiento SLA.');
    DB.saveState(state);
    showToast('Reporte CSV generado y descargado.');
  }

  function bindEvents() {
    document.getElementById('userRoleSelect').addEventListener('change', async (e) => {
      state.current_user_id = e.target.value;
      const u = currentUser();
      logAudit('AUTH_SWITCH_ROLE', 'USUARIO', u.id_usuario, 'Inicio de sesión simulado RBAC con rol ' + u.rol);
      await DB.saveState(state);
      showToast('Sesión activa: ' + u.nombre + ' (' + u.rol + ')');
      renderAll();
    });

    document.getElementById('btnToggleOffline').addEventListener('click', async () => {
      state.offline_mode = !state.offline_mode;
      await DB.saveState(state);
      renderAll();
      if (!state.offline_mode && state.sync_queue.length) {
        showToast('Conexión restaurada. Sincronizando cola pendiente…');
        await runSync();
      } else {
        showToast(state.offline_mode ? 'Modo Offline activado (IndexedDB).' : 'Conectado en línea.');
      }
    });

    document.getElementById('btnReconnectNow').addEventListener('click', async () => {
      state.offline_mode = false;
      await DB.saveState(state);
      await runSync();
    });

    document.getElementById('btnResetDemo').addEventListener('click', async () => {
      state = await DB.resetState();
      showToast('Datos de demostración restaurados.');
      renderAll();
    });

    document.getElementById('filterStatus').addEventListener('change', renderTickets);
    document.getElementById('btnGoNewTicket').addEventListener('click', () => switchView('nuevo_ticket'));
    document.getElementById('qrSelect').addEventListener('change', updateAssetPreview);
    document.getElementById('ticketPriority').addEventListener('change', updateAssetPreview);
    document.getElementById('btnExportCSV').addEventListener('click', exportCSV);
    document.getElementById('btnPrintReport').addEventListener('click', () => window.print());

    // Envío de nuevo ticket (CU-02)
    document.getElementById('ticketForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const idAct = document.getElementById('qrSelect').value;
      const act = state.activos.find((a) => a.id_activo === idAct);
      const suc = state.sucursales.find((s) => s.id_sucursal === act.id_sucursal);
      const tec = Core.assignTechnicianByZone(suc, state.usuarios);
      const prio = document.getElementById('ticketPriority').value;
      const cat = document.getElementById('ticketCategory').value;
      const desc = document.getElementById('ticketDesc').value.trim();
      const files = document.getElementById('ticketEvidence').files;

      const evidencias = [];
      for (let i = 0; i < Math.min(files.length, 5); i++) {
        const hash = await Core.computeSHA256(files[i].name + ':' + files[i].size + ':' + Date.now());
        evidencias.push(Core.buildEvidenceRecord({ tipo: 'antes', nombre_archivo: files[i].name, hash_integridad: hash }));
      }

      const nowIso = new Date().toISOString();
      const idTicket = 'TCK-2026-' + Math.floor(1100 + Math.random() * 8800);
      const ticketObj = {
        id_ticket: idTicket,
        id_sucursal: act.id_sucursal,
        id_activo: act.id_activo,
        id_reporta: currentUser().id_usuario,
        id_tecnico: tec ? tec.id_usuario : 'USR-03',
        categoria: cat,
        prioridad: prio,
        estado: 'Asignado',
        descripcion: desc,
        fecha_apertura: nowIso,
        sla_limite: Core.calculateSLADeadline(nowIso, prio),
        fecha_cierre: null,
        diagnostico: '',
        sla_cumplido: null,
        version: 1,
        sincronizado: !state.offline_mode,
        evidencias
      };

      const elapsed = formTimerStart ? Math.round((Date.now() - formTimerStart) / 1000) : 0;

      if (state.offline_mode) {
        const uuid = Core.generateUUID();
        state.sync_queue.push({
          client_uuid: uuid,
          operation: 'CREATE_TICKET',
          base_version: 0,
          retry_count: 0,
          status: 'EN COLA (OFFLINE)',
          payload: ticketObj
        });
        addSyncLog('QUEUED', `Ticket ${idTicket} guardado localmente en IndexedDB (client_uuid ${uuid.slice(0, 8)}…).`);
        showToast(`Sin red: Ticket ${idTicket} guardado localmente (${elapsed} s).`);
      } else {
        state.tickets.unshift(ticketObj);
        logAudit('CREATE_TICKET', 'TICKET', idTicket, `Creado vía QR (${act.codigo_qr}) en ${elapsed} s. Prioridad ${prio}.`);
        showToast(`Ticket ${idTicket} registrado en ${elapsed} s y asignado.`);
      }

      document.getElementById('ticketDesc').value = '';
      document.getElementById('ticketEvidence').value = '';
      await DB.saveState(state);
      switchView(state.offline_mode ? 'sync' : 'tickets');
    });

    // Modal cierre de ticket (RF-07 / RN-01)
    document.getElementById('btnCloseModalCancel').addEventListener('click', () => {
      document.getElementById('closeTicketModal').classList.remove('open');
    });

    document.getElementById('closeTicketForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const idTicket = document.getElementById('closeTicketId').value;
      const ticket = state.tickets.find((t) => t.id_ticket === idTicket);
      if (!ticket) return;

      const diagnostico = document.getElementById('closeDiagnostico').value.trim();
      const photoFile = document.getElementById('closePhoto').files[0];
      const useDemo = document.getElementById('useDemoPhoto').checked;
      let evDespues = null;

      if (photoFile || useDemo) {
        const fname = photoFile ? photoFile.name : `resolucion_${idTicket}.jpg`;
        const hash = await Core.computeSHA256(fname + ':' + diagnostico + ':' + Date.now());
        evDespues = Core.buildEvidenceRecord({ id_ticket: idTicket, tipo: 'despues', nombre_archivo: fname, hash_integridad: hash });
      }

      const canvas = document.getElementById('signatureCanvas');
      const firmaUrl = sigHasStroke ? canvas.toDataURL('image/png') : '';
      const check = Core.validateTicketClosure({
        diagnostico,
        evidenciaDespues: evDespues,
        firmaDataUrl: firmaUrl,
        prioridad: ticket.prioridad
      });

      if (!check.valid) {
        document.getElementById('closeErrors').innerHTML = check.errors.map((err) => '• ' + err).join('<br/>');
        return;
      }

      const sigHash = await Core.computeSHA256(firmaUrl.slice(0, 128) + ':' + idTicket);
      const evFirma = Core.buildEvidenceRecord({ id_ticket: idTicket, tipo: 'firma', nombre_archivo: `firma_${idTicket}.png`, hash_integridad: sigHash });
      const nowIso = new Date().toISOString();
      const slaOk = new Date(nowIso).getTime() <= new Date(ticket.sla_limite).getTime();

      if (state.offline_mode) {
        const uuid = Core.generateUUID();
        state.sync_queue.push({
          client_uuid: uuid,
          operation: 'UPDATE_TICKET',
          base_version: ticket.version || 1,
          retry_count: 0,
          status: 'CIERRE PENDIENTE',
          payload: {
            id_ticket: idTicket,
            estado: 'Cerrado',
            diagnostico,
            fecha_cierre: nowIso,
            sla_cumplido: slaOk,
            evidencias: (ticket.evidencias || []).concat([evDespues, evFirma])
          }
        });
        addSyncLog('QUEUED', `Cierre de ${idTicket} encolado offline con evidencia SHA-256 y firma digital.`);
        showToast('Cierre guardado offline. Se sincronizará al reconectar.');
      } else {
        ticket.estado = 'Cerrado';
        ticket.diagnostico = diagnostico;
        ticket.fecha_cierre = nowIso;
        ticket.sla_cumplido = slaOk;
        ticket.version = (ticket.version || 1) + 1;
        ticket.evidencias = (ticket.evidencias || []).concat([evDespues, evFirma]);
        logAudit('CLOSE_TICKET', 'TICKET', idTicket, `Cerrado conforme a RN-01. SHA-256 evidencia: ${evDespues.hash_integridad.slice(0, 12)}… · Retención firma: 730 días.`);
        showToast(`Ticket ${idTicket} cerrado con firma y evidencia SHA-256.`);
      }

      document.getElementById('closeTicketModal').classList.remove('open');
      await DB.saveState(state);
      renderAll();
    });

    // Modal nuevo activo TI
    document.getElementById('btnOpenNewAsset').addEventListener('click', () => {
      document.getElementById('newAssetModal').classList.add('open');
    });
    document.getElementById('btnAssetModalCancel').addEventListener('click', () => {
      document.getElementById('newAssetModal').classList.remove('open');
    });
    document.getElementById('newAssetForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const idSuc = document.getElementById('assetSucursal').value;
      const suc = state.sucursales.find((s) => s.id_sucursal === idSuc);
      const tipo = document.getElementById('assetTipo').value;
      const marca = document.getElementById('assetMarca').value.trim();
      const modelo = document.getElementById('assetModelo').value.trim();
      const serie = document.getElementById('assetSerie').value.trim();
      const garantia = document.getElementById('assetGarantia').value;
      const num = String(state.activos.length + 1).padStart(3, '0');
      const qr = `QR-TRK-${suc ? suc.codigo.replace('T-', '') : '000'}-${num}`;
      const newAct = {
        id_activo: 'ACT-' + num,
        id_sucursal: idSuc,
        codigo_qr: qr,
        serie,
        tipo,
        marca,
        modelo,
        fecha_compra: new Date().toISOString().slice(0, 10),
        garantia_fin: garantia,
        estado: 'Operativo'
      };
      state.activos.unshift(newAct);
      logAudit('CREATE_ASSET', 'ACTIVO_TI', newAct.id_activo, `Activo ${marca} ${modelo} registrado con etiqueta ${qr}.`);
      document.getElementById('newAssetModal').classList.remove('open');
      e.target.reset();
      await DB.saveState(state);
      showToast('Activo registrado y etiqueta QR generada: ' + qr);
      renderAll();
    });

    // Controles de pruebas de sincronización (Retroalimentación docente)
    document.getElementById('btnSyncNow').addEventListener('click', () => runSync());

    document.getElementById('btnSimRetry').addEventListener('click', async () => {
      if (!state.sync_queue.length) {
        const uuid = Core.generateUUID();
        state.sync_queue.push({
          client_uuid: uuid,
          operation: 'CREATE_TICKET',
          base_version: 0,
          retry_count: 0,
          status: 'PENDIENTE',
          payload: {
            id_ticket: 'TCK-2026-OFF1',
            id_sucursal: 'SUC-01',
            id_activo: 'ACT-002',
            id_reporta: currentUser().id_usuario,
            id_tecnico: 'USR-03',
            categoria: 'Punto de Venta (POS)',
            prioridad: 'Alta',
            estado: 'Asignado',
            descripcion: 'Prueba de reconexión con fallo temporal de red (CP-14).',
            fecha_apertura: new Date().toISOString(),
            sla_limite: Core.calculateSLADeadline(new Date().toISOString(), 'Alta'),
            fecha_cierre: null,
            diagnostico: '',
            sla_cumplido: null,
            evidencias: []
          }
        });
      }
      await runSync({ simulateNetworkError: true, force: true });
    });

    document.getElementById('btnSimDuplicate').addEventListener('click', async () => {
      const sharedUUID = Core.generateUUID();
      const ticketPayload = {
        id_ticket: 'TCK-2026-IDEM' + Math.floor(10 + Math.random() * 89),
        id_sucursal: 'SUC-02',
        id_activo: 'ACT-003',
        id_reporta: currentUser().id_usuario,
        id_tecnico: 'USR-03',
        categoria: 'Control Biométrico',
        prioridad: 'Media',
        estado: 'Asignado',
        descripcion: 'Prueba de prevención de duplicidad por doble envío tras reconexión (CP-15).',
        fecha_apertura: new Date().toISOString(),
        sla_limite: Core.calculateSLADeadline(new Date().toISOString(), 'Media'),
        fecha_cierre: null,
        diagnostico: '',
        sla_cumplido: null,
        evidencias: []
      };
      // Encola dos veces el mismo paquete con idéntico client_uuid
      state.sync_queue.push(
        { client_uuid: sharedUUID, operation: 'CREATE_TICKET', base_version: 0, retry_count: 0, payload: ticketPayload },
        { client_uuid: sharedUUID, operation: 'CREATE_TICKET', base_version: 0, retry_count: 1, payload: ticketPayload }
      );
      await runSync({ force: true });
    });

    document.getElementById('btnSimConflict').addEventListener('click', async () => {
      const target = state.tickets.find((t) => t.estado !== 'Cerrado') || state.tickets[0];
      // Simula que el servidor avanzó a versión superior mientras el técnico trabajaba sin conexión
      target.version = (target.version || 1) + 1;
      target.diagnostico = 'Coordinador actualizó prioridad y notas desde portal web (v' + target.version + ').';

      state.sync_queue.push({
        client_uuid: Core.generateUUID(),
        operation: 'UPDATE_TICKET',
        base_version: target.version - 1,
        retry_count: 0,
        payload: {
          id_ticket: target.id_ticket,
          diagnostico: 'Técnico en campo registró cambio de cable UTP sin señal (base v' + (target.version - 1) + ').',
          evidencias: [
            Core.buildEvidenceRecord({
              id_ticket: target.id_ticket,
              tipo: 'despues',
              nombre_archivo: 'evidencia_campo_offline.jpg',
              hash_integridad: 'f1e2d3c4b5a697887766554433221100aabbccddeeff00112233445566778899'
            })
          ]
        }
      });
      await runSync({ force: true });
    });
  }

  async function init() {
    state = await DB.loadState();
    initSignaturePad();
    bindEvents();
    renderAll();

    // Registro del Service Worker (activo bajo HTTP/HTTPS como GitHub Pages o localhost)
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'TRIGGER_SYNC') runSync();
      });
    }

    window.addEventListener('online', () => {
      if (state.offline_mode) {
        state.offline_mode = false;
        runSync();
      }
    });
    window.addEventListener('offline', () => {
      state.offline_mode = true;
      renderAll();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
