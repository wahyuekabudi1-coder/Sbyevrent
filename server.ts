import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { apiRouter } from './server/routes.ts';
import { checkpointDatabase, ensureDatabaseReady, getDatabaseMode } from './server/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// CRITICAL: Receive exact raw body bytes for ArtoPay HMAC-SHA256 X-Signature verification
app.use('/api/webhooks/artopay', express.raw({ type: '*/*', limit: '2mb' }));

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

// -------------------------------------------------------------
// SEO: Sitemap XML & Robots.txt
// -------------------------------------------------------------
app.get('/robots.txt', (req, res) => {
  const host = req.get('host') || 'localhost:3000';
  const protocol = req.protocol;
  const content = `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/

Sitemap: ${protocol}://${host}/sitemap.xml
`;
  res.type('text/plain').send(content);
});

app.get('/sitemap.xml', (req, res) => {
  const host = req.get('host') || 'localhost:3000';
  const protocol = req.protocol;
  const baseUrl = `${protocol}://${host}`;
  const today = new Date().toISOString().split('T')[0];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${baseUrl}/rental-mobil-listrik-surabaya</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${baseUrl}/rental-mobil-listrik-sidoarjo</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${baseUrl}/pesan-rental</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${baseUrl}/taksi-listrik</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
</urlset>`;

  res.type('application/xml').send(xml);
});

// API Routes (strictly no-store so admin mutations & customer route lists are always live from DB)
app.use('/api', (_req, res, next) => {
  res.setHeader('X-SJT-API-Handler', 'local-express');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use('/api', apiRouter);

// Guarantee unmatched /api/* routes NEVER fall through to Vite or index.html
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    code: 'API_ROUTE_NOT_FOUND',
    message: `Endpoint API tidak ditemukan: ${req.method} ${req.originalUrl}`,
  });
});

// Guarantee malformed JSON or unhandled errors on /api/* ALWAYS return JSON (never Express HTML)
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!req.path.startsWith('/api')) {
    return next(err);
  }
  if (res.headersSent) return;

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON_BODY',
      message: 'Format JSON pada body request tidak valid.',
    });
  }

  console.error(`[API Error] ${req.method} ${req.originalUrl}:`, err);
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  return res.status(status).json({
    success: false,
    code: err?.code || 'INTERNAL_SERVER_ERROR',
    message: status >= 500 ? 'Terjadi kesalahan internal pada server API.' : err?.message || 'Permintaan tidak dapat diproses.',
  });
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  await ensureDatabaseReady();

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(
        express.static(distPath, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('sw.js')) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
              res.setHeader('Service-Worker-Allowed', '/');
            } else if (filePath.endsWith('manifest.webmanifest')) {
              res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
              res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
            }
          },
        })
      );
      app.get('*', (req, res) => {
        if (req.path === '/api' || req.path.startsWith('/api/')) {
          return res.status(404).json({
            success: false,
            code: 'API_ROUTE_NOT_FOUND',
            message: `Endpoint API tidak ditemukan: ${req.method} ${req.originalUrl}`,
          });
        }
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SURABAYA EV RENT] Server running on http://0.0.0.0:${PORT} (DB: ${getDatabaseMode()})`);
  });

  const handleShutdown = () => {
    checkpointDatabase();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}

startServer();
