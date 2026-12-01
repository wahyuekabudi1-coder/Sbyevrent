import express, { Request, Response, NextFunction } from 'express';
import { apiRouter } from '../server/routes.ts';
import { ensureDatabaseReady } from '../server/db.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// CRITICAL: Receive exact raw body bytes for ArtoPay HMAC-SHA256 X-Signature verification
// Support both preserved (/api/webhooks/artopay) and stripped (/webhooks/artopay) Vercel paths
app.use(['/api/webhooks/artopay', '/webhooks/artopay'], express.raw({ type: '*/*', limit: '2mb' }));

// Standard JSON & URL-encoded middleware with rawBody backup
app.use(
  express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Validate CORS origins without wildcard on authenticated routes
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
    'Origin, X-Requested-With, Content-Type, Accept, x-admin-key, x-booking-token, X-Signature, X-Callback-Id, X-Timestamp'
  );
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// Safe diagnostic request trace (never logs secrets, auth headers, or raw bodies)
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.info(`[API:Vercel] ${req.method} ${req.originalUrl || req.url}`);
  next();
});

// Ensure database is ready per serverless cold start (return clean JSON on failure, never HTML)
app.use(async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await ensureDatabaseReady();
    next();
  } catch (error: any) {
    console.error('[Vercel Serverless Function] DB init error:', error?.message || error);
    return res.status(500).json({
      success: false,
      code: 'DB_INIT_FAILED',
      message: 'Gagal menginisialisasi koneksi database server.',
    });
  }
});

// Mount API router on both /api and / to support all Vercel rewrite path forwarding modes
app.use('/api', apiRouter);
app.use('/', apiRouter);

// Guarantee JSON 404 (never default Express HTML "Cannot GET/POST ...")
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    code: 'API_ROUTE_NOT_FOUND',
    message: `Endpoint API tidak ditemukan: ${req.method} ${req.originalUrl || req.url}`,
  });
});

// Guarantee JSON error responses for malformed JSON bodies or unexpected server errors (never HTML)
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON_BODY',
      message: 'Format JSON pada body request tidak valid.',
    });
  }

  console.error(`[Vercel API Error] ${req.method} ${req.originalUrl}:`, err);
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  return res.status(status).json({
    success: false,
    code: err?.code || 'INTERNAL_SERVER_ERROR',
    message: status >= 500 ? 'Terjadi kesalahan internal pada server API.' : err?.message || 'Permintaan tidak dapat diproses.',
  });
});

export default app;
