import crypto from 'crypto';

export type ArtoPayEnvironment = 'sandbox' | 'production';

export interface ArtoPayConfig {
  env: ArtoPayEnvironment;
  baseUrl: string;
  apiKey: string;
  secretKey: string;
  secretKeySource: string | null;
  webhookSecrets: string[];
  webhookSecretSource: string | null;
  expectedCheckoutHosts: string[];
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

export type PaymentUrlDiagnosticCode =
  | 'PAYMENT_URL_MISSING'
  | 'PAYMENT_URL_INVALID'
  | 'PAYMENT_URL_PROTOCOL_REJECTED'
  | 'PAYMENT_URL_HOST_REJECTED'
  | 'ARTOPAY_RESPONSE_INVALID';

export interface SafePaymentUrlDiagnostic {
  code: PaymentUrlDiagnosticCode;
  urlFieldName: string | null;
  hostname: string | null;
  protocol: string | null;
  reason: string;
  providerHttpStatus?: number;
}

export interface CreatePaymentLinkResult {
  paymentLinkId: string;
  paymentUrl: string;
  referenceCode: string;
  expiresAtIso: string;
  paymentEnv: ArtoPayEnvironment;
  rawResponse: unknown;
}

export interface ArtoPayLinkStatusResult {
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'CANCELLED' | 'NOT_FOUND' | 'UNKNOWN';
  paymentLinkId?: string;
  referenceCode?: string;
  totalAmount?: number;
  currency?: string;
  paidAt?: string;
  paidWith?: string;
  paymentIntentId?: string;
  paymentIntentStatus?: string;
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

const SANDBOX_CHECKOUT_HOSTS = [
  'pay-sandbox.arto-pay.com',
  'pay-sandbox.ojire.com',
  'sandbox.arto-pay.com',
] as const;

const PRODUCTION_CHECKOUT_HOSTS = [
  'pay.arto-pay.com',
  'pay.ojire.com',
  'arto-pay.com',
] as const;

function parseArtoPayEnv(raw: string | undefined): ArtoPayEnvironment {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (!normalized || normalized === 'sandbox') return 'sandbox';
  if (normalized === 'production' || normalized === 'live') return 'production';
  throw new ArtoPayError(
    `Nilai ARTOPAY_ENV="${normalized}" tidak valid. Gunakan "sandbox" atau "production".`,
    'ARTOPAY_ENV_INVALID',
    424
  );
}

function validateArtoPayApiBaseUrl(baseUrl: string, env: ArtoPayEnvironment): void {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ArtoPayError(
      'Konfigurasi ARTOPAY_BASE_URL tidak valid (bukan format URL HTTPS yang sah).',
      'ARTOPAY_ENV_MISMATCH',
      424
    );
  }

  const host = parsed.hostname.toLowerCase();
  const isOfficialApiHost = host === 'arto-pay.com' || host.endsWith('.arto-pay.com');
  if (parsed.protocol !== 'https:' || !isOfficialApiHost) {
    throw new ArtoPayError(
      'Konfigurasi ARTOPAY_BASE_URL wajib menggunakan https:// pada domain resmi ArtoPay (*.arto-pay.com).',
      'ARTOPAY_ENV_MISMATCH',
      424
    );
  }

