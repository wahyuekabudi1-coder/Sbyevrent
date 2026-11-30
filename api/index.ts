import express from 'express';
import { apiRouter } from '../server/routes.ts';
import { ensureDatabaseReady } from '../server/db.ts';

const app = express();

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

// Enable CORS for API requests (never break webhook headers)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.header(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, x-admin-key, x-booking-token, X-Signature, X-Callback-Id, X-Timestamp'
  );
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Ensure database is ready per cold start
app.use(async (_req, _res, next) => {
  try {
    await ensureDatabaseReady();
  } catch (error) {
    console.warn('[Vercel Serverless Function] DB init notice:', error);
  }
  next();
});

// Mount API router (includes /api/health, /api/webhooks/artopay, /api/bookings/*, /api/payments/*, /api/admin/*)
app.use('/api', apiRouter);

export default app;
