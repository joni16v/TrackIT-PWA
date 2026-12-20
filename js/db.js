/* TrackIT Persistence Layer - IndexedDB (MDN PWA Storage) + Fallback localStorage */
(function (root) {
  'use strict';

  const DB_NAME = 'TrackIT_PWA_DB';
  const DB_VERSION = 1;
  const STORE_NAME = 'app_state';
  const LS_KEY = 'trackit_pwa_state_v1';

  function hoursAgo(h) {
    return new Date(Date.now() - h * 3600 * 1000).toISOString();
  }
  function hoursFromNow(h) {
    return new Date(Date.now() + h * 3600 * 1000).toISOString();
  }
  function daysAgo(d) {
    return new Date(Date.now() - d * 86400 * 1000).toISOString();
  }

  function getInitialSeed() {
    const sucursales = [
      { id_sucursal: 'SUC-01', codigo: 'T-104', nombre: 'Sucursal Tepotzotlán Centro', zona: 'Norte', direccion: 'Av. Juárez 120, Tepotzotlán, Edo. Méx.', responsable: 'Laura Méndez', horario: '07:00-22:00', estatus: 'Activa' },
      { id_sucursal: 'SUC-02', codigo: 'T-208', nombre: 'Sucursal Cuautitlán Izcalli', zona: 'Norte', direccion: 'Av. 1ro de Mayo 45, Cuautitlán Izcalli', responsable: 'Carlos Rojas', horario: '07:00-22:00', estatus: 'Activa' },
      { id_sucursal: 'SUC-03', codigo: 'T-315', nombre: 'Sucursal Naucalpan Satélite', zona: 'Poniente', direccion: 'Circuito Centro Comercial 18, Naucalpan', responsable: 'Sofía Herrera', horario: '07:00-22:00', estatus: 'Activa' },
      { id_sucursal: 'SUC-04', codigo: 'T-422', nombre: 'Sucursal Ecatepec Las Américas', zona: 'Oriente', direccion: 'Av. Central 890, Ecatepec', responsable: 'Miguel Torres', horario: '07:00-22:00', estatus: 'Activa' }
    ];

    const usuarios = [
      { id_usuario: 'USR-01', id_sucursal: 'SUC-01', nombre: 'Jonathan Patiño', correo: 'jpatino@trackit.mx', rol: 'Administrador', zona: 'Norte', activo: true },
      { id_usuario: 'USR-02', id_sucursal: 'SUC-01', nombre: 'Ing. Roberto Morales', correo: 'rmorales@trackit.mx', rol: 'Coordinador', zona: 'Todas', activo: true },
      { id_usuario: 'USR-03', id_sucursal: 'SUC-01', nombre: 'Diego Ramírez', correo: 'dramirez@trackit.mx', rol: 'Tecnico', zona: 'Norte', activo: true },
      { id_usuario: 'USR-04', id_sucursal: 'SUC-03', nombre: 'Fernanda Cruz', correo: 'fcruz@trackit.mx', rol: 'Tecnico', zona: 'Poniente', activo: true },
      { id_usuario: 'USR-05', id_sucursal: 'SUC-04', nombre: 'Héctor Vargas', correo: 'hvargas@trackit.mx', rol: 'Tecnico', zona: 'Oriente', activo: true },
      { id_usuario: 'USR-06', id_sucursal: 'SUC-01', nombre: 'Laura Méndez', correo: 'lmendez@trackit.mx', rol: 'Encargado', zona: 'Norte', activo: true }
    ];

    const activos = [
      { id_activo: 'ACT-001', id_sucursal: 'SUC-01', codigo_qr: 'QR-TRK-104-NVR01', serie: 'DH-NVR4108-9921A', tipo: 'CCTV / NVR', marca: 'Dahua', modelo: 'NVR4108HS-8P', fecha_compra: '2024-03-15', garantia_fin: '2027-03-15', estado: 'En revisión' },
      { id_activo: 'ACT-002', id_sucursal: 'SUC-01', codigo_qr: 'QR-TRK-104-POS02', serie: 'POS-NUC12-4410B', tipo: 'Terminal POS', marca: 'Intel', modelo: 'NUC 12 Pro POS', fecha_compra: '2024-06-10', garantia_fin: '2027-06-10', estado: 'Operativo' },
      { id_activo: 'ACT-003', id_sucursal: 'SUC-02', codigo_qr: 'QR-TRK-208-BIO01', serie: 'HK-DSK1T-7731C', tipo: 'Biométrico', marca: 'Hikvision', modelo: 'DS-K1T341AMF', fecha_compra: '2024-01-20', garantia_fin: '2026-01-20', estado: 'Operativo' },
      { id_activo: 'ACT-004', id_sucursal: 'SUC-02', codigo_qr: 'QR-TRK-208-NVR01', serie: 'DH-NVR4108-8842D', tipo: 'CCTV / NVR', marca: 'Dahua', modelo: 'NVR4108HS-8P', fecha_compra: '2024-03-15', garantia_fin: '2027-03-15', estado: 'Operativo' },
      { id_activo: 'ACT-005', id_sucursal: 'SUC-03', codigo_qr: 'QR-TRK-315-SCN03', serie: 'ZB-TC22-5501E', tipo: 'Escáner Móvil', marca: 'Zebra', modelo: 'TC22 WLAN', fecha_compra: '2025-02-05', garantia_fin: '2028-02-05', estado: 'En revisión' },
      { id_activo: 'ACT-006', id_sucursal: 'SUC-04', codigo_qr: 'QR-TRK-422-IMP01', serie: 'CN-IR3025-1180F', tipo: 'Multifuncional', marca: 'Canon', modelo: 'imageRUNNER C3025', fecha_compra: '2023-11-12', garantia_fin: '2026-11-12', estado: 'Operativo' }
    ];

    // Incluye 3 incidencias recientes sobre Dahua NVR4108HS-8P para disparar RF-08 (Analítica Predictiva)
    const tickets = [
      {
        id_ticket: 'TCK-2026-1001',
        id_sucursal: 'SUC-01',
        id_activo: 'ACT-001',
        id_reporta: 'USR-06',
        id_tecnico: 'USR-03',
        categoria: 'CCTV / Videovigilancia',
        prioridad: 'Critica',
        estado: 'Asignado',
        descripcion: 'NVR pierde grabación de cámaras 3 y 4 y muestra alerta de disco duro SMART.',
        fecha_apertura: hoursAgo(2.2),
        sla_limite: hoursFromNow(1.8),
        fecha_cierre: null,
        diagnostico: '',
        sla_cumplido: null,
        version: 1,
        sincronizado: true,
        evidencias: []
      },
      {
        id_ticket: 'TCK-2026-1002',
        id_sucursal: 'SUC-03',
        id_activo: 'ACT-005',
        id_reporta: 'USR-06',
        id_tecnico: 'USR-04',
        categoria: 'Escáner / Movilidad',
        prioridad: 'Alta',
        estado: 'En proceso',
        descripcion: 'Escáner Zebra TC22 no lee códigos en almacén y se desconecta del Wi-Fi corporativo.',
        fecha_apertura: hoursAgo(5),
        sla_limite: hoursFromNow(7),
        fecha_cierre: null,
        diagnostico: 'Revisión de perfil WLAN en curso.',
        sla_cumplido: null,
        version: 1,
        sincronizado: true,
        evidencias: []
      },
      {
        id_ticket: 'TCK-2026-0995',
        id_sucursal: 'SUC-01',
        id_activo: 'ACT-001',
        id_reporta: 'USR-06',
        id_tecnico: 'USR-03',
        categoria: 'CCTV / Videovigilancia',
        prioridad: 'Alta',
        estado: 'Cerrado',
        descripcion: 'Reinicio intermitente del NVR por sobrecalentamiento en rack.',
        fecha_apertura: daysAgo(18),
        sla_limite: new Date(new Date(daysAgo(18)).getTime() + 12 * 3600000).toISOString(),
        fecha_cierre: new Date(new Date(daysAgo(18)).getTime() + 3.4 * 3600000).toISOString(),
        diagnostico: 'Limpieza de ventilador de chasis y actualización de firmware.',
        sla_cumplido: true,
        version: 2,
        sincronizado: true,
        evidencias: [
          {
            id_evidencia: 'EV-995A1',
            tipo: 'despues',
            nombre_archivo: 'nvr_rack_limpieza.jpg',
            hash_integridad: '8a9f2d4e7c103b5a61f09e22c44d80a1b7c3e91f2a4d60c8e1f3a5b7c9d0e1f2',
            cifrado_reposo: 'AES-256-GCM',
            dias_retencion: 365
          }
        ]
      },
      {
        id_ticket: 'TCK-2026-0988',
        id_sucursal: 'SUC-01',
        id_activo: 'ACT-001',
        id_reporta: 'USR-06',
        id_tecnico: 'USR-03',
        categoria: 'CCTV / Videovigilancia',
        prioridad: 'Critica',
        estado: 'Cerrado',
        descripcion: 'Fuente de alimentación del NVR fuera de rango de voltaje.',
        fecha_apertura: daysAgo(34),
        sla_limite: new Date(new Date(daysAgo(34)).getTime() + 4 * 3600000).toISOString(),
        fecha_cierre: new Date(new Date(daysAgo(34)).getTime() + 2.6 * 3600000).toISOString(),
        diagnostico: 'Sustitución de eliminador 12V y verificación en UPS.',
        sla_cumplido: true,
        version: 2,
        sincronizado: true,
        evidencias: []
      },
      {
        id_ticket: 'TCK-2026-0981',
        id_sucursal: 'SUC-02',
        id_activo: 'ACT-004',
        id_reporta: 'USR-06',
        id_tecnico: 'USR-03',
        categoria: 'CCTV / Videovigilancia',
        prioridad: 'Media',
        estado: 'Cerrado',
        descripcion: 'Falla de sincronización de reloj NTP en NVR4108HS-8P.',
        fecha_apertura: daysAgo(22),
        sla_limite: new Date(new Date(daysAgo(22)).getTime() + 24 * 3600000).toISOString(),
        fecha_cierre: new Date(new Date(daysAgo(22)).getTime() + 5.1 * 3600000).toISOString(),
        diagnostico: 'Reconfiguración de servidor NTP interno y verificación de red.',
        sla_cumplido: true,
        version: 2,
        sincronizado: true,
        evidencias: []
      },
      {
        id_ticket: 'TCK-2026-0975',
        id_sucursal: 'SUC-02',
        id_activo: 'ACT-003',
        id_reporta: 'USR-06',
        id_tecnico: 'USR-03',
        categoria: 'Control Biométrico',
        prioridad: 'Alta',
        estado: 'Cerrado',
        descripcion: 'Lector biométrico Hikvision sin sincronizar marcajes en iVMS-4200.',
        fecha_apertura: daysAgo(9),
        sla_limite: new Date(new Date(daysAgo(9)).getTime() + 12 * 3600000).toISOString(),
        fecha_cierre: new Date(new Date(daysAgo(9)).getTime() + 3.8 * 3600000).toISOString(),
        diagnostico: 'Restablecimiento de IP estática y sincronización de base biométrica.',
        sla_cumplido: true,
        version: 2,
        sincronizado: true,
        evidencias: []
      }
    ];

    const mantenimientos = [
      {
        id_mant: 'MNT-2026-301',
        id_activo: 'ACT-002',
        id_sucursal: 'SUC-01',
        id_tecnico: 'USR-03',
        fecha_programada: hoursFromNow(28), // < 48h -> dispara alerta RF-06
        estado: 'Programado',
        checklist: [
          { tarea: 'Limpieza interna de polvo en NUC POS y verificación térmica', ok: false },
          { tarea: 'Prueba de respaldo de energía UPS y voltaje de línea', ok: false },
          { tarea: 'Verificación de parches de seguridad y estado BitLocker', ok: false }
        ],
        firma: null
      },
      {
        id_mant: 'MNT-2026-302',
        id_activo: 'ACT-003',
        id_sucursal: 'SUC-02',
        id_tecnico: 'USR-03',
        fecha_programada: hoursFromNow(16), // < 48h -> alerta urgente
        estado: 'Programado',
        checklist: [
          { tarea: 'Limpieza de sensor óptico/facial Hikvision', ok: false },
          { tarea: 'Verificación de enlace LAN y sincronización de registros', ok: false },
          { tarea: 'Respaldo de plantillas biométricas autorizadas', ok: false }
        ],
        firma: null
      },
      {
        id_mant: 'MNT-2026-298',
        id_activo: 'ACT-006',
        id_sucursal: 'SUC-04',
        id_tecnico: 'USR-05',
        fecha_programada: daysAgo(4),
        estado: 'Completado',
        checklist: [
          { tarea: 'Limpieza de rodillos de alimentación y escáner', ok: true },
          { tarea: 'Calibración de color y verificación de niveles de tóner', ok: true }
        ],
        firma: 'Firmado electrónicamente'
      }
    ];

    const auditoria = [
      {
        id_auditoria: 'AUD-SEED001',
        timestamp: hoursAgo(2.2),
        id_usuario: 'USR-06',
        usuario_nombre: 'Laura Méndez',
        rol: 'Encargado',
        accion: 'CREATE_TICKET',
        entidad: 'TICKET',
        entidad_id: 'TCK-2026-1001',
        detalle: 'Ticket crítico registrado vía escaneo QR (QR-TRK-104-NVR01). SLA calculado: 4 h.',
        ip_origen: '10.42.10.14'
      },
      {
        id_auditoria: 'AUD-SEED002',
        timestamp: hoursAgo(2.19),
        id_usuario: 'SYSTEM',
        usuario_nombre: 'Motor SLA TrackIT',
        rol: 'Sistema',
        accion: 'AUTO_ASSIGN',
        entidad: 'TICKET',
        entidad_id: 'TCK-2026-1001',
        detalle: 'Asignado automáticamente a Diego Ramírez (Zona Norte).',
        ip_origen: '127.0.0.1'
      }
    ];

    return {
      sucursales,
      usuarios,
      activos,
      tickets,
      mantenimientos,
      auditoria,
      sync_queue: [],
      processed_client_uuids: [],
      sync_logs: [],
      current_user_id: 'USR-01',
      offline_mode: false
    };
  }

  function openIDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined' || location.protocol === 'file:') {
        reject(new Error('IndexedDB omitido en modo file://, usando localStorage'));
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) {
        reject(e);
      }
    });
  }

  async function loadState() {
    try {
      const db = await openIDB();
      const data = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get('singleton');
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => reject(req.error);
      });
      if (data) return data;
    } catch (err) {
      // Fallback a localStorage si el navegador bloquea IDB
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) return JSON.parse(raw);
      } catch (e) { /* ignore */ }
    }
    const seed = getInitialSeed();
    await saveState(seed);
    return seed;
  }

  async function saveState(state) {
    try {
      const db = await openIDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ key: 'singleton', value: state });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      // ignore and fallback
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch (e) { /* ignore */ }
  }

  async function resetState() {
    const seed = getInitialSeed();
    await saveState(seed);
    return seed;
  }

  root.TrackITDB = { loadState, saveState, resetState, getInitialSeed };
})(typeof self !== 'undefined' ? self : this);
