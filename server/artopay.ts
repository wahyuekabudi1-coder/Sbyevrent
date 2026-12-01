import crypto from 'crypto';

export type ArtoPayEnvironment = 'sandbox' | 'production';

export interface ArtoPayConfig {
  env: ArtoPayEnvironment;
  baseUrl: string;
  apiKey: string;
  secretKey: string;
  webhookSecrets: string[];
}

export interface CreatePaymentLinkInput {
  referenceCode: string;
  total: number;
  description: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerId?: string;
  expiresAt: Date;
}

export interface CreatePaymentLinkResult {
  paymentLinkId: string;
  paymentUrl: string;
  referenceCode: string;
  expiresAtIso: string;
  rawResponse: unknown;
}

export interface ArtoPayLinkStatusResult {
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED' | 'NOT_FOUND' | 'UNKNOWN';
  paidWith?: string;
  rawResponse: unknown;
}

export class ArtoPayError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;
  public readonly details?: unknown;

  constructor(message: string, code = 'ARTOPAY_ERROR', httpStatus = 502, details?: unknown) {
    super(message);
    this.name = 'ArtoPayError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

const DEFAULT_SANDBOX_URL = 'https://api-sandbox.arto-pay.com';
const DEFAULT_PRODUCTION_URL = 'https://api.arto-pay.com';

export function getArtoPayConfig(): ArtoPayConfig {
  const rawEnv = (process.env.ARTOPAY_ENV || 'sandbox').trim().toLowerCase();
  const env: ArtoPayEnvironment = rawEnv === 'production' || rawEnv === 'live' ? 'production' : 'sandbox';

  const configuredBaseUrl = (process.env.ARTOPAY_BASE_URL || '').trim().replace(/\/+$/, '');
  const baseUrl = configuredBaseUrl || (env === 'production' ? DEFAULT_PRODUCTION_URL : DEFAULT_SANDBOX_URL);

  // Strict safeguard: never allow sandbox URL when ARTOPAY_ENV=production
  if (env === 'production' && /sandbox/i.test(baseUrl)) {
    throw new ArtoPayError(
      'Konfigurasi tidak valid: ARTOPAY_ENV=production tidak boleh menggunakan URL sandbox ArtoPay.',
      'ARTOPAY_ENV_MISMATCH',
      500
    );
  }
  if (env === 'sandbox' && baseUrl === DEFAULT_PRODUCTION_URL) {
    throw new ArtoPayError(
      'Konfigurasi tidak valid: ARTOPAY_ENV=sandbox tidak boleh mengarah ke endpoint produksi ArtoPay.',
      'ARTOPAY_ENV_MISMATCH',
      500
    );
  }

  const apiKey = (process.env.ARTOPAY_API_KEY || '').trim();
  const envSpecificSecret =
    env === 'production'
      ? (process.env.ARTOPAY_LIVE_SECRET_KEY || '').trim()
      : (process.env.ARTOPAY_SANDBOX_SECRET_KEY || '').trim();
  const secretKey = (process.env.ARTOPAY_SECRET_KEY || envSpecificSecret || '').trim();

  // Official ArtoPay docs: webhook X-Signature uses ARTOPAY_WEBHOOK_SECRET (whsec_...)
  // or the business unit initial secret key (sk_...). Support comma-separated rotation secrets.
  const rawWebhookSecrets = (process.env.ARTOPAY_WEBHOOK_SECRET || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const webhookSecrets = [...rawWebhookSecrets];
  if (secretKey && !webhookSecrets.includes(secretKey)) {
    webhookSecrets.push(secretKey);
  }

  return {
    env,
    baseUrl,
    apiKey,
    secretKey,
    webhookSecrets,
  };
}

export function getArtoPayStatusSummary() {
  try {
    const cfg = getArtoPayConfig();
    return {
      env: cfg.env,
      baseUrl: cfg.baseUrl,
      hasSecretKey: Boolean(cfg.secretKey),
      hasApiKey: Boolean(cfg.apiKey),
      hasWebhookSecret: cfg.webhookSecrets.length > 0,
      ready: Boolean(cfg.secretKey),
    };
  } catch (err: any) {
    return {
      env: (process.env.ARTOPAY_ENV || 'sandbox').trim().toLowerCase(),
      baseUrl: (process.env.ARTOPAY_BASE_URL || '').trim(),
      hasSecretKey: Boolean(process.env.ARTOPAY_SECRET_KEY),
      hasApiKey: Boolean(process.env.ARTOPAY_API_KEY),
      hasWebhookSecret: Boolean(process.env.ARTOPAY_WEBHOOK_SECRET || process.env.ARTOPAY_SECRET_KEY),
      ready: false,
      configError: err?.message || 'Konfigurasi ArtoPay tidak valid',
    };
  }
}

/**
 * Formats Indonesian phone numbers into ArtoPay's customerMetadata.phone format:
 * { countryCode: "+62", number: "81234567890" }
 */
export function formatArtoPayPhone(rawPhone: string): { countryCode: string; number: string } {
  const digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  let localNumber = digits;
  if (localNumber.startsWith('62')) {
    localNumber = localNumber.slice(2);
  } else if (localNumber.startsWith('0')) {
    localNumber = localNumber.slice(1);
  }
  if (!localNumber) {
    localNumber = '8000000000';
  }
  return {
    countryCode: '+62',
    number: localNumber,
  };
}

/**
 * Formats Date as RFC 3339 with +07:00 (WIB) offset required by ArtoPay expiredAt.
 */
export function formatArtoPayExpiredAt(date: Date): string {
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + wibOffsetMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = shifted.getUTCFullYear();
  const mm = pad(shifted.getUTCMonth() + 1);
  const dd = pad(shifted.getUTCDate());
  const hh = pad(shifted.getUTCHours());
  const mi = pad(shifted.getUTCMinutes());
  const ss = pad(shifted.getUTCSeconds());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+07:00`;
}

/**
 * Strict URL validation to prevent open redirects or javascript: URIs.
 * Allows only https:// URLs hosted on arto-pay.com (or subdomains such as pay-sandbox.arto-pay.com).
 */
export function isSafeArtoPayUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'arto-pay.com' || host.endsWith('.arto-pay.com');
  } catch {
    return false;
  }
}

/**
 * Creates a Payment Link using ArtoPay official endpoint:
 * POST {ARTOPAY_BASE_URL}/v1.0/payment-link
 */
export async function createArtoPayPaymentLink(
  input: CreatePaymentLinkInput
): Promise<CreatePaymentLinkResult> {
  const config = getArtoPayConfig();

  if (!config.secretKey) {
    throw new ArtoPayError(
      'Integrasi ArtoPay belum dikonfigurasi. Mohon isi ARTOPAY_SECRET_KEY pada environment server.',
      'ARTOPAY_NOT_CONFIGURED',
      503
    );
  }

  const safeTotal = Math.round(Number(input.total));
  if (!Number.isFinite(safeTotal) || safeTotal <= 0) {
    throw new ArtoPayError('Nominal pembayaran tidak valid.', 'INVALID_AMOUNT', 400);
  }

  // Ensure expiration is strictly in the future (minimum 60 seconds ahead)
  const minExp = new Date(Date.now() + 60_000);
  const effectiveExp = input.expiresAt.getTime() > minExp.getTime() ? input.expiresAt : minExp;
  const expiredAtRfc3339 = formatArtoPayExpiredAt(effectiveExp);

  const payload: Record<string, unknown> = {
    referenceCode: input.referenceCode.slice(0, 255),
    total: String(safeTotal), // Official ArtoPay spec: MUST be string integer in IDR
    description: input.description.slice(0, 500),
    customerMetadata: {
      name: input.customerName.trim().slice(0, 120),
      email: (input.customerEmail || '').trim(),
      phone: formatArtoPayPhone(input.customerPhone),
    },
    expiredAt: expiredAtRfc3339,
  };

  if (input.customerId) {
    payload.customerId = input.customerId.slice(0, 120);
  }

  const endpoint = `${config.baseUrl}/v1.0/payment-link`;
  // Official ArtoPay create-payment-link headers: Content-Type + X-Secret-Key
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Secret-Key': config.secretKey,
  };

  console.info(
    `[ArtoPay] Request create-payment-link -> env=${config.env}, ref=${input.referenceCode}, total=${safeTotal}, expiredAt=${expiredAtRfc3339}`
  );

  let response: globalThis.Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err: any) {
    console.error(
      `[ArtoPay] Network error create-payment-link ref=${input.referenceCode}: ${err?.message || 'Unknown network error'}`
    );
    throw new ArtoPayError(
      `Gagal menghubungi server ArtoPay (${config.env}): ${err?.message || 'Koneksi terputus'}`,
      'ARTOPAY_NETWORK_ERROR',
      502
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  let parsedBody: any = null;
  try {
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsedBody = { rawText };
  }

  const providerCode = String(parsedBody?.responseCode || parsedBody?.code || response.status);
  console.info(
    `[ArtoPay] Response create-payment-link <- ref=${input.referenceCode}, http=${response.status}, contentType=${contentType || 'unknown'}, providerCode=${providerCode}`
  );

  if (!response.ok || parsedBody?.responseCode !== '2002700' || !parsedBody?.responseData?.url) {
    const plainTextReason =
      typeof parsedBody?.rawText === 'string' && parsedBody.rawText.trim()
        ? parsedBody.rawText.trim().slice(0, 200)
        : '';
    const providerReason =
      parsedBody?.responseMessage ||
      parsedBody?.message ||
      plainTextReason ||
      `ArtoPay menolak pembuatan Payment Link (HTTP ${response.status}).`;

    // Safe diagnostic log (never logs secret key or customer PII)
    console.error(
      `[ArtoPay] Create Payment Link FAILED ref=${input.referenceCode}, http=${response.status}, code=${providerCode}, reason=${providerReason}`
    );

    const mappedHttpStatus =
      response.status === 401 || response.status === 403
        ? 502
        : response.status >= 400 && response.status < 500
        ? response.status
        : 502;

    const userFacingMessage =
      response.status === 401
        ? `Autentikasi ke ArtoPay (${config.env}) gagal (${providerReason}). Periksa kesesuaian ARTOPAY_SECRET_KEY dengan lingkungan ${config.env}.`
        : `ArtoPay gagal membuat Payment Link (${providerCode}): ${providerReason}`;

    throw new ArtoPayError(userFacingMessage, providerCode, mappedHttpStatus, {
      providerHttpStatus: response.status,
      providerCode,
      providerReason,
    });
  }

  const paymentLinkId = String(parsedBody.responseData.id || '').trim();
  const paymentUrl = String(parsedBody.responseData.url || '').trim();

  if (!paymentLinkId || !isSafeArtoPayUrl(paymentUrl)) {
    console.error(
      `[ArtoPay] Invalid Payment Link URL returned ref=${input.referenceCode}, hasId=${Boolean(paymentLinkId)}`
    );
    throw new ArtoPayError(
      'URL pembayaran yang dikembalikan oleh ArtoPay tidak valid atau tidak aman.',
      'ARTOPAY_INVALID_URL',
      502
    );
  }

  console.info(
    `[ArtoPay] Payment Link CREATED ref=${input.referenceCode}, linkId=${paymentLinkId}`
  );

  return {
    paymentLinkId,
    paymentUrl,
    referenceCode: input.referenceCode,
    expiresAtIso: effectiveExp.toISOString(),
    rawResponse: parsedBody,
  };
}

/**
 * Checks Payment Link status directly from ArtoPay:
 * GET {ARTOPAY_BASE_URL}/v1.0/payment-link/{id}
 */
export async function getArtoPayPaymentLinkDetail(
  paymentLinkId: string
): Promise<ArtoPayLinkStatusResult> {
  const config = getArtoPayConfig();
  const endpoint = `${config.baseUrl}/v1.0/payment-link/${encodeURIComponent(paymentLinkId)}`;

  const response = await fetch(endpoint, {
    method: 'GET',
    signal: AbortSignal.timeout(15_000),
  });

  const rawText = await response.text();
  let body: any = null;
  try {
    body = rawText ? JSON.parse(rawText) : null;
  } catch {
    body = { rawText };
  }

  if (body?.responseCode === '2002700') {
    const status = String(body?.responseData?.paymentLinkDetail?.status || 'UNKNOWN').toUpperCase();
    return {
      status: status === 'PAID' ? 'PAID' : status === 'PENDING' ? 'PENDING' : 'UNKNOWN',
      paidWith: body?.responseData?.paymentLinkDetail?.paidWith || undefined,
      rawResponse: body,
    };
  }
  if (body?.responseCode === '4002702') {
    return { status: 'CANCELLED', rawResponse: body };
  }
  if (body?.responseCode === '4002703') {
    return { status: 'EXPIRED', rawResponse: body };
  }
  if (body?.responseCode === '4042700' || response.status === 404) {
    return { status: 'NOT_FOUND', rawResponse: body };
  }

  return { status: 'UNKNOWN', rawResponse: body };
}

/**
 * Cancels an unpaid Payment Link in ArtoPay:
 * POST {ARTOPAY_BASE_URL}/v1.0/payment-link/{id}/cancel
 */
export async function cancelArtoPayPaymentLink(paymentLinkId: string): Promise<{ cancelled: boolean; code?: string }> {
  const config = getArtoPayConfig();
  if (!config.secretKey || !paymentLinkId) {
    return { cancelled: false };
  }

  const endpoint = `${config.baseUrl}/v1.0/payment-link/${encodeURIComponent(paymentLinkId)}/cancel`;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'X-Secret-Key': config.secretKey,
      },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => null);
    return {
      cancelled: body?.responseCode === '2002700' || body?.responseCode === '4002702' || body?.responseCode === '4002703',
      code: body?.responseCode,
    };
  } catch {
    return { cancelled: false };
  }
}

/**
 * Verifies ArtoPay webhook X-Signature header against raw request body bytes.
 * Official spec: lowercase hex HMAC-SHA256(rawBody, webhookSecret) compared with crypto.timingSafeEqual.
 */
export function verifyArtoPayWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  overrideSecrets?: string[]
): boolean {
  if (!rawBody || !Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    return false;
  }

  const signature = (signatureHeader || '').trim();
  if (!signature || !/^[a-f0-9]{64}$/.test(signature)) {
    return false;
  }

  let secrets: string[];
  if (overrideSecrets && overrideSecrets.length > 0) {
    secrets = overrideSecrets.filter(Boolean);
  } else {
    try {
      secrets = getArtoPayConfig().webhookSecrets;
    } catch {
      return false;
    }
  }

  if (secrets.length === 0) {
    return false;
  }

  const sigBuf = Buffer.from(signature, 'utf8');

  for (const secret of secrets) {
    const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    if (expectedBuf.length === sigBuf.length && crypto.timingSafeEqual(expectedBuf, sigBuf)) {
      return true;
    }
  }

  return false;
}

/**
 * Helper used in automated security tests & signature tooling.
 */
export function computeArtoPayWebhookSignature(rawBody: Buffer | string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}