  const isSandboxHost = host.includes('sandbox');
  if (env === 'production' && isSandboxHost) {
    throw new ArtoPayError(
      'Konfigurasi tidak valid: ARTOPAY_ENV=production tidak boleh menggunakan URL sandbox ArtoPay.',
      'ARTOPAY_ENV_MISMATCH',
      424
    );
  }
  if (env === 'sandbox' && !isSandboxHost) {
    throw new ArtoPayError(
      'Konfigurasi tidak valid: ARTOPAY_ENV=sandbox tidak boleh mengarah ke endpoint produksi ArtoPay.',
      'ARTOPAY_ENV_MISMATCH',
      424
    );
  }
}

export function getArtoPayConfig(): ArtoPayConfig {
  const env = parseArtoPayEnv(process.env.ARTOPAY_ENV);

  // Mode-specific Base URL takes priority over generic ARTOPAY_BASE_URL, falling back to official ArtoPay URL
  const modeBaseUrl = (
    env === 'production'
      ? process.env.ARTOPAY_LIVE_BASE_URL || process.env.ARTOPAY_PRODUCTION_BASE_URL || ''
      : process.env.ARTOPAY_SANDBOX_BASE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  const genericBaseUrl = (process.env.ARTOPAY_BASE_URL || '').trim().replace(/\/+$/, '');
  const baseUrl =
    modeBaseUrl || genericBaseUrl || (env === 'production' ? DEFAULT_PRODUCTION_URL : DEFAULT_SANDBOX_URL);

  validateArtoPayApiBaseUrl(baseUrl, env);

  const apiKey = (
    env === 'production'
      ? process.env.ARTOPAY_LIVE_PUBLIC_KEY || process.env.ARTOPAY_API_KEY || ''
      : process.env.ARTOPAY_SANDBOX_PUBLIC_KEY || process.env.ARTOPAY_API_KEY || ''
  ).trim();

  const sandboxSecret = (process.env.ARTOPAY_SANDBOX_SECRET_KEY || '').trim();
  const liveSecret = (
    process.env.ARTOPAY_LIVE_SECRET_KEY ||
    process.env.ARTOPAY_PRODUCTION_SECRET_KEY ||
    ''
  ).trim();
  const genericSecret = (process.env.ARTOPAY_SECRET_KEY || '').trim();

  // Guard against accidental identical credentials across sandbox and production
  if (sandboxSecret && liveSecret && sandboxSecret === liveSecret) {
    throw new ArtoPayError(
      'Konfigurasi tidak aman: ARTOPAY_SANDBOX_SECRET_KEY dan ARTOPAY_LIVE_SECRET_KEY tidak boleh bernilai sama.',
      'ARTOPAY_CREDENTIAL_MIX',
      424
    );
  }

  // Mode-specific secret ALWAYS takes priority over legacy single ARTOPAY_SECRET_KEY
  let secretKey = '';
  let secretKeySource: string | null = null;
  if (env === 'production') {
    if (liveSecret) {
      secretKey = liveSecret;
      secretKeySource = process.env.ARTOPAY_LIVE_SECRET_KEY
        ? 'ARTOPAY_LIVE_SECRET_KEY'
        : 'ARTOPAY_PRODUCTION_SECRET_KEY';
    } else if (genericSecret) {
      if (sandboxSecret && genericSecret === sandboxSecret) {
        throw new ArtoPayError(
          'Konfigurasi tidak valid: ARTOPAY_ENV=production mendeteksi ARTOPAY_SECRET_KEY masih memakai kunci Sandbox. Isi ARTOPAY_LIVE_SECRET_KEY.',
          'ARTOPAY_ENV_MISMATCH',
          424
        );
      }
      secretKey = genericSecret;
      secretKeySource = 'ARTOPAY_SECRET_KEY';
    }
  } else {
    if (sandboxSecret) {
      secretKey = sandboxSecret;
      secretKeySource = 'ARTOPAY_SANDBOX_SECRET_KEY';
    } else if (genericSecret) {
      if (liveSecret && genericSecret === liveSecret) {
        throw new ArtoPayError(
          'Konfigurasi tidak valid: ARTOPAY_ENV=sandbox mendeteksi ARTOPAY_SECRET_KEY memakai kunci Production/Live. Isi ARTOPAY_SANDBOX_SECRET_KEY.',
          'ARTOPAY_ENV_MISMATCH',
          424
        );
      }
      secretKey = genericSecret;
      secretKeySource = 'ARTOPAY_SECRET_KEY';
    }
  }

  // Official ArtoPay docs: webhook X-Signature uses mode-specific webhook signing secret (whsec_...)
  // or the active business unit secret key (sk_...). Support comma-separated rotation secrets.
  const modeWebhookRaw =
    env === 'production'
      ? process.env.ARTOPAY_LIVE_WEBHOOK_SECRET || process.env.ARTOPAY_PRODUCTION_WEBHOOK_SECRET || ''
      : process.env.ARTOPAY_SANDBOX_WEBHOOK_SECRET || '';
  const genericWebhookRaw = process.env.ARTOPAY_WEBHOOK_SECRET || '';

  const effectiveWebhookRaw = modeWebhookRaw.trim() || genericWebhookRaw.trim();
  let webhookSecretSource: string | null = null;
  if (modeWebhookRaw.trim()) {
    webhookSecretSource =
      env === 'production'
        ? process.env.ARTOPAY_LIVE_WEBHOOK_SECRET
          ? 'ARTOPAY_LIVE_WEBHOOK_SECRET'
          : 'ARTOPAY_PRODUCTION_WEBHOOK_SECRET'
        : 'ARTOPAY_SANDBOX_WEBHOOK_SECRET';
  } else if (genericWebhookRaw.trim()) {
    webhookSecretSource = 'ARTOPAY_WEBHOOK_SECRET';
  } else if (secretKeySource) {
    webhookSecretSource = secretKeySource;
  }

  const rawWebhookSecrets = effectiveWebhookRaw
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
    secretKeySource,
    webhookSecrets,
    webhookSecretSource,
    expectedCheckoutHosts:
      env === 'production' ? [...PRODUCTION_CHECKOUT_HOSTS] : [...SANDBOX_CHECKOUT_HOSTS],
  };
}

export function resolveAppBaseUrl(requestOrigin?: string): string {
  const configured = (process.env.ARTOPAY_RETURN_BASE_URL || process.env.APP_BASE_URL || '').trim();
  const candidates = [configured, (requestOrigin || '').trim()];

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid origin candidate
    }
  }
  return 'http://localhost:3000';
}

