import 'dotenv/config';
import type { Request, Response, NextFunction } from 'express';
import type BetterSqlite3 from 'better-sqlite3';
import { createClient, type Client, type InArgs } from '@libsql/client';
import path from 'path';
import fs from 'fs';

export type DatabaseMode = 'turso-libsql' | 'local-sqlite' | 'ephemeral-tmp-sqlite';

export const CURRENT_SCHEMA_VERSION = 4;

export interface DbExecutor {
  all<T = any>(sql: string, params?: any[]): Promise<T[]>;
  get<T = any>(sql: string, params?: any[]): Promise<T | undefined>;
  run(sql: string, params?: any[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

export interface DatabaseConfigDiagnostics {
  mode: DatabaseMode;
  persistent: boolean;
  productionVerifiedPersistent: boolean;
  isVercel: boolean;
  isVercelProduction: boolean;
  isServerless: boolean;
  tursoUrlConfigured: boolean;
  tursoUrlSource: string | null;
  tursoUrlProtocolValid: boolean;
  tursoAuthTokenConfigured: boolean;
  tursoAuthTokenSource: string | null;
  tursoConfigValid: boolean;
  failClosedTriggered: boolean;
  configErrorCode: string | null;
  configErrorMessage: string | null;
  schemaVersion: number;
}

export class DatabaseConfigurationError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(code: string, message: string, status = 503) {
    super(message);
    this.name = 'DatabaseConfigurationError';
    this.code = code;
    this.status = status;
  }
}

const ALLOWED_LIBSQL_PROTOCOLS = new Set(['libsql:', 'https:', 'http:', 'wss:', 'ws:']);
const REMOTE_AUTH_REQUIRED_PROTOCOLS = new Set(['libsql:', 'https:', 'wss:']);
const ALLOWED_MIGRATION_TABLES = new Set([
  'vehicles',
  'bookings',
  'travel_bookings',
  'travel_cities',
  'travel_city_routes',
  'travel_settings',
  'travel_provinces',
  'travel_schedules',
  'assistant_faqs',
]);

/**
 * Scrubs URLs, tokens, or credential patterns from any error message so
 * database diagnostics never leak secrets in logs or API responses.
 */
export function sanitizeDbErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Database error');
  return raw
    .replace(/(?:libsql|https?|wss?):\/\/[^\s'"`]+/gi, '[REDACTED_DB_URL]')
    .replace(/(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '[REDACTED_AUTH]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_TOKEN]')
    .replace(/(?:authToken|token|password|secret|key)\s*[:=]\s*[^\s,;'"`]+/gi, '[REDACTED_SECRET]')
    .slice(0, 320);
}

function getRuntimeFlags() {
  const isVercel = Boolean(process.env.VERCEL);
  const vercelEnv = (process.env.VERCEL_ENV || '').trim().toLowerCase();
  const nodeEnv = (process.env.NODE_ENV || '').trim().toLowerCase();
  const isVercelProduction = Boolean(
    isVercel && (vercelEnv === 'production' || (!vercelEnv && nodeEnv === 'production'))
  );
  const isServerless = Boolean(isVercel || process.env.AWS_LAMBDA_FUNCTION_NAME);
  return { isVercel, isVercelProduction, isServerless };
}

interface ResolvedTursoInspection {
  config: { url: string; authToken?: string } | null;
  tursoUrlConfigured: boolean;
  tursoUrlSource: string | null;
  tursoUrlProtocolValid: boolean;
  tursoAuthTokenConfigured: boolean;
  tursoAuthTokenSource: string | null;
  tursoConfigValid: boolean;
  configErrorCode: string | null;
  configErrorMessage: string | null;
}

function inspectTursoConfig(): ResolvedTursoInspection {
  const urlCandidates: Array<[string, string | undefined]> = [
    ['TURSO_DATABASE_URL', process.env.TURSO_DATABASE_URL],
    ['LIBSQL_URL', process.env.LIBSQL_URL],
    ['LIBSQL_DATABASE_URL', process.env.LIBSQL_DATABASE_URL],
    ['DATABASE_URL', process.env.DATABASE_URL],
  ];

  const tokenCandidates: Array<[string, string | undefined]> = [
    ['TURSO_AUTH_TOKEN', process.env.TURSO_AUTH_TOKEN],
    ['LIBSQL_AUTH_TOKEN', process.env.LIBSQL_AUTH_TOKEN],
    ['DATABASE_AUTH_TOKEN', process.env.DATABASE_AUTH_TOKEN],
    ['TURSO_TOKEN', process.env.TURSO_TOKEN],
  ];

  let foundUrlSource: string | null = null;
  let foundRawUrl = '';
  for (const [name, raw] of urlCandidates) {
    const trimmed = (raw || '').trim();
    if (trimmed) {
      foundUrlSource = name;
      foundRawUrl = trimmed;
      break;
    }
  }

  let foundTokenSource: string | null = null;
  let foundAuthToken: string | undefined;
  for (const [name, raw] of tokenCandidates) {
    const trimmed = (raw || '').trim();
    if (trimmed) {
      foundTokenSource = name;
      foundAuthToken = trimmed;
      break;
    }
  }

  const tursoUrlConfigured = Boolean(foundUrlSource);
  const tursoAuthTokenConfigured = Boolean(foundTokenSource);

  if (!tursoUrlConfigured) {
    return {
      config: null,
      tursoUrlConfigured: false,
      tursoUrlSource: null,
      tursoUrlProtocolValid: false,
      tursoAuthTokenConfigured,
      tursoAuthTokenSource: foundTokenSource,
      tursoConfigValid: false,
      configErrorCode: null,
      configErrorMessage: null,
    };
  }

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(foundRawUrl);
  } catch {
    parsedUrl = null;
  }

  if (!parsedUrl || !ALLOWED_LIBSQL_PROTOCOLS.has(parsedUrl.protocol) || !parsedUrl.hostname) {
    return {
      config: null,
      tursoUrlConfigured: true,
      tursoUrlSource: foundUrlSource,
      tursoUrlProtocolValid: false,
      tursoAuthTokenConfigured,
      tursoAuthTokenSource: foundTokenSource,
      tursoConfigValid: false,
      configErrorCode: 'TURSO_DATABASE_URL_INVALID',
      configErrorMessage: `Format ${foundUrlSource} tidak valid untuk Turso/libSQL. Gunakan URL berawalan libsql:// atau https:// yang sah.`,
    };
  }

  const hostnameLower = parsedUrl.hostname.toLowerCase();
  const isLoopbackHost =
    hostnameLower === 'localhost' || hostnameLower === '127.0.0.1' || hostnameLower === '::1';
  const requiresAuthToken = REMOTE_AUTH_REQUIRED_PROTOCOLS.has(parsedUrl.protocol) && !isLoopbackHost;

  if (requiresAuthToken && !tursoAuthTokenConfigured) {
    return {
      config: null,
      tursoUrlConfigured: true,
      tursoUrlSource: foundUrlSource,
      tursoUrlProtocolValid: true,
      tursoAuthTokenConfigured: false,
      tursoAuthTokenSource: null,
      tursoConfigValid: false,
      configErrorCode: 'TURSO_AUTH_TOKEN_MISSING',
      configErrorMessage:
        'TURSO_AUTH_TOKEN wajib dikonfigurasi bersama TURSO_DATABASE_URL untuk koneksi Turso/libSQL remote.',
    };
  }

  return {
    config: { url: foundRawUrl, authToken: foundAuthToken },
    tursoUrlConfigured: true,
    tursoUrlSource: foundUrlSource,
    tursoUrlProtocolValid: true,
    tursoAuthTokenConfigured,
    tursoAuthTokenSource: foundTokenSource,
    tursoConfigValid: true,
    configErrorCode: null,
    configErrorMessage: null,
  };
}

let libsqlClient: Client | null = null;
let libsqlResolved = false;
let sqliteDb: BetterSqlite3.Database | null = null;
let sqliteInitPromise: Promise<BetterSqlite3.Database> | null = null;
let observedSchemaVersion = 0;

function computeCurrentDiagnostics(): DatabaseConfigDiagnostics {
  const { isVercel, isVercelProduction, isServerless } = getRuntimeFlags();
  const turso = inspectTursoConfig();

  let mode: DatabaseMode;
  let failClosedTriggered = false;
  let configErrorCode = turso.configErrorCode;
  let configErrorMessage = turso.configErrorMessage;

  if (turso.tursoConfigValid && turso.config) {
    mode = 'turso-libsql';
  } else if (isServerless) {
    mode = 'ephemeral-tmp-sqlite';
    if (isVercelProduction) {
      failClosedTriggered = true;
      if (!configErrorCode) {
        configErrorCode = 'PERSISTENT_DATABASE_REQUIRED';
        configErrorMessage =
          'Vercel Production wajib menggunakan database persisten Turso/libSQL. Konfigurasikan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN pada Environment Variables Vercel (Production) lalu redeploy.';
      }
    }
  } else {
    mode = 'local-sqlite';
    // If a Turso URL was explicitly configured locally but invalid/missing token, fail closed instead of silently writing to local SQLite
    if (turso.tursoUrlConfigured && !turso.tursoConfigValid) {
      failClosedTriggered = true;
    }
  }

  const persistent = mode !== 'ephemeral-tmp-sqlite' && !failClosedTriggered;
  const productionVerifiedPersistent = mode === 'turso-libsql' && turso.tursoConfigValid && !failClosedTriggered;

  return {
    mode,
    persistent,
    productionVerifiedPersistent,
    isVercel,
    isVercelProduction,
    isServerless,
    tursoUrlConfigured: turso.tursoUrlConfigured,
    tursoUrlSource: turso.tursoUrlSource,
    tursoUrlProtocolValid: turso.tursoUrlProtocolValid,
    tursoAuthTokenConfigured: turso.tursoAuthTokenConfigured,
    tursoAuthTokenSource: turso.tursoAuthTokenSource,
    tursoConfigValid: turso.tursoConfigValid,
    failClosedTriggered,
    configErrorCode,
    configErrorMessage,
    schemaVersion: observedSchemaVersion,
  };
}

function assertDatabaseConfigurationAllowed(): ResolvedTursoInspection {
  const diag = computeCurrentDiagnostics();
  const turso = inspectTursoConfig();

  if (diag.failClosedTriggered) {
    throw new DatabaseConfigurationError(
      diag.configErrorCode || 'PERSISTENT_DATABASE_REQUIRED',
      diag.configErrorMessage ||
        'Konfigurasi database persisten belum valid untuk environment ini.',
      503
    );
  }

  return turso;
}

function getLibSqlClient(): Client | null {
  const turso = assertDatabaseConfigurationAllowed();
  if (!libsqlResolved) {
    libsqlResolved = true;
    if (turso.tursoConfigValid && turso.config) {
      libsqlClient = createClient({
        url: turso.config.url,
        authToken: turso.config.authToken,
      });
    }
  }
  return libsqlClient;
}

function resolveLocalSqlitePath(): { dataDir: string; dbPath: string } {
  const { isServerless } = getRuntimeFlags();
  if (isServerless) {
    return { dataDir: '/tmp', dbPath: path.join('/tmp', 'sjtrans.db') };
  }

  const customPath = (process.env.SJT_SQLITE_PATH || '').trim();
  if (customPath) {
    const resolved = path.resolve(customPath);
    return { dataDir: path.dirname(resolved), dbPath: resolved };
  }

  const dataDir = path.resolve(process.cwd(), 'data');
  return { dataDir, dbPath: path.join(dataDir, 'sjtrans.db') };
}

async function getSqliteInstance(): Promise<BetterSqlite3.Database> {
  // Never allow SQLite fallback in Vercel Production or when explicit Turso config is invalid
  assertDatabaseConfigurationAllowed();

  if (sqliteDb) return sqliteDb;
  if (!sqliteInitPromise) {
    sqliteInitPromise = (async () => {
      const { isServerless, isVercelProduction } = getRuntimeFlags();
      if (isVercelProduction) {
        throw new DatabaseConfigurationError(
          'PERSISTENT_DATABASE_REQUIRED',
          'SQLite lokal/sementara (/tmp) dilarang pada Vercel Production. Konfigurasikan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN.',
          503
        );
      }

      const mod = await import('better-sqlite3');
      const DatabaseCtor = mod.default;

      const { dataDir, dbPath } = resolveLocalSqlitePath();

      if (isServerless) {
        console.warn(
          '[DB WARNING] Running on serverless preview without TURSO_DATABASE_URL. Ephemeral /tmp SQLite is read-only for protected mutations; configure TURSO_DATABASE_URL & TURSO_AUTH_TOKEN for persistence.'
        );
      }

      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }

      const instance = new DatabaseCtor(dbPath);

      try {
        instance.pragma('journal_mode = WAL');
        instance.pragma('synchronous = FULL');
        instance.pragma('wal_autocheckpoint = 100');
        instance.pragma('busy_timeout = 5000');
        instance.pragma('foreign_keys = ON');
      } catch (err) {
        console.warn('[DB Pragma warning]:', sanitizeDbErrorMessage(err));
      }

      sqliteDb = instance;
      return instance;
    })().catch((err) => {
      sqliteInitPromise = null;
      throw err;
    });
  }
  return sqliteInitPromise;
}

export function checkpointDatabase(): void {
  if (!sqliteDb) return;
  try {
    sqliteDb.pragma('wal_checkpoint(TRUNCATE)');
  } catch (err) {
    console.warn('[DB Checkpoint warning]:', sanitizeDbErrorMessage(err));
  }
}

export function getDatabaseDiagnostics(): DatabaseConfigDiagnostics {
  return computeCurrentDiagnostics();
}

export function getDatabaseMode(): DatabaseMode {
  return computeCurrentDiagnostics().mode;
}

export function isPersistentDatabase(): boolean {
  return computeCurrentDiagnostics().persistent;
}

export function getSchemaVersion(): number {
  return observedSchemaVersion;
}

/**
 * Shared Express middleware that blocks ANY data-mutating endpoint (INSERT/UPDATE/DELETE)
 * whenever the runtime database is not persistent (e.g. serverless /tmp or fail-closed production).
 */
export function requirePersistentStorage(_req: Request, res: Response, next: NextFunction) {
  const diag = computeCurrentDiagnostics();
  if (!diag.persistent) {
    return res.status(503).json({
      success: false,
      code: 'PERSISTENT_DATABASE_REQUIRED',
      databaseMode: diag.mode,
      persistentDatabase: false,
      message:
        diag.configErrorMessage ||
        'Penyimpanan permanen belum aktif pada server ini (server masih menggunakan penyimpanan sementara /tmp). Konfigurasikan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN pada Environment Variables Vercel lalu redeploy agar data tersimpan permanen.',
    });
  }
  return next();
}

function normalizeLibSqlRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  return out as T;
}

function toLibSqlArgs(params?: any[]): InArgs {
  if (!params || params.length === 0) return [];
  return params.map((p) => (p === undefined ? null : p));
}

function createSqliteExecutor(instance: BetterSqlite3.Database): DbExecutor {
  return {
    async all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      return instance.prepare(sql).all(...params) as T[];
    },
    async get<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
      return instance.prepare(sql).get(...params) as T | undefined;
    },
    async run(sql: string, params: any[] = []): Promise<{ changes: number }> {
      const info = instance.prepare(sql).run(...params);
      return { changes: Number(info.changes || 0) };
    },
    async exec(sql: string): Promise<void> {
      instance.exec(sql);
    },
  };
}

function createLazySqliteExecutor(): DbExecutor {
  return {
    async all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      const instance = await getSqliteInstance();
      return instance.prepare(sql).all(...params) as T[];
    },
    async get<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
      const instance = await getSqliteInstance();
      return instance.prepare(sql).get(...params) as T | undefined;
    },
    async run(sql: string, params: any[] = []): Promise<{ changes: number }> {
      const instance = await getSqliteInstance();
      const info = instance.prepare(sql).run(...params);
      return { changes: Number(info.changes || 0) };
    },
    async exec(sql: string): Promise<void> {
      const instance = await getSqliteInstance();
      instance.exec(sql);
    },
  };
}

