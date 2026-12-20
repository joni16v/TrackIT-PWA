-- =============================================================================
-- TrackIT PWA - Modelo Físico Completo en PostgreSQL 16 (3FN)
-- Incorpora todas las entidades núcleo, BITACORA_AUDITORIA inmutable (RF-10),
-- llaves de idempotencia y control de versiones para sincronización offline (RF-04),
-- y política de cifrado/retención de evidencias (observaciones de entrega parcial).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tabla SUCURSAL
CREATE TABLE sucursal (
    id_sucursal   SERIAL PRIMARY KEY,
    codigo        VARCHAR(20)  NOT NULL UNIQUE,
    nombre        VARCHAR(120) NOT NULL,
    zona          VARCHAR(40)  NOT NULL CHECK (zona IN ('Norte', 'Sur', 'Oriente', 'Poniente', 'Centro')),
    direccion     VARCHAR(250) NOT NULL,
    responsable   VARCHAR(100) NOT NULL,
    horario       VARCHAR(40)  NOT NULL,
    estatus       VARCHAR(20)  NOT NULL DEFAULT 'Activa' CHECK (estatus IN ('Activa', 'Inactiva', 'Mantenimiento')),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 2. Tabla USUARIO (RF-01 RBAC + RNF-03 hash Argon2/bcrypt)
CREATE TABLE usuario (
    id_usuario    SERIAL PRIMARY KEY,
    id_sucursal   INTEGER      REFERENCES sucursal(id_sucursal) ON UPDATE CASCADE ON DELETE RESTRICT,
    nombre        VARCHAR(120) NOT NULL,
    correo        VARCHAR(150) NOT NULL UNIQUE,
    rol           VARCHAR(20)  NOT NULL CHECK (rol IN ('Administrador', 'Coordinador', 'Tecnico', 'Encargado')),
    zona_asignada VARCHAR(40),
    hash_password VARCHAR(255) NOT NULL,
    activo        BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 3. Tabla ACTIVO_TI (RF-05 Inventario QR)
CREATE TABLE activo_ti (
    id_activo     SERIAL PRIMARY KEY,
    id_sucursal   INTEGER      NOT NULL REFERENCES sucursal(id_sucursal) ON UPDATE CASCADE ON DELETE RESTRICT,
    codigo_qr     VARCHAR(64)  NOT NULL UNIQUE,
    numero_serie  VARCHAR(80)  NOT NULL UNIQUE,
    tipo          VARCHAR(50)  NOT NULL,
    marca         VARCHAR(60)  NOT NULL,
    modelo        VARCHAR(80)  NOT NULL,
    fecha_compra  DATE         NOT NULL,
    garantia_fin  DATE         NOT NULL,
    estado        VARCHAR(25)  NOT NULL DEFAULT 'Operativo'
                  CHECK (estado IN ('Operativo', 'En revision', 'Fuera de servicio', 'Baja')),
    CONSTRAINT chk_garantia_valida CHECK (garantia_fin >= fecha_compra)
);

-- 4. Tabla TICKET (RF-02, RF-03, RF-04 Idempotencia + Versionado Optimista, RF-07)
CREATE TABLE ticket (
    id_ticket       SERIAL PRIMARY KEY,
    folio           VARCHAR(30)  NOT NULL UNIQUE,
    client_uuid     UUID         NOT NULL UNIQUE, -- Llave de idempotencia anti-duplicados offline
    id_activo       INTEGER      NOT NULL REFERENCES activo_ti(id_activo) ON UPDATE CASCADE ON DELETE RESTRICT,
    id_reporta      INTEGER      NOT NULL REFERENCES usuario(id_usuario)  ON UPDATE CASCADE ON DELETE RESTRICT,
    id_tecnico      INTEGER      REFERENCES usuario(id_usuario)           ON UPDATE CASCADE ON DELETE SET NULL,
    categoria       VARCHAR(60)  NOT NULL,
    prioridad       VARCHAR(15)  NOT NULL CHECK (prioridad IN ('Critica', 'Alta', 'Media')),
    estado          VARCHAR(20)  NOT NULL DEFAULT 'Asignado'
                    CHECK (estado IN ('Abierto', 'Asignado', 'En proceso', 'Cerrado', 'Escalado')),
    descripcion     TEXT         NOT NULL,
    fecha_apertura  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    sla_limite      TIMESTAMPTZ  NOT NULL,
    fecha_cierre    TIMESTAMPTZ,
    diagnostico     TEXT,
    sla_cumplido    BOOLEAN,
    version         INTEGER      NOT NULL DEFAULT 1 CHECK (version >= 1), -- Control concurrencia optimista
    CONSTRAINT chk_sla_coherente   CHECK (sla_limite > fecha_apertura),
    CONSTRAINT chk_cierre_coherente CHECK (fecha_cierre IS NULL OR fecha_cierre >= fecha_apertura),
    CONSTRAINT chk_rn01_diagnostico CHECK (estado <> 'Cerrado' OR (diagnostico IS NOT NULL AND LENGTH(TRIM(diagnostico)) >= 10))
);

-- 5. Tabla MANTENIMIENTO (RF-06 Preventivos y alertas 48h)
CREATE TABLE mantenimiento (
    id_mant          SERIAL PRIMARY KEY,
    id_activo        INTEGER      NOT NULL REFERENCES activo_ti(id_activo) ON UPDATE CASCADE ON DELETE RESTRICT,
    id_tecnico       INTEGER      NOT NULL REFERENCES usuario(id_usuario)  ON UPDATE CASCADE ON DELETE RESTRICT,
    fecha_programada TIMESTAMPTZ  NOT NULL,
    checklist_json   JSONB        NOT NULL,
    firma_url        VARCHAR(500),
    alerta_48h_enviada BOOLEAN    NOT NULL DEFAULT FALSE,
    estado           VARCHAR(20)  NOT NULL DEFAULT 'Programado'
                     CHECK (estado IN ('Programado', 'En ejecucion', 'Completado', 'Vencido'))
);

-- 6. Tabla EVIDENCIA (RF-07 + Protección AES-256, SHA-256 y política de retención)
CREATE TABLE evidencia (
    id_evidencia          SERIAL PRIMARY KEY,
    id_ticket             INTEGER      REFERENCES ticket(id_ticket)           ON UPDATE CASCADE ON DELETE CASCADE,
    id_mant               INTEGER      REFERENCES mantenimiento(id_mant)      ON UPDATE CASCADE ON DELETE CASCADE,
    tipo                  VARCHAR(20)  NOT NULL CHECK (tipo IN ('antes', 'despues', 'firma')),
    url_archivo           VARCHAR(500) NOT NULL,
    hash_integridad       CHAR(64)     NOT NULL, -- SHA-256 hexadecimal
    cifrado_algoritmo     VARCHAR(30)  NOT NULL DEFAULT 'AES-256-GCM',
    fecha_carga           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    fecha_retencion_hasta TIMESTAMPTZ  NOT NULL, -- 365 días fotos / 730 días actas firmadas
    CONSTRAINT chk_evidencia_vinculo CHECK (id_ticket IS NOT NULL OR id_mant IS NOT NULL),
    CONSTRAINT chk_retencion_valida  CHECK (fecha_retencion_hasta > fecha_carga)
);

-- 7. Tabla BITACORA_AUDITORIA (RF-10 · Incorporada explícitamente al modelo físico, solo inserción)
CREATE TABLE bitacora_auditoria (
    id_auditoria   BIGSERIAL    PRIMARY KEY,
    id_usuario     INTEGER      REFERENCES usuario(id_usuario) ON UPDATE CASCADE ON DELETE RESTRICT,
    accion         VARCHAR(60)  NOT NULL,
    entidad        VARCHAR(40)  NOT NULL,
    entidad_id     VARCHAR(60)  NOT NULL,
    detalle        JSONB        NOT NULL,
    ip_origen      INET         NOT NULL,
    fecha_evento   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Protección de inmutabilidad en BITACORA_AUDITORIA (bloquea UPDATE y DELETE)
CREATE OR REPLACE FUNCTION fn_bloquear_modificacion_auditoria()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'BITACORA_AUDITORIA es de solo insercion (RF-10): operacion % prohibida.', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_auditoria_inmutable
BEFORE UPDATE OR DELETE ON bitacora_auditoria
FOR EACH ROW EXECUTE FUNCTION fn_bloquear_modificacion_auditoria();

-- Índices para cumplir RNF-01 (< 2s con 250 usuarios) y RNF-06 (1,500 sucursales / 100k activos)
CREATE INDEX idx_activo_sucursal       ON activo_ti (id_sucursal, estado);
CREATE INDEX idx_ticket_estado_sla     ON ticket (estado, sla_limite) WHERE estado <> 'Cerrado';
CREATE INDEX idx_ticket_activo_fecha   ON ticket (id_activo, fecha_apertura DESC);
CREATE INDEX idx_mant_programada       ON mantenimiento (fecha_programada) WHERE estado = 'Programado';
CREATE INDEX idx_auditoria_fecha       ON bitacora_auditoria (fecha_evento DESC, entidad);

-- Consulta analítica RF-08: Detección predictiva de recurrencia (>= 3 fallas en 60 días)
-- SELECT a.codigo_qr, a.marca, a.modelo, COUNT(t.id_ticket) AS incidencias_60d
-- FROM ticket t
-- JOIN activo_ti a ON a.id_activo = t.id_activo
-- WHERE t.fecha_apertura >= NOW() - INTERVAL '60 days'
-- GROUP BY a.codigo_qr, a.marca, a.modelo
-- HAVING COUNT(t.id_ticket) >= 3
-- ORDER BY incidencias_60d DESC;