export function buildPaymentResultReturnUrl(
  bookingNumber?: string | null,
  requestOrigin?: string
): string {
  const explicitReturn = (process.env.ARTOPAY_RETURN_URL || '').trim();
  let baseReturnUrl = '';
  if (explicitReturn) {
    try {
      const parsed = new URL(explicitReturn);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        baseReturnUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
      }
    } catch {
      baseReturnUrl = '';
    }
  }

  if (!baseReturnUrl) {
    baseReturnUrl = `${resolveAppBaseUrl(requestOrigin)}/payment/result`;
  }

  const cleanBooking = String(bookingNumber || '').trim().toUpperCase();
  if (!cleanBooking) {
    return baseReturnUrl;
  }
  return `${baseReturnUrl}?booking=${encodeURIComponent(cleanBooking)}`;
}

export function getArtoPayStatusSummary() {
  try {
    const cfg = getArtoPayConfig();
    return {
      env: cfg.env,
      baseUrl: cfg.baseUrl,
      hasSecretKey: Boolean(cfg.secretKey),
      secretKeySource: cfg.secretKeySource,
      hasApiKey: Boolean(cfg.apiKey),
      hasWebhookSecret: cfg.webhookSecrets.length > 0,
      webhookSecretSource: cfg.webhookSecretSource,
      expectedCheckoutHosts: cfg.expectedCheckoutHosts,
      recommendedReturnPath: '/payment/result',
      recommendedReturnUrl: buildPaymentResultReturnUrl(),
      ready: Boolean(cfg.secretKey),
    };
  } catch (err: any) {
    return {
      env: (process.env.ARTOPAY_ENV || 'sandbox').trim().toLowerCase(),
      baseUrl: (process.env.ARTOPAY_BASE_URL || '').trim(),
      hasSecretKey: Boolean(
        process.env.ARTOPAY_LIVE_SECRET_KEY ||
          process.env.ARTOPAY_SANDBOX_SECRET_KEY ||
          process.env.ARTOPAY_SECRET_KEY
      ),
      secretKeySource: null,
      hasApiKey: Boolean(process.env.ARTOPAY_API_KEY),
      hasWebhookSecret: Boolean(
        process.env.ARTOPAY_LIVE_WEBHOOK_SECRET ||
          process.env.ARTOPAY_SANDBOX_WEBHOOK_SECRET ||
          process.env.ARTOPAY_WEBHOOK_SECRET ||
          process.env.ARTOPAY_SECRET_KEY
      ),
      webhookSecretSource: null,
      expectedCheckoutHosts: [],
      ready: false,
      configError: err?.message || 'Konfigurasi ArtoPay tidak valid',
      configErrorCode: err instanceof ArtoPayError ? err.code : 'ARTOPAY_CONFIG_ERROR',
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
 * Verified official ArtoPay checkout host allowlist with strict Sandbox vs Production separation:
 * - Sandbox mode:    pay-sandbox.arto-pay.com, pay-sandbox.ojire.com, sandbox.arto-pay.com
 * - Production mode: pay.arto-pay.com, pay.ojire.com, arto-pay.com (and non-sandbox *.arto-pay.com)
 * Strictly rejects cross-mode hosts (e.g. sandbox checkout URL in production mode),
 * non-HTTPS protocols, and arbitrary unverified domains.
 */
const VERIFIED_SANDBOX_CHECKOUT_HOSTS = new Set<string>(SANDBOX_CHECKOUT_HOSTS);
const VERIFIED_PRODUCTION_CHECKOUT_HOSTS = new Set<string>(PRODUCTION_CHECKOUT_HOSTS);

export function isAllowedArtoPayHostname(
  hostname: string,
  expectedEnv?: ArtoPayEnvironment
): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host || host.startsWith('.')) return false;

  const isArtoPaySubdomain =
    host.endsWith('.arto-pay.com') && host.length > '.arto-pay.com'.length;

  if (expectedEnv === 'sandbox') {
    if (VERIFIED_SANDBOX_CHECKOUT_HOSTS.has(host)) return true;
    return isArtoPaySubdomain && host.includes('sandbox');
  }

  if (expectedEnv === 'production') {
    if (host.includes('sandbox')) return false;
    if (VERIFIED_PRODUCTION_CHECKOUT_HOSTS.has(host)) return true;
    return isArtoPaySubdomain;
  }

  // Generic check (when caller does not constrain to a specific mode)
  if (VERIFIED_SANDBOX_CHECKOUT_HOSTS.has(host) || VERIFIED_PRODUCTION_CHECKOUT_HOSTS.has(host)) {
    return true;
  }
  return isArtoPaySubdomain;
}

export type PaymentUrlValidationOutcome =
  | {
      valid: true;
      url: string;
      urlFieldName: string;
      hostname: string;
      protocol: 'https:';
    }
  | {
      valid: false;
      diagnostic: SafePaymentUrlDiagnostic;
      message: string;
    };

/**
 * Validates an ArtoPay checkout URL and returns specific, safe diagnostic metadata
 * (urlFieldName, hostname, protocol, reason) WITHOUT ever returning or logging the full URL,
 * path token, query string, or credentials.
 */
export function validateArtoPayPaymentUrl(
  rawUrl: unknown,
  urlFieldName: string | null = 'responseData.url',
  expectedEnv?: ArtoPayEnvironment
): PaymentUrlValidationOutcome {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return {
      valid: false,
      diagnostic: {
        code: 'PAYMENT_URL_MISSING',
        urlFieldName,
        hostname: null,
        protocol: null,
        reason: urlFieldName
          ? `Field ${urlFieldName} ditemukan pada respons ArtoPay namun nilainya kosong.`
          : 'Field URL pembayaran tidak ditemukan pada respons ArtoPay.',
      },
      message:
        'ArtoPay tidak mengembalikan URL pembayaran pada respons transaksi (PAYMENT_URL_MISSING).',
    };
  }

  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    // Structural hint only — NEVER echo raw URL, path, token, or query string
    const reason = trimmed.startsWith('/')
      ? 'URL pembayaran berupa path relatif tanpa protocol dan hostname.'
      : !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? 'URL pembayaran tidak memiliki protocol/scheme yang valid (misalnya https://).'
      : 'Format string URL pembayaran tidak valid menurut parser URL standar.';

    return {
      valid: false,
      diagnostic: {
        code: 'PAYMENT_URL_INVALID',
        urlFieldName,
        hostname: null,
        protocol: null,
        reason,
      },
      message:
        'Format URL pembayaran yang dikembalikan oleh ArtoPay tidak valid (PAYMENT_URL_INVALID).',
    };
  }

  const hostname = parsed.hostname ? parsed.hostname.toLowerCase() : null;
  const protocol = parsed.protocol || null;

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      diagnostic: {
        code: 'PAYMENT_URL_INVALID',
        urlFieldName,
        hostname,
        protocol,
        reason: 'URL pembayaran mengandung kredensial tidak valid pada komponen authority.',
      },
      message:
        'Format URL pembayaran yang dikembalikan oleh ArtoPay tidak valid (PAYMENT_URL_INVALID).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      diagnostic: {
        code: 'PAYMENT_URL_PROTOCOL_REJECTED',
        urlFieldName,
        hostname,
        protocol,
        reason: `Protocol "${parsed.protocol}" ditolak. URL pembayaran ArtoPay wajib menggunakan https:.`,
      },
      message:
        'Protocol URL pembayaran yang dikembalikan oleh ArtoPay tidak aman dan ditolak (PAYMENT_URL_PROTOCOL_REJECTED).',
    };
  }

  if (!isAllowedArtoPayHostname(parsed.hostname, expectedEnv)) {
    const allowedSummary =
      expectedEnv === 'sandbox'
        ? 'mode sandbox (pay-sandbox.arto-pay.com / pay-sandbox.ojire.com)'
        : expectedEnv === 'production'
        ? 'mode production (pay.arto-pay.com / pay.ojire.com)'
        : 'domain resmi ArtoPay (*.arto-pay.com / pay.ojire.com / pay-sandbox.ojire.com)';
    return {
      valid: false,
      diagnostic: {
        code: 'PAYMENT_URL_HOST_REJECTED',
        urlFieldName,
        hostname,
        protocol,
        reason: `Hostname "${hostname || '(kosong)'}" tidak sesuai dengan domain checkout terverifikasi untuk ${allowedSummary}.`,
      },
      message:
        'Domain URL pembayaran yang dikembalikan oleh ArtoPay tidak termasuk domain resmi yang diizinkan (PAYMENT_URL_HOST_REJECTED).',
    };
  }

  return {
    valid: true,
    url: trimmed,
    urlFieldName: urlFieldName || 'responseData.url',
    hostname: parsed.hostname.toLowerCase(),
    protocol: 'https:',
  };
}