function createLibSqlExecutor(client: Client): DbExecutor {
  return {
    async all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      const res = await client.execute({ sql, args: toLibSqlArgs(params) });
      return res.rows.map((r) => normalizeLibSqlRow<T>(r as unknown as Record<string, unknown>));
    },
    async get<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
      const res = await client.execute({ sql, args: toLibSqlArgs(params) });
      if (!res.rows.length) return undefined;
      return normalizeLibSqlRow<T>(res.rows[0] as unknown as Record<string, unknown>);
    },
    async run(sql: string, params: any[] = []): Promise<{ changes: number }> {
      const res = await client.execute({ sql, args: toLibSqlArgs(params) });
      return { changes: Number(res.rowsAffected || 0) };
    },
    async exec(sql: string): Promise<void> {
      await client.executeMultiple(sql);
    },
  };
}

export const dbAdapter: DbExecutor = {
  async all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
    const remote = getLibSqlClient();
    if (remote) return createLibSqlExecutor(remote).all<T>(sql, params);
    return createLazySqliteExecutor().all<T>(sql, params);
  },
  async get<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
    const remote = getLibSqlClient();
    if (remote) return createLibSqlExecutor(remote).get<T>(sql, params);
    return createLazySqliteExecutor().get<T>(sql, params);
  },
  async run(sql: string, params: any[] = []): Promise<{ changes: number }> {
    const remote = getLibSqlClient();
    if (remote) return createLibSqlExecutor(remote).run(sql, params);
    return createLazySqliteExecutor().run(sql, params);
  },
  async exec(sql: string): Promise<void> {
    const remote = getLibSqlClient();
    if (remote) return createLibSqlExecutor(remote).exec(sql);
    return createLazySqliteExecutor().exec(sql);
  },
};

