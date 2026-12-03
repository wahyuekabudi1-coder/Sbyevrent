import express, { Request, Response, NextFunction } from 'express';
import { apiRouter } from '../server/routes.ts';
import {
  DatabaseConfigurationError,
  ensureDatabaseReady,
  sanitizeDbErrorMessage,
} from '../server/db.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

/**
 * Restores canonical `/api/<subpath>` on `req.url` BEFORE body parsers and routers run.
 * Handles all Vercel rewrite forwarding shapes cleanly:
 * - `/api?__sjt_path=payments/SJT-xxx/create-link&foo=bar` -> `/api/payments/SJT-xxx/create-link?foo=bar`
 * - `/api/payments/SJT-xxx/create-link?__sjt_path=...` -> `/api/payments/SJT-xxx/create-link`
 * - `/api/api/payments/...` -> `/api/payments/...`
 * - `/payments/...` -> `/api/payments/...`
 * - Forwarded Vercel headers (`x-vercel-original-path` / `x-original-url` / `x-forwarded-uri`) fallback
 */
export function normalizeVercelApiPath(req: Request): string {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');

  const capturedSegments = parsed.searchParams
    .getAll('__sjt_path')
    .map((segment) => segment.replace(/^\/+/, '').replace(/\/+$/, ''))
    .filter(Boolean);
  parsed.searchParams.delete('__sjt_path');

  let pathname = parsed.pathname || '/';
  const isBaseEntry =
    pathname === '/' ||
    pathname === '/api' ||
    pathname === '/api/' ||
    pathname === '/api/index' ||
    pathname === '/api/index/';

  if (isBaseEntry) {
    if (capturedSegments.length > 0) {
      const joined = capturedSegments.join('/').replace(/^api(?:\/|$)/, '');
      pathname = joined ? `/api/${joined}` : '/api';
    } else {
      const headerCandidate = (
        (req.headers['x-vercel-original-path'] as string) ||
        (req.headers['x-original-url'] as string) ||
        (req.headers['x-forwarded-uri'] as string) ||
        ''
      )
        .split(',')[0]
        .trim();

      if (headerCandidate) {
        try {
          const headerUrl = new URL(headerCandidate, 'http://localhost');
          if (
            headerUrl.pathname.startsWith('/api/') &&
            headerUrl.pathname !== '/api/index' &&
            headerUrl.pathname !== '/api/index/'
          ) {
            pathname = headerUrl.pathname;
          }
        } catch {
          // Ignore malformed proxy header
        }
      }
    }
  } else if (pathname === '/api/api' || pathname.startsWith('/api/api/')) {
    pathname = pathname.replace(/^\/api\/api(?=\/|$)/, '/api');
  } else if (!pathname.startsWith('/api/') && pathname !== '/api') {
    pathname = `/api${pathname.startsWith('/') ? '' : '/'}${pathname}`;
  }

  const remainingQuery = parsed.searchParams.toString();
  req.url = remainingQuery ? `${pathname}?${remainingQuery}` : pathname;
  return pathname;
}

// 1. FIRST MIDDLEWARE: Diagnostic header + no-cache + path recovery + safe request log (BEFORE raw body & routers!)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-SJT-API-Handler', 'vercel-express');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const canonicalPath = normalizeVercelApiPath(req);
  console.info('[API:Vercel] Request received', {
    method: req.method,
    path: canonicalPath,
  });
  next();
});

// 2. CRITICAL: Receive exact raw body bytes for ArtoPay HMAC-SHA256 X-Signature verification
// Runs AFTER normalizeVercelApiPath so `/api?__sjt_path=webhooks/artopay` is already `/api/webhooks/artopay`
app.use('/api/webhooks/artopay', express.raw({ type: '*/*', limit: '2mb' }));

// 3. Standard JSON & URL-encoded middleware with rawBody backup
app.use(
  express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// 4. Validate CORS origins without wildcard on authenticated routes
function resolveAllowedOrigin(req: Request): string | null {
  const origin = req.headers.origin;
  if (!origin) return null;

  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = (req.headers['x-forwarded-host'] || req.headers.host || '')
      .toString()
      .split(',')[0]
      .trim()
      .toLowerCase();

    if (forwardedHost && parsedOrigin.host.toLowerCase() === forwardedHost) {
      return origin;
    }

    const configuredBase = (process.env.APP_BASE_URL || '').trim();
    if (configuredBase) {
      const parsedConfigured = new URL(configuredBase);
      if (parsedOrigin.origin === parsedConfigured.origin) {
        return origin;
      }
    }

    const vercelUrl = (process.env.VERCEL_URL || '').trim();
    if (vercelUrl && parsedOrigin.host.toLowerCase() === vercelUrl.toLowerCase()) {
      return origin;
    }

    if (
      parsedOrigin.hostname === 'localhost' ||
      parsedOrigin.hostname === '127.0.0.1'
    ) {
      return origin;
    }
  } catch {
    return null;
  }

  return null;
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const allowedOrigin = resolveAllowedOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, x-admin-key, x-booking-token, x-invoice-token, X-Signature, X-Callback-Id, X-Timestamp'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Invoice-Number');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// 5. Ensure database is ready per serverless cold start (return clean JSON on failure, never HTML)
// Note: GET /api/health bypasses this gate so operators can inspect exact, secret-free DB diagnostics.
app.use(async (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' && (req.path === '/api/health' || req.path === '/health')) {
    return next();
  }
  try {
    await ensureDatabaseReady();
    next();
  } catch (error: any) {
    if (error instanceof DatabaseConfigurationError) {
      console.error('[API:Vercel] DB fail-closed:', error.code);
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    console.error('[API:Vercel] DB init error:', sanitizeDbErrorMessage(error));
    return res.status(503).json({
      success: false,
      code: 'DB_INIT_FAILED',
      message: 'Gagal menginisialisasi koneksi database server.',
    });
  }
});

// 6. Single canonical API router mount (path has already been normalized to /api/...)
app.use('/api', apiRouter);

// 7. Guarantee JSON 404 (never default Express HTML "Cannot GET/POST ...")
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    code: 'API_ROUTE_NOT_FOUND',
    message: `Endpoint API tidak ditemukan: ${req.method} ${req.path}`,
  });
});

// 8. Guarantee JSON error responses for malformed JSON bodies or unexpected server errors (never HTML)
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON_BODY',
      message: 'Format JSON pada body request tidak valid.',
    });
  }

  console.error('[API:Vercel] Unhandled error', { method: req.method, path: req.path });
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  return res.status(status).json({
    success: false,
    code: err?.code || 'INTERNAL_SERVER_ERROR',
    message: status >= 500 ? 'Terjadi kesalahan internal pada server API.' : err?.message || 'Permintaan tidak dapat diproses.',
  });
});

export default app;