/**
 * Strict URL validation boolean wrapper to prevent open redirects or javascript: URIs.
 * Allows only https:// URLs hosted on verified official ArtoPay / Ojire checkout hosts
 * matching expectedEnv (sandbox vs production) when provided.
 */
export function isSafeArtoPayUrl(urlStr: string, expectedEnv?: ArtoPayEnvironment): boolean {
  return validateArtoPayPaymentUrl(urlStr, null, expectedEnv).valid;
}

const CANDIDATE_URL_FIELDS = [
  'url',
  'paymentUrl',
  'payment_url',
  'checkoutUrl',
  'checkout_url',
  'paymentLink',
  'payment_link',
  'link',
] as const;

const CANDIDATE_ID_FIELDS = ['id', 'paymentLinkId', 'payment_link_id'] as const;

export interface ExtractedArtoPayCreateResponse {
  paymentLinkId: string;
  paymentUrl: string;
  urlFieldName: string;
  hostname: string;
  protocol: 'https:';
}

/**
 * Safely inspects and validates a successful (HTTP 2xx, responseCode=2002700) ArtoPay
 * POST /v1.0/payment-link response payload. Throws ArtoPayError with one of the 5
 * specific diagnostic codes and strictly safe metadata (never raw URL, token, query, or secret).
 */