// Serialize async transactions on single local SQLite connection
let sqliteTxQueue: Promise<unknown> = Promise.resolve();

export async function dbTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  const remote = getLibSqlClient();
  if (remote) {
    const tx = await remote.transaction('write');
    const txExec: DbExecutor = {
      async all<R = any>(sql: string, params: any[] = []): Promise<R[]> {
        const res = await tx.execute({ sql, args: toLibSqlArgs(params) });
        return res.rows.map((r) => normalizeLibSqlRow<R>(r as unknown as Record<string, unknown>));
      },
      async get<R = any>(sql: string, params: any[] = []): Promise<R | undefined> {
        const res = await tx.execute({ sql, args: toLibSqlArgs(params) });
        if (!res.rows.length) return undefined;
        return normalizeLibSqlRow<R>(res.rows[0] as unknown as Record<string, unknown>);
      },
      async run(sql: string, params: any[] = []): Promise<{ changes: number }> {
        const res = await tx.execute({ sql, args: toLibSqlArgs(params) });
        return { changes: Number(res.rowsAffected || 0) };
      },
      async exec(sql: string): Promise<void> {
        await tx.execute(sql);
      },
    };
    try {
      const result = await fn(txExec);
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {}
      throw err;
    }
  }

  // Local SQLite serialized transaction
  const runTask = async (): Promise<T> => {
    const instance = await getSqliteInstance();
    const exec = createSqliteExecutor(instance);
    instance.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(exec);
      instance.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        instance.exec('ROLLBACK');
      } catch {}
      throw err;
    }
  };

  const next = sqliteTxQueue.then(runTask, runTask);
  sqliteTxQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function addColumnIfMissing(tableName: string, columnName: string, columnSqlDef: string): Promise<void> {
  if (!ALLOWED_MIGRATION_TABLES.has(tableName)) {
    throw new Error(`Unsupported migration table: ${tableName}`);
  }
  const cols = await dbAdapter.all<{ name: string }>(`PRAGMA table_info(${tableName})`);
  if (cols.some((c) => c.name === columnName)) {
    return;
  }
  await dbAdapter.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnSqlDef};`);
}

let initPromise: Promise<void> | null = null;

export function ensureDatabaseReady(): Promise<void> {
  if (!initPromise) {
    initPromise = initDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const TARGET_UNIQUE_RENTAL_INDEX_SQL = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_vehicle_rental_date
  ON bookings(assigned_vehicle_id, booking_date)
  WHERE service_type = 'rental'
    AND assigned_vehicle_id IS NOT NULL
    AND booking_status NOT IN ('cancelled')
    AND payment_status NOT IN ('failed', 'expired', 'cancelled');
`;

/**
 * Ensures the anti-double-booking unique index exists with the correct partial filter
 * WITHOUT ever leaving a window where the unique constraint is dropped.
 */
async function ensureUniqueVehicleRentalIndexZeroGap(): Promise<void> {
  const existingIndex = await dbAdapter.get<{ sql: string | null }>(
    `SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_unique_vehicle_rental_date'`
  );

  if (!existingIndex) {
    await dbAdapter.exec(TARGET_UNIQUE_RENTAL_INDEX_SQL);
    return;
  }

  const normalizedSql = String(existingIndex.sql || '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const hasExpectedFilter =
    normalizedSql.includes("service_type = 'rental'") &&
    normalizedSql.includes('assigned_vehicle_id is not null') &&
    normalizedSql.includes("booking_status not in ('cancelled')") &&
    normalizedSql.includes("payment_status not in ('failed', 'expired', 'cancelled')");

  // Already up-to-date: do NOT drop or recreate!
  if (hasExpectedFilter) {
    return;
  }

  // Legacy index definition detected: create replacement guard unique index FIRST
  // so double-booking remains blocked continuously during index swap.
  await dbAdapter.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_vehicle_rental_date_guard
    ON bookings(assigned_vehicle_id, booking_date)
    WHERE service_type = 'rental'
      AND assigned_vehicle_id IS NOT NULL
      AND booking_status NOT IN ('cancelled')
      AND payment_status NOT IN ('failed', 'expired', 'cancelled');
  `);

  await dbTransaction(async (tx) => {
    await tx.exec(`DROP INDEX IF EXISTS idx_unique_vehicle_rental_date;`);
    await tx.exec(TARGET_UNIQUE_RENTAL_INDEX_SQL);
    await tx.exec(`DROP INDEX IF EXISTS idx_unique_vehicle_rental_date_guard;`);
  });
}

async function runMigrationV1BaseSchema(): Promise<void> {
  await dbAdapter.exec(`
    -- Tabel Konfigurasi Sistem
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Kendaraan (Armada Mobil Listrik)
    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      model TEXT NOT NULL,
      plate_number TEXT UNIQUE NOT NULL,
      city TEXT NOT NULL,
      driver_name TEXT,
      driver_phone TEXT,
      dedicated_driver_id TEXT,
      is_active INTEGER DEFAULT 1,
      in_maintenance INTEGER DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Driver
    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      id_card_number TEXT,
      assigned_vehicle_id TEXT,
      is_active INTEGER DEFAULT 1,
      auth_pin TEXT DEFAULT '123456',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Aturan Harga Rental
    CREATE TABLE IF NOT EXISTS rental_pricing (
      id TEXT PRIMARY KEY,
      vehicle_model TEXT NOT NULL,
      city TEXT NOT NULL,
      duration_hours INTEGER NOT NULL,
      km_limit INTEGER NOT NULL,
      price INTEGER NOT NULL,
      overtime_rate_per_hour INTEGER DEFAULT 50000,
      extra_km_rate INTEGER DEFAULT 2500,
      is_active INTEGER DEFAULT 1,
      UNIQUE(vehicle_model, city, duration_hours)
    );

    -- Tabel Booking (Rental, Taksi & Travel)
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_number TEXT UNIQUE NOT NULL,
      service_type TEXT NOT NULL,
      city TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      booking_time TEXT,

      vehicle_model TEXT,
      duration_hours INTEGER,
      km_limit INTEGER,
      assigned_vehicle_id TEXT,

      pickup_address TEXT NOT NULL,
      dropoff_address TEXT NOT NULL,
      pickup_lat REAL,
      pickup_lng REAL,
      dropoff_lat REAL,
      dropoff_lng REAL,
      distance_km REAL,

      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_email TEXT,
      passenger_count INTEGER DEFAULT 1,
      notes TEXT,

      -- Keuangan & Pembayaran (ArtoPay Payment Link)
      total_amount INTEGER NOT NULL,
      unique_code INTEGER DEFAULT 0,
      payment_provider TEXT DEFAULT 'artopay',
      payment_link_id TEXT,
      payment_url TEXT,
      payment_reference TEXT,
      payment_method TEXT,
      payment_status TEXT DEFAULT 'pending',
      transaction_ref TEXT,
      provider_transaction_id TEXT,
      paid_at DATETIME,
      payment_paid_at DATETIME,
      expires_at DATETIME,
      payment_expires_at DATETIME,
      payment_callback_data TEXT,
      webhook_status TEXT DEFAULT 'waiting',
      webhook_received_at DATETIME,
      payment_attempt_count INTEGER DEFAULT 0,
      booking_access_token TEXT,
      invoice_number TEXT,
      invoice_issued_at DATETIME,
      invoice_access_token TEXT,

      -- Legacy compatibility fields
      admin_confirmed_at DATETIME,
      admin_notes TEXT,
      proof_image_url TEXT,

      -- Operasional & Driver
      booking_status TEXT DEFAULT 'pending_payment',
      assigned_driver_id TEXT,
      driver_status TEXT DEFAULT 'waiting_confirmation',
      driver_confirmed_at DATETIME,

      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Log Webhook Callback & Idempotency ArtoPay
    CREATE TABLE IF NOT EXISTS payment_callbacks (
      id TEXT PRIMARY KEY,
      callback_id TEXT UNIQUE,
      provider TEXT NOT NULL DEFAULT 'artopay',
      reference_code TEXT,
      provider_transaction_id TEXT,
      booking_number TEXT,
      event_status TEXT,
      amount INTEGER,
      currency TEXT,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      processing_status TEXT NOT NULL,
      raw_payload TEXT,
      headers_summary TEXT,
      received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      processed_at DATETIME
    );

    -- Tabel Log Webhook Legacy
    CREATE TABLE IF NOT EXISTS webhook_logs (
      id TEXT PRIMARY KEY,
      reference_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload TEXT,
      processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      is_success INTEGER DEFAULT 1
    );

    -- Tabel Audit Log
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Tabel Ulasan Pelanggan
    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      customer_name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT 'Surabaya',
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- =========================================================
    -- LAYANAN TRAVEL (MODUL TERPISAH DARI RENTAL MOBIL)
    -- =========================================================

    CREATE TABLE IF NOT EXISTS travel_settings (
      id TEXT PRIMARY KEY,
      is_active INTEGER NOT NULL DEFAULT 1,
      service_name TEXT NOT NULL DEFAULT 'Travel Surabaya EV',
      min_passengers INTEGER NOT NULL DEFAULT 1,
      max_passengers INTEGER NOT NULL DEFAULT 4,
      base_fare INTEGER NOT NULL DEFAULT 0,
      extra_fare INTEGER NOT NULL DEFAULT 0,
      rate_per_km INTEGER NOT NULL DEFAULT 0,
      allow_one_way INTEGER NOT NULL DEFAULT 1,
      allow_round_trip INTEGER NOT NULL DEFAULT 1,
      booking_terms TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS travel_provinces (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS travel_cities (
      id TEXT PRIMARY KEY,
      province_id TEXT NOT NULL,
      name TEXT NOT NULL,
      office_type TEXT NOT NULL DEFAULT 'Lokasi Tujuan Travel',
      office_name TEXT NOT NULL,
      office_address TEXT NOT NULL,
      office_lat REAL NOT NULL,
      office_lng REAL NOT NULL,
      base_fare INTEGER NOT NULL DEFAULT 0,
      rate_per_km INTEGER NOT NULL DEFAULT 0,
      trip_type TEXT NOT NULL DEFAULT 'both',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (province_id) REFERENCES travel_provinces(id)
    );

    CREATE TABLE IF NOT EXISTS travel_city_routes (
      id TEXT PRIMARY KEY,
      city_id TEXT UNIQUE NOT NULL,
      origin_name TEXT NOT NULL,
      origin_address TEXT NOT NULL,
      origin_lat REAL NOT NULL,
      origin_lng REAL NOT NULL,
      outbound_distance_km REAL NOT NULL DEFAULT 0,
      outbound_duration_min INTEGER NOT NULL DEFAULT 0,
      outbound_geometry TEXT,
      return_distance_km REAL NOT NULL DEFAULT 0,
      return_duration_min INTEGER NOT NULL DEFAULT 0,
      return_geometry TEXT,
      round_trip_distance_km REAL NOT NULL DEFAULT 0,
      round_trip_duration_min INTEGER NOT NULL DEFAULT 0,
      routing_provider TEXT DEFAULT 'osrm-driving',
      calculated_at DATETIME,
      approval_status TEXT NOT NULL DEFAULT 'pending',
      approved_at DATETIME,
      approved_by TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (city_id) REFERENCES travel_cities(id)
    );

    CREATE TABLE IF NOT EXISTS travel_schedules (
      id TEXT PRIMARY KEY,
      departure_time TEXT UNIQUE NOT NULL,
      label TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS travel_bookings (
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL,
      booking_number TEXT UNIQUE NOT NULL,
      origin_name TEXT NOT NULL,
      origin_address TEXT NOT NULL,
      origin_lat REAL NOT NULL,
      origin_lng REAL NOT NULL,
      province_id TEXT NOT NULL,
      province_name TEXT NOT NULL,
      city_id TEXT NOT NULL,
      city_name TEXT NOT NULL,
      city_office_name TEXT NOT NULL,
      district_id TEXT NOT NULL DEFAULT '',
      district_name TEXT NOT NULL DEFAULT '',
      district_office_name TEXT NOT NULL DEFAULT '',
      route_id TEXT NOT NULL,
      trip_type TEXT NOT NULL,
      departure_date TEXT NOT NULL,
      departure_time TEXT NOT NULL,
      return_date TEXT,
      return_time TEXT,
      passenger_count INTEGER NOT NULL,
      seg1_distance_km REAL NOT NULL DEFAULT 0,
      seg1_duration_min INTEGER NOT NULL DEFAULT 0,
      seg2_distance_km REAL NOT NULL DEFAULT 0,
      seg2_duration_min INTEGER NOT NULL DEFAULT 0,
      outbound_distance_km REAL NOT NULL DEFAULT 0,
      outbound_duration_min INTEGER NOT NULL DEFAULT 0,
      return_distance_km REAL NOT NULL DEFAULT 0,
      return_duration_min INTEGER NOT NULL DEFAULT 0,
      total_distance_km REAL NOT NULL DEFAULT 0,
      total_duration_min INTEGER NOT NULL DEFAULT 0,
      base_fare INTEGER NOT NULL DEFAULT 0,
      district_extra_fare INTEGER NOT NULL DEFAULT 0,
      distance_fare INTEGER NOT NULL DEFAULT 0,
      one_way_total INTEGER NOT NULL DEFAULT 0,
      round_trip_total INTEGER NOT NULL DEFAULT 0,
      final_total_amount INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    );

    CREATE TABLE IF NOT EXISTS travel_internal_taxi_settings (
      id TEXT PRIMARY KEY,
      taxi_rate_per_km INTEGER NOT NULL DEFAULT 0,
      default_passengers INTEGER NOT NULL DEFAULT 4,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS assistant_faqs (
      id TEXT PRIMARY KEY,
      question TEXT NOT NULL,
      keywords TEXT NOT NULL DEFAULT '',
      answer TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'umum',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Strictly additive, idempotent column checks (only executes ALTER TABLE when column is missing)
  await addColumnIfMissing('vehicles', 'driver_name', 'TEXT');
  await addColumnIfMissing('vehicles', 'driver_phone', 'TEXT');

  await addColumnIfMissing('bookings', 'unique_code', 'INTEGER DEFAULT 0');
  await addColumnIfMissing('bookings', 'admin_confirmed_at', 'DATETIME');
  await addColumnIfMissing('bookings', 'admin_notes', 'TEXT');
  await addColumnIfMissing('bookings', 'proof_image_url', 'TEXT');
  await addColumnIfMissing('bookings', 'transaction_ref', 'TEXT');
  await addColumnIfMissing('bookings', 'customer_email', 'TEXT');
  await addColumnIfMissing('bookings', 'payment_provider', "TEXT DEFAULT 'artopay'");
  await addColumnIfMissing('bookings', 'payment_link_id', 'TEXT');
  await addColumnIfMissing('bookings', 'payment_url', 'TEXT');
  await addColumnIfMissing('bookings', 'payment_reference', 'TEXT');
  await addColumnIfMissing('bookings', 'payment_expires_at', 'DATETIME');
  await addColumnIfMissing('bookings', 'payment_paid_at', 'DATETIME');
  await addColumnIfMissing('bookings', 'provider_transaction_id', 'TEXT');
  await addColumnIfMissing('bookings', 'payment_callback_data', 'TEXT');
  await addColumnIfMissing('bookings', 'webhook_status', "TEXT DEFAULT 'waiting'");
  await addColumnIfMissing('bookings', 'webhook_received_at', 'DATETIME');
  await addColumnIfMissing('bookings', 'payment_attempt_count', 'INTEGER DEFAULT 0');
  await addColumnIfMissing('bookings', 'booking_access_token', 'TEXT');
  await addColumnIfMissing('bookings', 'invoice_number', 'TEXT');
  await addColumnIfMissing('bookings', 'invoice_issued_at', 'DATETIME');
  await addColumnIfMissing('bookings', 'invoice_access_token', 'TEXT');

  await addColumnIfMissing('travel_bookings', 'return_date', 'TEXT');
  await addColumnIfMissing('travel_bookings', 'return_time', 'TEXT');
  await addColumnIfMissing('travel_cities', 'rate_per_km', 'INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('travel_cities', 'trip_type', "TEXT NOT NULL DEFAULT 'both'");
}

async function runMigrationV2Indexes(): Promise<void> {
  await ensureUniqueVehicleRentalIndexZeroGap();

  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_bookings_payment_ref ON bookings(payment_reference);`);
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_bookings_payment_link ON bookings(payment_link_id);`);
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_bookings_provider_tx ON bookings(provider_transaction_id);`);
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_bookings_service_type ON bookings(service_type);`);
  await dbAdapter.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_invoice_number ON bookings(invoice_number) WHERE invoice_number IS NOT NULL;`
  );
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_callbacks_ref ON payment_callbacks(reference_code);`);
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_callbacks_tx ON payment_callbacks(provider_transaction_id);`);
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_travel_cities_province ON travel_cities(province_id);`);
  await dbAdapter.exec(
    `CREATE INDEX IF NOT EXISTS idx_travel_city_routes_status ON travel_city_routes(approval_status, is_active);`
  );
  await dbAdapter.exec(`CREATE INDEX IF NOT EXISTS idx_travel_bookings_booking ON travel_bookings(booking_id);`);
}

/**
 * Strictly NULL-filling, non-destructive one-time backfill for legacy schemas.
 * NEVER overwrites existing payment_provider, vehicle models, cities, pricing, or assigned_vehicle_id.
 */
async function runMigrationV3NonDestructiveNullBackfill(): Promise<void> {
  await dbAdapter.run(
    `UPDATE bookings
     SET payment_expires_at = expires_at
     WHERE payment_expires_at IS NULL AND expires_at IS NOT NULL`
  );
  await dbAdapter.run(
    `UPDATE bookings
     SET payment_paid_at = paid_at
     WHERE payment_paid_at IS NULL AND paid_at IS NOT NULL`
  );
  await dbAdapter.run(
    `UPDATE bookings
     SET payment_reference = booking_number
     WHERE payment_reference IS NULL`
  );
  await dbAdapter.run(
    `UPDATE vehicles
     SET driver_name = (SELECT name FROM drivers WHERE drivers.id = vehicles.dedicated_driver_id)
     WHERE (driver_name IS NULL OR driver_name = '') AND dedicated_driver_id IS NOT NULL`
  );
  await dbAdapter.run(
    `UPDATE vehicles
     SET driver_phone = (SELECT phone FROM drivers WHERE drivers.id = vehicles.dedicated_driver_id)
     WHERE (driver_phone IS NULL OR driver_phone = '') AND dedicated_driver_id IS NOT NULL`
  );
}

/**
 * One-time initial bootstrap seed (Migration V4).
 * - Only populates tables that are completely empty at first bootstrap.
 * - Uses INSERT OR IGNORE exclusively; NEVER runs UPDATE or DELETE.
 * - Never deletes VinFast VF 5 vehicles/pricing, never rewrites Malang -> Sidoarjo,
 *   never clears bookings.assigned_vehicle_id, and never overwrites system_settings.payment_gateway.
 * - Recorded in schema_migrations so subsequent startups/cold-starts NEVER re-run seeding.
 */
async function seedInitialDataOnce(): Promise<void> {
  // 1. Default System Settings (INSERT OR IGNORE only when table is empty; never overwrite existing keys)
  const settingsRow = await dbAdapter.get<{ count: number }>('SELECT count(*) as count FROM system_settings');
  if ((settingsRow?.count || 0) === 0) {
    const defaults: Array<[string, string]> = [
      ['company_name', 'PT SAWAH JAYA TRANS'],
      ['brand_power', 'Smart Journey'],
      ['whatsapp_cs', '085212347289'],
      ['admin_pin', 'admin2026'],
      ['lock_timeout_minutes', '15'],
      ['payment_gateway', 'artopay'],
    ];
    for (const [k, v] of defaults) {
      await dbAdapter.run('INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)', [k, v]);
    }
  }

  // 2. Seed Drivers (only if empty)
  const driversRow = await dbAdapter.get<{ count: number }>('SELECT count(*) as count FROM drivers');
  if ((driversRow?.count || 0) === 0) {
    const drivers = [
      ['DRV-001', 'Budi Santoso', '081234567801', '3578010203850001', '123456', 'Driver Senior Surabaya - Tersertifikasi EV'],
      ['DRV-002', 'Ahmad Fauzi', '081234567802', '3578010203870002', '123456', 'Driver Surabaya - Spesialis Rute Bandara'],
      ['DRV-003', 'Rudi Hermawan', '081234567803', '3515010203890003', '123456', 'Driver Sidoarjo - Pengalaman Luar Kota'],
      ['DRV-004', 'Dwi Cahyono', '081234567804', '3573010203900004', '123456', 'Driver Sidoarjo - Berpengalaman VinFast'],
      ['DRV-005', 'Joko Prasetyo', '081234567805', '3578010203920005', '123456', 'Driver Surabaya/Sidoarjo - Berpengalaman VinFast'],
    ];
    for (const d of drivers) {
      await dbAdapter.run(
        `INSERT OR IGNORE INTO drivers (id, name, phone, id_card_number, auth_pin, notes) VALUES (?, ?, ?, ?, ?, ?)`,
        d
      );
    }
  }

  // 3. Seed Vehicles (only if empty; NEVER delete or alter existing fleet!)
  const fleetRow = await dbAdapter.get<{ count: number }>('SELECT count(*) as count FROM vehicles');
  if ((fleetRow?.count || 0) === 0) {
    await dbAdapter.run(
      `INSERT OR IGNORE INTO vehicles (id, code, model, plate_number, city, driver_name, driver_phone, dedicated_driver_id, is_active, in_maintenance, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`,
      ['VEH-004', 'SJT-VFE34-01', 'VinFast VF e34', 'W 1844 EV', 'Sidoarjo', 'Dwi Cahyono', '081234567804', 'DRV-004', 'Armada Sidoarjo']
    );
    await dbAdapter.run(
      `INSERT OR IGNORE INTO vehicles (id, code, model, plate_number, city, driver_name, driver_phone, dedicated_driver_id, is_active, in_maintenance, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`,
      ['VEH-005', 'SJT-VFE34-02', 'VinFast VF e34', 'L 1855 EV', 'Surabaya', 'Joko Prasetyo', '081234567805', 'DRV-005', 'Armada Surabaya']
    );
  }

  // 4. Seed Pricing (only if empty; NEVER delete existing pricing!)
  const pricingRow = await dbAdapter.get<{ count: number }>('SELECT count(*) as count FROM rental_pricing');
  if ((pricingRow?.count || 0) === 0) {
    const cities = ['Surabaya', 'Sidoarjo', 'Malang'];
    const vfe34Rates = [
      { hours: 3, km: 45, price: 290000 },
      { hours: 5, km: 75, price: 460000 },
      { hours: 8, km: 120, price: 740000 },
      { hours: 12, km: 180, price: 1100000 },
    ];
    for (const city of cities) {
      for (const r of vfe34Rates) {
        await dbAdapter.run(
          `INSERT OR IGNORE INTO rental_pricing (id, vehicle_model, city, duration_hours, km_limit, price, overtime_rate_per_hour, extra_km_rate)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [`PRC-VFE34-${city}-${r.hours}H`, 'VinFast VF e34', city, r.hours, r.km, r.price, 60000, 3000]
        );
      }
    }
  }

  // 5. Seed Initial Customer Reviews (only if empty)
  const reviewsRow = await dbAdapter.get<{ count: number }>('SELECT count(*) as count FROM reviews');
  if ((reviewsRow?.count || 0) === 0) {
    const initialReviews = [
      { name: 'Hendra Wijaya', location: 'Surabaya Pusat', rating: 5, comment: 'Pertama kali nyoba naik mobil listrik VinFast lewat Surabaya EV Rent. Kabinnya beneran senyap, AC dingin banget meski Surabaya lagi panas terik. Driver datang 15 menit lebih awal.', date: '2026-10-12 09:15:00' },
      { name: 'Siti Rahmawati', location: 'Sidoarjo', rating: 5, comment: 'Sewa paket 8 jam buat acara keluarga di Sidoarjo dan lanjut makan malam di Surabaya Barat. Mobil bersih, wangi, dan drivernya sabar banget bawa orang tua saya.', date: '2026-10-14 14:20:00' },
      { name: 'Bambang Kusuma', location: 'Surabaya Barat', rating: 5, comment: 'Buat kebutuhan meeting klien dari luar kota sangat layak. Tidak ada getaran mesin sama sekali, jadi bisa lanjut kerja pakai laptop di kursi belakang dengan nyaman.', date: '2026-10-16 11:05:00' },
      { name: 'Dian Pertiwi', location: 'Rungkut, Surabaya', rating: 5, comment: 'Proses pesan H-1 gampang dan admin responsif banget. Harga paket 5 jam sudah termasuk driver dan listrik, jadi tidak pusing mikir isi bensin.', date: '2026-10-18 16:40:00' },
      { name: 'Arif Nugroho', location: 'Waru, Sidoarjo', rating: 5, comment: 'Jemput tamu perusahaan di sekitar Juanda lanjut keliling kawasan industri Berbek. Pak Joko drivernya hafal jalan tikus jadi bebas macet. Recommended!', date: '2026-10-20 08:30:00' },
      { name: 'Mega Wulandari', location: 'Surabaya Timur', rating: 5, comment: 'Anak saya biasanya gampang mabuk darat kalau naik mobil bensin, tapi kemarin pakai VinFast VF e34 dari Surabaya EV Rent aman banget sampai selesai. Kabinnya luas dan empuk.', date: '2026-10-22 13:10:00' },
      { name: 'Rizky Pratama', location: 'Gubeng, Surabaya', rating: 4, comment: 'Pelayanan sangat memuaskan, unit terawat dan baterai selalu siap penuh. Cuma memang harus pesan minimal H-1, kemarin hampir kehabisan slot akhir pekan.', date: '2026-10-24 17:55:00' },
      { name: 'Lestari Handayani', location: 'Buduran, Sidoarjo', rating: 5, comment: 'Ambil paket 12 jam untuk kunjungan kerja beberapa titik di Sidoarjo dan Gresik pinggir Surabaya. Driver rapi, sopan, dan tidak pernah mengeluh walaupun jadwal padat.', date: '2026-10-26 19:00:00' },
      { name: 'Fajar Santoso', location: 'Darmo, Surabaya', rating: 5, comment: 'Suka sekali dengan transparansi tarifnya. Dari awal pesan di website sudah jelas batas km dan durasinya, pembayaran digitalnya juga langsung terverifikasi otomatis dan cepat.', date: '2026-10-28 10:25:00' },
      { name: 'Nadia Kartika', location: 'Pakuwon, Surabaya', rating: 5, comment: 'Dipakai buat antar jemput acara wisuda di kampus. Mobilnya kelihatan modern dan elegan pas foto-foto. Drivernya juga ramah banget bantu bawain barang.', date: '2026-10-30 15:12:00' },
      { name: 'Agus Setiawan', location: 'Gedangan, Sidoarjo', rating: 5, comment: 'Baru tahu ternyata rental mobil listrik di Surabaya sudah senyaman ini. Tarikan halus, tidak berisik, dan pas macet di Ahmad Yani tetap adem pol.', date: '2026-11-01 12:45:00' },
      { name: 'Yuni Astuti', location: 'Tunjungan, Surabaya', rating: 5, comment: 'Sudah dua kali sewa di Surabaya EV Rent setiap ada dinas dari Jakarta. Tidak pernah kecewa, unit selalu datang tepat waktu di lobi hotel.', date: '2026-11-03 09:50:00' },
      { name: 'Dedy Kurniawan', location: 'Surabaya Selatan', rating: 5, comment: 'Paket 3 jam pas banget buat saya yang cuma perlu ke 2 lokasi meeting penting di tengah kota. Lebih hemat dan tenang dibanding pesan kendaraan mendadak.', date: '2026-11-05 14:15:00' },
      { name: 'Putri Anggraini', location: 'Sidoarjo Kota', rating: 5, comment: 'Interior mobilnya bersih banget, jok nyaman, dan tidak ada bau asap rokok sama sekali. Cocok sekali untuk perjalanan bareng ibu dan balita.', date: '2026-11-07 11:30:00' },
      { name: 'Taufik Hidayat', location: 'Manyar, Surabaya', rating: 4, comment: 'Pengalaman pertama coba mobil listrik cukup berkesan. Driver mengemudi dengan tenang dan tidak ugal-ugalan. Semoga armadanya makin bertambah banyak.', date: '2026-11-09 16:05:00' },
      { name: 'Ratna Dewi', location: 'Citraland, Surabaya', rating: 5, comment: 'Booking online lancar, nomor booking bisa langsung dicek statusnya dan dikasih info plat nomor serta kontak driver. Rasanya aman dan profesional.', date: '2026-11-11 18:20:00' },
      { name: 'Eko Prasetyo', location: 'Taman, Sidoarjo', rating: 5, comment: 'Kemarin sewa untuk audit beberapa gudang di Sidoarjo. Enak banget, tidak keluar biaya bensin tambahan dan mobilnya lega buat bawa perlengkapan kerja.', date: '2026-11-13 08:45:00' },
      { name: 'Winda Permatasari', location: 'Kertajaya, Surabaya', rating: 5, comment: 'Senang bisa ikut dukung kendaraan ramah lingkungan di Surabaya. Mobil VinFast VF e34 ternyata kabin belakangnya lega banget buat 3 orang dewasa.', date: '2026-11-15 13:40:00' },
      { name: 'Gunawan Saputra', location: 'HR Muhammad, Surabaya', rating: 5, comment: 'Layanan kelas eksekutif dengan harga yang masih sangat masuk akal. Tamu bisnis saya dari Singapura kemarin ikut memuji kenyamanan mobil listriknya.', date: '2026-11-17 10:15:00' },
      { name: 'Fitria Ningsih', location: 'Candi, Sidoarjo', rating: 5, comment: 'Drivernya tepat waktu, sopan, dan komunikatif dari H-1 malam sudah konfirmasi titik jemput. Perjalanan silaturahmi keliling Sidoarjo jadi santai sekali.', date: '2026-11-19 15:30:00' },
      { name: 'Bagus Mahendra', location: 'Wiyung, Surabaya', rating: 5, comment: 'Penasaran ingin merasakan mobil listrik sebelum beli sendiri, akhirnya coba sewa paket 5 jam di sini. Ternyata memang seenak dan sesenyap itu!', date: '2026-11-21 17:10:00' },
      { name: 'Indah Puspitasari', location: 'Mulyosari, Surabaya', rating: 5, comment: 'Kesan pertama langsung jatuh hati. Mobil wangi, disediakan air mineral, AC sejuk, dan cara menyetir drivernya halus banget pas melewati polisi tidur.', date: '2026-11-23 11:50:00' },
      { name: 'Wahyu Ramadhan', location: 'Sedati, Sidoarjo', rating: 5, comment: 'Sangat terbantu untuk antar jemput keluarga dari Bandara Juanda lanjut keliling Surabaya. Bagasi muat koper besar dan tidak ribet sama sekali.', date: '2026-11-25 14:05:00' },
      { name: 'Kartika Sari', location: 'Surabaya Utara', rating: 5, comment: 'Terbaik di Surabaya sejauh ini untuk sewa mobil listrik. Pelayanannya ramah dari admin sampai driver, tarif transparan, pasti bakal repeat order lagi.', date: '2026-11-27 09:35:00' },
    ];

    for (let i = 0; i < initialReviews.length; i++) {
      const r = initialReviews[i];
      const id = `REV-${String(i + 1).padStart(3, '0')}`;
      await dbAdapter.run(
        `INSERT OR IGNORE INTO reviews (id, customer_name, location, rating, comment, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'published', ?)`,
        [id, r.name, r.location, r.rating, r.comment, r.date]
      );
    }
  }

  // 6. Seed Travel Service Settings (only if empty)
  const travelSettingsRow = await dbAdapter.get<{ count: number }>(
    `SELECT count(*) as count FROM travel_settings`
  );
  if ((travelSettingsRow?.count || 0) === 0) {
    await dbAdapter.run(
      `INSERT OR IGNORE INTO travel_settings (
        id, is_active, service_name, min_passengers, max_passengers,
        base_fare, extra_fare, rate_per_km, allow_one_way, allow_round_trip, booking_terms
      ) VALUES (?, 1, ?, 1, 4, 0, 0, 0, 1, 1, ?)`,
      [
        'default',
        'Travel Surabaya EV',
        'Titik keberangkatan resmi berada di Surabaya – Terminal Bungurasih (Bungur Ase), WARKOP BJS. Harap hadir minimal 20 menit sebelum jam keberangkatan. Pembayaran diproses otomatis melalui ArtoPay Payment Link.',
      ]
    );
  }

  // 7. Seed Initial Travel Provinces (only if empty)
  const travelProvincesRow = await dbAdapter.get<{ count: number }>(
    `SELECT count(*) as count FROM travel_provinces`
  );
  if ((travelProvincesRow?.count || 0) === 0) {
    const initialProvinces: Array<[string, string, string]> = [
      ['TRV-PROV-JATIM', 'Jawa Timur', 'JATIM'],
      ['TRV-PROV-JATENG', 'Jawa Tengah', 'JATENG'],
    ];
    for (const [id, name, code] of initialProvinces) {
      await dbAdapter.run(
        `INSERT OR IGNORE INTO travel_provinces (id, name, code, is_active) VALUES (?, ?, ?, 1)`,
        [id, name, code]
      );
    }
  }

  // 8. Seed Initial Travel Departure Schedules (only if empty)
  const travelSchedulesRow = await dbAdapter.get<{ count: number }>(
    `SELECT count(*) as count FROM travel_schedules`
  );
  if ((travelSchedulesRow?.count || 0) === 0) {
    const initialSchedules: Array<[string, string, string, number]> = [
      ['TRV-SCH-0600', '06:00', 'Pagi (06:00 WIB)', 1],
      ['TRV-SCH-0900', '09:00', 'Pagi (09:00 WIB)', 2],
      ['TRV-SCH-1300', '13:00', 'Siang (13:00 WIB)', 3],
      ['TRV-SCH-1700', '17:00', 'Sore (17:00 WIB)', 4],
      ['TRV-SCH-2000', '20:00', 'Malam (20:00 WIB)', 5],
    ];
    for (const [id, depTime, label, sortOrder] of initialSchedules) {
      await dbAdapter.run(
        `INSERT OR IGNORE INTO travel_schedules (id, departure_time, label, is_active, sort_order)
         VALUES (?, ?, ?, 1, ?)`,
        [id, depTime, label, sortOrder]
      );
    }
  }

  // 9. Seed Default Assistant FAQs (only if empty)
  const faqCountRow = await dbAdapter.get<{ count: number }>(
    `SELECT count(*) as count FROM assistant_faqs`
  );
  if ((faqCountRow?.count || 0) === 0) {
    const initialFaqs: Array<[string, string, string, string, string, number]> = [
      [
        'FAQ-PAYMENT-ARTOPAY',
        'Bagaimana cara pembayaran di Surabaya EV Rent?',
        'bayar, pembayaran, artopay, qris, transfer, virtual account, va, metode pembayaran, lunas, invoice',
        'Seluruh pembayaran Rental Mobil dan Travel diproses secara resmi dan otomatis melalui Payment Link ArtoPay (mendukung QRIS, Virtual Account Bank, dan e-Wallet). Setelah pembayaran terverifikasi otomatis oleh sistem, status booking langsung berubah menjadi Lunas dan Invoice PDF resmi siap diunduh.',
        'pembayaran',
        1,
      ],
      [
        'FAQ-HOW-TO-BOOK',
        'Bagaimana cara booking Rental Mobil atau Travel?',
        'cara booking, cara pesan, cara sewa, langkah pemesanan, pesan online, order',
        'Cara pemesanan sangat mudah:\n1. Pilih layanan Rental Mobil atau Travel di website.\n2. Tentukan kota/rute tujuan, tanggal, jam keberangkatan, serta paket atau jumlah penumpang.\n3. Lengkapi nama dan nomor WhatsApp aktif Anda.\n4. Lanjutkan pembayaran melalui ArtoPay Payment Link dan terima nomor booking beserta Invoice PDF otomatis.',
        'pemesanan',
        2,
      ],
      [
        'FAQ-COMPANY-INFO',
        'Tentang Surabaya EV Rent dan lokasi keberangkatan',
        'tentang, perusahaan, sawah jaya trans, smart journey, lokasi, alamat, bungurasih, warkop bjs, kantor, kontak',
        'Surabaya EV Rent (PT Sawah Jaya Trans · Powered by Smart Journey) adalah layanan resmi Rental Mobil Listrik VinFast di Surabaya & Sidoarjo serta layanan Travel dari Surabaya menuju berbagai kota di Jawa Timur dan Jawa Tengah.\n\nTitik keberangkatan resmi Travel: Surabaya – Terminal Bungurasih (Bungur Ase), WARKOP BJS.\nCustomer Service Ana: 0852-1234-7289.',
        'umum',
        3,
      ],
      [
        'FAQ-INVOICE-TRACKER',
        'Bagaimana cara cek status booking dan unduh Invoice PDF?',
        'cek booking, lacak pesanan, status booking, invoice, struk, kwitansi, pdf, bukti bayar',
        'Anda dapat mengecek status pemesanan kapan saja melalui menu "Cek Booking" di bagian atas website atau navigasi bawah HP dengan memasukkan nomor booking Anda. Jika pembayaran sudah terverifikasi lunas, tombol unduh Invoice PDF resmi tersedia langsung di halaman status booking.',
        'pembayaran',
        4,
      ],
    ];

    for (const [id, question, keywords, answer, category, sortOrder] of initialFaqs) {
      await dbAdapter.run(
        `INSERT OR IGNORE INTO assistant_faqs (id, question, keywords, answer, category, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, 1, ?)`,
        [id, question, keywords, answer, category, sortOrder]
      );
    }
  }
}

interface SchemaMigration {
  version: number;
  name: string;
  run: () => Promise<void>;
}

const SCHEMA_MIGRATIONS: SchemaMigration[] = [
  {
    version: 1,
    name: 'v1_base_tables_and_additive_columns',
    run: runMigrationV1BaseSchema,
  },
  {
    version: 2,
    name: 'v2_indexes_and_zero_gap_unique_rental_constraint',
    run: runMigrationV2Indexes,
  },
  {
    version: 3,
    name: 'v3_non_destructive_null_backfill',
    run: runMigrationV3NonDestructiveNullBackfill,
  },
  {
    version: 4,
    name: 'v4_one_time_initial_bootstrap_seed',
    run: seedInitialDataOnce,
  },
];

export async function initDatabase(): Promise<void> {
  // Enforce fail-closed policy before opening or touching any DB connection
  assertDatabaseConfigurationAllowed();

  // Enable foreign keys safely on remote Turso/libSQL when supported
  const remote = getLibSqlClient();
  if (remote) {
    try {
      await dbAdapter.exec('PRAGMA foreign_keys = ON;');
    } catch {
      // Remote libSQL may enforce FK at server level
    }
  }

  // Create version tracking table (idempotent)
  await dbAdapter.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const appliedRows = await dbAdapter.all<{ version: number }>(
    `SELECT version FROM schema_migrations ORDER BY version ASC`
  );
  const appliedVersions = new Set(appliedRows.map((r) => Number(r.version)));
  observedSchemaVersion = appliedRows.length
    ? Math.max(...appliedRows.map((r) => Number(r.version)))
    : 0;

  // Fast path on warm/subsequent cold-starts: if all migrations are already applied, skip all DDL/DML!
  if (observedSchemaVersion >= CURRENT_SCHEMA_VERSION) {
    return;
  }

  for (const migration of SCHEMA_MIGRATIONS) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }
    await migration.run();
    await dbAdapter.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, CURRENT_TIMESTAMP)`,
      [migration.version, migration.name]
    );
    observedSchemaVersion = Math.max(observedSchemaVersion, migration.version);
  }
}