export function extractAndValidateArtoPayCreateResponse(
  parsedBody: unknown,
  httpStatus: number,
  expectedEnv?: ArtoPayEnvironment
): ExtractedArtoPayCreateResponse {
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    const diagnostic: SafePaymentUrlDiagnostic = {
      code: 'ARTOPAY_RESPONSE_INVALID',
      urlFieldName: null,
      hostname: null,
      protocol: null,
      reason: 'Respons dari API ArtoPay bukan objek JSON yang valid.',
      providerHttpStatus: httpStatus,
    };
    throw new ArtoPayError(
      'Respons dari API ArtoPay tidak valid (ARTOPAY_RESPONSE_INVALID).',
      'ARTOPAY_RESPONSE_INVALID',
      424,
      diagnostic
    );
  }

  const bodyObj = parsedBody as Record<string, unknown>;
  const responseData = bodyObj.responseData;

  if (!responseData || typeof responseData !== 'object' || Array.isArray(responseData)) {
    const topKeys = Object.keys(bodyObj).slice(0, 10).join(', ') || '(kosong)';
    const diagnostic: SafePaymentUrlDiagnostic = {
      code: 'ARTOPAY_RESPONSE_INVALID',
      urlFieldName: null,
      hostname: null,
      protocol: null,
      reason: `Objek responseData tidak ditemukan pada respons ArtoPay (field root tersedia: ${topKeys}).`,
      providerHttpStatus: httpStatus,
    };
    throw new ArtoPayError(
      'Struktur respons ArtoPay tidak valid karena responseData tidak tersedia (ARTOPAY_RESPONSE_INVALID).',
      'ARTOPAY_RESPONSE_INVALID',
      424,
      diagnostic
    );
  }

  const dataObj = responseData as Record<string, unknown>;

  // 1. Locate payment URL field (official ArtoPay spec: responseData.url)
  let foundUrlFieldName: string | null = null;
  let foundRawUrl: unknown = undefined;

  for (const field of CANDIDATE_URL_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(dataObj, field)) {
      const candidateVal = dataObj[field];
      if (typeof candidateVal === 'string' && candidateVal.trim().length > 0) {
        foundUrlFieldName = `responseData.${field}`;
        foundRawUrl = candidateVal;
        break;
      }
      if (!foundUrlFieldName) {
        foundUrlFieldName = `responseData.${field}`;
        foundRawUrl = candidateVal;
      }
    }
  }

  // Also check nested paymentLinkDetail.url if present
  if (
    (!foundRawUrl || (typeof foundRawUrl === 'string' && !foundRawUrl.trim())) &&
    dataObj.paymentLinkDetail &&
    typeof dataObj.paymentLinkDetail === 'object' &&
    !Array.isArray(dataObj.paymentLinkDetail)
  ) {
    const detailObj = dataObj.paymentLinkDetail as Record<string, unknown>;
    if (typeof detailObj.url === 'string' && detailObj.url.trim().length > 0) {
      foundUrlFieldName = 'responseData.paymentLinkDetail.url';
      foundRawUrl = detailObj.url;
    }
  }

  if (typeof foundRawUrl !== 'string' || foundRawUrl.trim().length === 0) {
    const safeKeys = Object.keys(dataObj).slice(0, 12).join(', ') || '(kosong)';
    const diagnostic: SafePaymentUrlDiagnostic = {
      code: 'PAYMENT_URL_MISSING',
      urlFieldName: foundUrlFieldName,
      hostname: null,
      protocol: null,
      reason: foundUrlFieldName
        ? `Field ${foundUrlFieldName} ditemukan tetapi bernilai kosong/non-string (key responseData: ${safeKeys}).`
        : `Tidak ada field URL pembayaran pada responseData (key tersedia: ${safeKeys}).`,
      providerHttpStatus: httpStatus,
    };
    throw new ArtoPayError(
      'ArtoPay tidak mengembalikan URL pembayaran pada respons transaksi (PAYMENT_URL_MISSING).',
      'PAYMENT_URL_MISSING',
      424,
      diagnostic
    );
  }

  // 2. Strictly validate protocol & hostname of the extracted URL against active mode
  const urlValidation = validateArtoPayPaymentUrl(foundRawUrl, foundUrlFieldName, expectedEnv);
  if (!urlValidation.valid) {
    const diagnostic: SafePaymentUrlDiagnostic = {
      ...urlValidation.diagnostic,
      providerHttpStatus: httpStatus,
    };
    throw new ArtoPayError(urlValidation.message, diagnostic.code, 424, diagnostic);
  }

  // 3. Locate paymentLinkId (official ArtoPay spec: responseData.id)
  let paymentLinkId = '';
  for (const idField of CANDIDATE_ID_FIELDS) {
    const candidateId = dataObj[idField];
    if (typeof candidateId === 'string' && candidateId.trim().length > 0) {
      paymentLinkId = candidateId.trim();
      break;
    }
  }
  if (
    !paymentLinkId &&
    dataObj.paymentLinkDetail &&
    typeof dataObj.paymentLinkDetail === 'object' &&
    !Array.isArray(dataObj.paymentLinkDetail)
  ) {
    const detailId = (dataObj.paymentLinkDetail as Record<string, unknown>).id;
    if (typeof detailId === 'string' && detailId.trim().length > 0) {
      paymentLinkId = detailId.trim();
    }
  }

  if (!paymentLinkId) {
    const diagnostic: SafePaymentUrlDiagnostic = {
      code: 'ARTOPAY_RESPONSE_INVALID',
      urlFieldName: urlValidation.urlFieldName,
      hostname: urlValidation.hostname,
      protocol: urlValidation.protocol,
      reason: 'Field responseData.id (ID Payment Link) kosong atau tidak ditemukan pada respons ArtoPay.',
      providerHttpStatus: httpStatus,
    };
    throw new ArtoPayError(
      'Respons ArtoPay tidak menyertakan ID Payment Link yang valid (ARTOPAY_RESPONSE_INVALID).',
      'ARTOPAY_RESPONSE_INVALID',
      424,
      diagnostic
    );
  }

  return {
    paymentLinkId,
    paymentUrl: urlValidation.url,
    urlFieldName: urlValidation.urlFieldName,
    hostname: urlValidation.hostname,
    protocol: urlValidation.protocol,
  };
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
    const recommendedVar =
      config.env === 'production' ? 'ARTOPAY_LIVE_SECRET_KEY' : 'ARTOPAY_SANDBOX_SECRET_KEY';
    throw new ArtoPayError(
      `Integrasi ArtoPay (${config.env}) belum dikonfigurasi. Mohon isi ${recommendedVar} (atau ARTOPAY_SECRET_KEY) pada environment server.`,
      'ARTOPAY_NOT_CONFIGURED',
      424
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
      424
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  let parsedBody: any = null;
  let jsonParseOk = false;
  try {
    if (rawText.trim()) {
      parsedBody = JSON.parse(rawText);
      jsonParseOk = true;
    }
  } catch {
    parsedBody = { rawText };
    jsonParseOk = false;
  }

  const providerCode = String(parsedBody?.responseCode || parsedBody?.code || response.status);
  console.info(
    `[ArtoPay] Response create-payment-link <- ref=${input.referenceCode}, http=${response.status}, contentType=${contentType || 'unknown'}, providerCode=${providerCode}`
  );

  // If HTTP 2xx returned non-JSON or empty body, emit ARTOPAY_RESPONSE_INVALID explicitly
  if (response.ok && (!jsonParseOk || !parsedBody || typeof parsedBody !== 'object')) {
    const diagnostic: SafePaymentUrlDiagnostic = {
      code: 'ARTOPAY_RESPONSE_INVALID',
      urlFieldName: null,
      hostname: null,
      protocol: null,
      reason: `ArtoPay mengembalikan HTTP ${response.status} namun body respons bukan JSON valid (Content-Type: ${contentType || 'unknown'}).`,
      providerHttpStatus: response.status,
    };
    console.error(
      `[ArtoPay] Payment URL validation FAILED ref=${input.referenceCode}, http=${response.status}, code=${diagnostic.code}, urlField=none, protocol=none, hostname=none, reason=${diagnostic.reason}`
    );
    throw new ArtoPayError(
      'Respons dari server ArtoPay bukan format JSON yang valid (ARTOPAY_RESPONSE_INVALID).',
      'ARTOPAY_RESPONSE_INVALID',
      424,
      diagnostic
    );
  }

  if (!response.ok || parsedBody?.responseCode !== '2002700') {
    const plainTextReason =
      typeof parsedBody?.rawText === 'string' && parsedBody.rawText.trim()
        ? parsedBody.rawText.trim().slice(0, 200)
        : '';
    const providerReason =
      parsedBody?.responseMessage ||
      parsedBody?.message ||
      plainTextReason ||
      `ArtoPay menolak pembuatan Payment Link (HTTP ${response.status}).`;

    // Safe diagnostic log (never logs secret key, full URL, token, or customer PII)
    console.error(
      `[ArtoPay] Create Payment Link FAILED ref=${input.referenceCode}, http=${response.status}, code=${providerCode}, reason=${providerReason}`
    );

    // Use HTTP 424 (Failed Dependency) for upstream auth/5xx failures so reverse proxies
    // with proxy_intercept_errors (403/502/503/504 -> HTML) never replace our JSON body.
    const mappedHttpStatus =
      response.status === 401 || response.status === 403
        ? 424
        : response.status >= 400 && response.status < 500
        ? response.status
        : 424;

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

  let validated: ExtractedArtoPayCreateResponse;
  try {
    validated = extractAndValidateArtoPayCreateResponse(parsedBody, response.status, config.env);
  } catch (err) {
    if (err instanceof ArtoPayError && err.details && typeof err.details === 'object') {
      const diag = err.details as SafePaymentUrlDiagnostic;
      // Safe diagnostic log ONLY: field name, protocol, hostname, reason (NEVER secret, token, query, or full URL!)
      console.error(
        `[ArtoPay] Payment URL validation FAILED env=${config.env}, ref=${input.referenceCode}, http=${response.status}, code=${diag.code}, urlField=${diag.urlFieldName ?? 'none'}, protocol=${diag.protocol ?? 'none'}, hostname=${diag.hostname ?? 'none'}, reason=${diag.reason}`
      );
    }
    throw err;
  }

  // Safe success log ONLY: env, field name, protocol, hostname, linkId (NEVER full payment URL or query string!)
  console.info(
    `[ArtoPay] Payment Link CREATED env=${config.env}, ref=${input.referenceCode}, http=${response.status}, urlField=${validated.urlFieldName}, protocol=${validated.protocol}, hostname=${validated.hostname}, linkId=${validated.paymentLinkId}`
  );

  return {
    paymentLinkId: validated.paymentLinkId,
    paymentUrl: validated.paymentUrl,
    referenceCode: input.referenceCode,
    expiresAtIso: effectiveExp.toISOString(),
    paymentEnv: config.env,
    rawResponse: parsedBody,
  };
}

/**
 * Checks Payment Link status directly server-to-server from ArtoPay:
 * GET {ARTOPAY_BASE_URL}/v1.0/payment-link/{id}
 * Official ArtoPay spec returns:
 * - 2002700 -> responseData.paymentLinkDetail.status ('PENDING' | 'PAID'), amount.total, currency, referenceCode, paidAt, paidWith, sdkMetadata.paymentIntentStatus
 * - 4002702 -> CANCELLED
 * - 4002703 -> EXPIRED
 * - 4042700 -> NOT_FOUND
 */
export async function getArtoPayPaymentLinkDetail(
  paymentLinkId: string
): Promise<ArtoPayLinkStatusResult> {
  const config = getArtoPayConfig();
  const endpoint = `${config.baseUrl}/v1.0/payment-link/${encodeURIComponent(paymentLinkId)}`;

  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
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
    const detail = body?.responseData?.paymentLinkDetail || {};
    const sdkMeta = body?.responseData?.sdkMetadata || {};
    const linkStatus = String(detail.status || 'UNKNOWN').trim().toUpperCase();
    const intentStatus = String(sdkMeta.paymentIntentStatus || '').trim().toLowerCase();
    const parsedTotal = Number(detail?.amount?.total ?? detail?.amount?.subtotal);
    const currency = String(detail?.amount?.currency || 'IDR').trim().toUpperCase();
    const paidWith = typeof detail.paidWith === 'string' && detail.paidWith.trim() ? detail.paidWith.trim() : undefined;
    const paidAt = typeof detail.paidAt === 'string' && detail.paidAt.trim() ? detail.paidAt.trim() : undefined;
    const paymentIntentId =
      typeof sdkMeta.paymentIntentId === 'string' && sdkMeta.paymentIntentId.trim()
        ? sdkMeta.paymentIntentId.trim()
        : undefined;

    let normalizedStatus: ArtoPayLinkStatusResult['status'] = 'UNKNOWN';
    if (linkStatus === 'PAID' || linkStatus === 'SUCCESS' || linkStatus === 'SETTLED') {
      normalizedStatus = 'PAID';
    } else if (linkStatus === 'CANCELLED' || linkStatus === 'CANCELED' || intentStatus === 'canceled') {
      normalizedStatus = 'CANCELLED';
    } else if (linkStatus === 'EXPIRED' || intentStatus === 'expired') {
      normalizedStatus = 'EXPIRED';
    } else if (linkStatus === 'FAILED' || intentStatus === 'failed') {
      normalizedStatus = 'FAILED';
    } else if (linkStatus === 'PENDING') {
      normalizedStatus = 'PENDING';
    }

    return {
      status: normalizedStatus,
      paymentLinkId: typeof detail.id === 'string' ? detail.id.trim() : paymentLinkId,
      referenceCode: typeof detail.referenceCode === 'string' ? detail.referenceCode.trim() : undefined,
      totalAmount: Number.isFinite(parsedTotal) ? parsedTotal : undefined,
      currency,
      paidAt,
      paidWith,
      paymentIntentId,
      paymentIntentStatus: intentStatus || undefined,
      rawResponse: body,
    };
  }
  if (body?.responseCode === '4002702') {
    return { status: 'CANCELLED', paymentLinkId, rawResponse: body };
  }
  if (body?.responseCode === '4002703') {
    return { status: 'EXPIRED', paymentLinkId, rawResponse: body };
  }
  if (body?.responseCode === '4042700' || response.status === 404) {
    return { status: 'NOT_FOUND', paymentLinkId, rawResponse: body };
  }

  return { status: 'UNKNOWN', paymentLinkId, rawResponse: body };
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
