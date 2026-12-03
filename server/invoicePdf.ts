import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage, PDFImage } from 'pdf-lib';

export interface ServerInvoiceTravelDetails {
  originName: string;
  provinceName: string;
  cityName: string;
  cityOfficeName: string;
  tripType: 'one_way' | 'round_trip' | string;
  returnDate?: string | null;
  returnTime?: string | null;
  passengerCount: number;
  outboundDistanceKm: number;
  outboundDurationMin: number;
  returnDistanceKm: number;
  returnDurationMin: number;
  totalDistanceKm: number;
  totalDurationMin: number;
  baseFare: number;
  distanceFare: number;
  oneWayTotal: number;
  roundTripTotal: number;
}

export interface ServerInvoiceData {
  invoiceNumber: string;
  invoiceIssuedAt: string;
  bookingNumber: string;
  serviceType: 'rental' | 'taxi' | 'travel' | string;
  city: string;
  bookingDate: string;
  bookingTime: string;
  vehicleModel: string;
  plateNumber?: string | null;
  driverName?: string | null;
  durationHours?: number | null;
  kmLimit?: number | null;
  distanceKm?: number | null;
  pickupAddress: string;
  dropoffAddress?: string | null;
  passengerCount?: number | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: 'PAID';
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  providerTransactionId?: string | null;
  paymentReference?: string | null;
  paidAt: string;
  travelDetails?: ServerInvoiceTravelDetails | null;
}

// Official Company Identity (verified directly from Surabaya EV Rent website & database)
const COMPANY_INFO = {
  brandName: 'Surabaya EV Rent',
  legalName: 'PT Sawah Jaya Trans',
  tagline: 'Powered by Smart Journey',
  area: 'Surabaya & Sidoarjo, Jawa Timur',
  phone: '0852-1234-7289',
  csLabel: 'WhatsApp CS: 0852-1234-7289',
  email: 'sjtrans.finance@gmail.com',
} as const;

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

let cachedOfficialLogoBytes: Uint8Array | null = null;

/**
 * Loads the EXACT website header logo asset (`public/assets/logo-official.png`, 449x326 RGBA PNG)
 * used by `src/components/Logo.tsx`. Cached in memory after first read.
 */
function loadOfficialLogoBytes(): Uint8Array | null {
  if (cachedOfficialLogoBytes) return cachedOfficialLogoBytes;

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    path.resolve(currentDir, '../public/assets/logo-official.png'),
    path.resolve(currentDir, '../public/logo-official.png'),
    path.resolve(process.cwd(), 'public/assets/logo-official.png'),
    path.resolve(process.cwd(), 'public/logo-official.png'),
    path.resolve(process.cwd(), 'dist/assets/logo-official.png'),
    path.resolve(process.cwd(), 'dist/logo-official.png'),
    path.resolve(process.cwd(), 'public/assets/logo.png'),
  ];

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const bytes = fs.readFileSync(filePath);
        // Verify PNG magic signature (89 50 4E 47)
        if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
          cachedOfficialLogoBytes = new Uint8Array(bytes);
          return cachedOfficialLogoBytes;
        }
      }
    } catch {
      // Continue trying fallback paths
    }
  }

  return null;
}

/**
 * Strips characters outside WinAnsi (StandardFonts Helvetica) so PDF generation
 * never crashes on emojis or non-Latin-1 symbols from customer inputs/addresses.
 */
function toPdfSafeText(input: unknown): string {
  const raw = String(input ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const code = raw.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code >= 160 && code <= 255) {
      out += ch;
    } else if (ch === '\u2013' || ch === '\u2014') {
      out += '-';
    } else if (ch === '\u00B7' || ch === '\u2022') {
      out += ' | ';
    } else if (ch === '\u2192') {
      out += '->';
    } else if (ch === '\u201C' || ch === '\u201D') {
      out += '"';
    } else if (ch === '\u2018' || ch === '\u2019') {
      out += "'";
    }
  }
  return out || '-';
}

function formatIdr(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  const absFormatted = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

function formatIndonesianDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const clean = String(dateStr).trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return toPdfSafeText(clean);
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const monthName = MONTHS_ID[monthIdx];
  if (!monthName) return toPdfSafeText(clean);
  return `${day} ${monthName} ${year}`;
}

function formatWibDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return toPdfSafeText(iso);
  // Shift deterministically to WIB (UTC+7) regardless of server timezone
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const mm = MONTHS_ID[wib.getUTCMonth()] || '';
  const yyyy = wib.getUTCFullYear();
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mi = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${dd} ${mm} ${yyyy}, ${hh}:${mi} WIB`;
}

function formatDurationId(minutes: number | null | undefined): string {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total <= 0) return '-';
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  if (hrs <= 0) return `${mins} menit`;
  if (mins === 0) return `${hrs} jam`;
  return `${hrs} jam ${mins} menit`;
}

function formatPaymentProviderLabel(provider?: string | null): string {
  const clean = String(provider || '').trim().toLowerCase();
  if (!clean || clean === 'artopay') return 'ArtoPay Payment Gateway';
  return toPdfSafeText(provider);
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = toPdfSafeText(text);
  const words = safe.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ['-'];
}

function drawRightText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>
) {
  const safe = toPdfSafeText(text);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: rightX - width, y, size, font, color });
}

interface FieldItem {
  label: string;
  value: string;
  emphasize?: boolean;
  accentColor?: ReturnType<typeof rgb>;
}

interface TableLineItem {
  title: string;
  subtitle?: string;
  qtyLabel: string;
  amount: number;
}

/**
 * Generates an official, executive-grade A4 PDF Invoice for Surabaya EV Rent (Rental & Travel).
 * - Embeds the exact website header logo (`public/assets/logo-official.png`) losslessly at 340+ DPI.
 * - Dynamically measures all wrapped text & handles multi-page overflow cleanly.
 * - Never exposes internal admin operational taxi calculations or margins.
 */
export async function generateInvoicePdfBuffer(data: ServerInvoiceData): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Invoice ${toPdfSafeText(data.invoiceNumber)} - ${COMPANY_INFO.brandName}`);
  pdfDoc.setAuthor(`${COMPANY_INFO.legalName} - ${COMPANY_INFO.brandName}`);
  pdfDoc.setSubject(`Invoice Resmi Transaksi ${toPdfSafeText(data.bookingNumber)}`);
  pdfDoc.setCreator(`${COMPANY_INFO.brandName} Official Billing System`);
  pdfDoc.setProducer('Surabaya EV Rent Invoice Engine');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Embed exact official website header logo PNG (transparent RGBA, 449x326 px)
  let embeddedLogo: PDFImage | null = null;
  const logoBytes = loadOfficialLogoBytes();
  if (logoBytes) {
    try {
      embeddedLogo = await pdfDoc.embedPng(logoBytes);
    } catch {
      embeddedLogo = null;
    }
  }

  // Exact Website Brand Palette (mirrors src/index.css)
  const C = {
    brandPrimary: rgb(0.035, 0.188, 0.196), // #093032
    brandTeal: rgb(0.004, 0.478, 0.514),    // #017A83
    brandEmerald: rgb(0.008, 0.506, 0.263), // #028143
    brandLime: rgb(0.580, 0.784, 0.024),    // #94C806
    emeraldText: rgb(0.024, 0.373, 0.275),  // #065F46
    emeraldSoft: rgb(0.925, 0.992, 0.961),  // #ECFDF5
    emeraldBorder: rgb(0.655, 0.894, 0.788),// #A7E4C9
    ink900: rgb(0.059, 0.090, 0.165),       // #0F172A
    ink700: rgb(0.200, 0.255, 0.333),       // #334155
    ink500: rgb(0.392, 0.455, 0.545),       // #64748B
    border: rgb(0.886, 0.910, 0.941),       // #E2E8F0
    borderStrong: rgb(0.796, 0.835, 0.882), // #CBD5E1
    surface: rgb(0.973, 0.980, 0.988),      // #F8FAFC
    mintTint: rgb(0.941, 0.980, 0.969),     // #F0FAF7
    white: rgb(1, 1, 1),
  };

  // A4 Portrait Dimensions (595.28 x 841.89 pt)
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN = 44;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const RIGHT_X = PAGE_W - MARGIN;
  const FOOTER_RESERVE_Y = 92; // Minimum safe Y before starting a new page

  const isTravel = data.serviceType === 'travel';
  const isTaxi = data.serviceType === 'taxi';
  const td = data.travelDetails || null;

  const serviceBadgeText = isTravel
    ? 'LAYANAN TRAVEL MOBIL LISTRIK'
    : isTaxi
    ? 'LAYANAN TAKSI MOBIL LISTRIK'
    : 'LAYANAN RENTAL MOBIL LISTRIK';

  const pages: PDFPage[] = [];

  const drawTopBrandBar = (p: PDFPage) => {
    // Crisp, understated dual-tone corporate accent rule at very top edge
    p.drawRectangle({ x: 0, y: PAGE_H - 4.5, width: PAGE_W * 0.72, height: 4.5, color: C.brandPrimary });
    p.drawRectangle({ x: PAGE_W * 0.72, y: PAGE_H - 4.5, width: PAGE_W * 0.24, height: 4.5, color: C.brandTeal });
    p.drawRectangle({ x: PAGE_W * 0.96, y: PAGE_H - 4.5, width: PAGE_W * 0.04, height: 4.5, color: C.brandLime });
  };

  const createFirstPage = (): { page: PDFPage; y: number } => {
    const p = pdfDoc.addPage([PAGE_W, PAGE_H]);
    pages.push(p);
    drawTopBrandBar(p);
    return { page: p, y: PAGE_H - 28 };
  };

  const createContinuationPage = (): { page: PDFPage; y: number } => {
    const p = pdfDoc.addPage([PAGE_W, PAGE_H]);
    pages.push(p);
    drawTopBrandBar(p);

    const topY = PAGE_H - 36;
    if (embeddedLogo) {
      const miniW = 46;
      const miniH = miniW * (embeddedLogo.height / embeddedLogo.width);
      p.drawImage(embeddedLogo, {
        x: MARGIN,
        y: topY - miniH + 10,
        width: miniW,
        height: miniH,
      });
      p.drawText(`${COMPANY_INFO.legalName} - ${COMPANY_INFO.brandName}`, {
        x: MARGIN + miniW + 10,
        y: topY - 8,
        size: 9,
        font: fontBold,
        color: C.brandPrimary,
      });
    } else {
      p.drawText(`${COMPANY_INFO.brandName} (${COMPANY_INFO.legalName})`, {
        x: MARGIN,
        y: topY - 8,
        size: 9.5,
        font: fontBold,
        color: C.brandPrimary,
      });
    }

    drawRightText(
      p,
      `INVOICE ${data.invoiceNumber} (Lanjutan)`,
      RIGHT_X,
      topY - 8,
      fontBold,
      8.5,
      C.brandTeal
    );

    const lineY = topY - 26;
    p.drawLine({
      start: { x: MARGIN, y: lineY },
      end: { x: RIGHT_X, y: lineY },
      thickness: 0.8,
      color: C.border,
    });

    return { page: p, y: lineY - 18 };
  };

  let { page, y } = createFirstPage();

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < FOOTER_RESERVE_Y) {
      const next = createContinuationPage();
      page = next.page;
      y = next.y;
    }
  };

  // =========================================================================
  // 1. EXECUTIVE WHITE HEADER WITH EXACT WEBSITE LOGO & INVOICE TITLE
  // =========================================================================
  const headerTopY = y;
  let companyTextX = MARGIN;
  let logoBottomY = headerTopY - 64;

  if (embeddedLogo) {
    // Render exact 449x326 transparent PNG at 90pt width (~359 DPI print clarity!)
    const logoW = 90;
    const logoH = logoW * (embeddedLogo.height / embeddedLogo.width);
    const logoY = headerTopY - logoH - 2;
    page.drawImage(embeddedLogo, {
      x: MARGIN,
      y: logoY,
      width: logoW,
      height: logoH,
    });

    // Subtle vertical separator mirroring website header Logo.tsx
    const sepX = MARGIN + logoW + 12;
    page.drawLine({
      start: { x: sepX, y: headerTopY - 6 },
      end: { x: sepX, y: logoY + 4 },
      thickness: 0.9,
      color: C.border,
    });

    companyTextX = sepX + 12;
    logoBottomY = logoY;
  }

  // Company Legal Name & Verified Contact Info (Left-Center)
  page.drawText(COMPANY_INFO.legalName.toUpperCase(), {
    x: companyTextX,
    y: headerTopY - 16,
    size: 10.5,
    font: fontBold,
    color: C.brandPrimary,
  });
  page.drawText(`${COMPANY_INFO.brandName}  |  ${COMPANY_INFO.tagline}`, {
    x: companyTextX,
    y: headerTopY - 29,
    size: 8.2,
    font: fontBold,
    color: C.brandTeal,
  });
  page.drawText(COMPANY_INFO.area, {
    x: companyTextX,
    y: headerTopY - 42,
    size: 7.8,
    font: fontRegular,
    color: C.ink500,
  });
  page.drawText(`${COMPANY_INFO.csLabel}`, {
    x: companyTextX,
    y: headerTopY - 53,
    size: 7.8,
    font: fontRegular,
    color: C.ink500,
  });
  page.drawText(`Email: ${COMPANY_INFO.email}`, {
    x: companyTextX,
    y: headerTopY - 64,
    size: 7.8,
    font: fontRegular,
    color: C.ink500,
  });

  // Right Side: Clear INVOICE Heading, Service Label, and PAID Status Pill
  drawRightText(page, 'INVOICE', RIGHT_X, headerTopY - 24, fontBold, 23, C.brandPrimary);
  drawRightText(page, serviceBadgeText, RIGHT_X, headerTopY - 38, fontBold, 7.2, C.brandTeal);

  // Clean PAID Status Stamp
  const paidText = 'LUNAS / PAID';
  const paidTextW = fontBold.widthOfTextAtSize(paidText, 8.2);
  const pillW = paidTextW + 22;
  const pillH = 20;
  const pillX = RIGHT_X - pillW;
  const pillY = headerTopY - 66;
  page.drawRectangle({
    x: pillX,
    y: pillY,
    width: pillW,
    height: pillH,
    color: C.emeraldSoft,
    borderColor: C.emeraldBorder,
    borderWidth: 1,
  });
  // Small emerald status dot inside pill
  page.drawCircle({
    x: pillX + 9,
    y: pillY + pillH / 2,
    size: 2.6,
    color: C.brandEmerald,
  });
  page.drawText(paidText, {
    x: pillX + 16,
    y: pillY + 6.8,
    size: 8.2,
    font: fontBold,
    color: C.emeraldText,
  });

  // Divider below header
  const headerBottomY = Math.min(logoBottomY, pillY) - 12;
  page.drawLine({
    start: { x: MARGIN, y: headerBottomY },
    end: { x: RIGHT_X, y: headerBottomY },
    thickness: 1.2,
    color: C.brandPrimary,
  });
  // Subtle lime accent segment on left of rule
  page.drawLine({
    start: { x: MARGIN, y: headerBottomY },
    end: { x: MARGIN + 88, y: headerBottomY },
    thickness: 2,
    color: C.brandLime,
  });

  y = headerBottomY - 16;

  // =========================================================================
  // 2. DOCUMENT METADATA LEDGER (4-COLUMN WEIGHTED BAR)
  // =========================================================================
  const metaCols = [
    { label: 'NOMOR INVOICE', value: data.invoiceNumber, color: C.brandPrimary, weight: 0.24 },
    { label: 'NOMOR BOOKING', value: data.bookingNumber, color: C.ink900, weight: 0.24 },
    { label: 'TANGGAL PENERBITAN', value: formatWibDateTime(data.invoiceIssuedAt), color: C.ink900, weight: 0.30 },
    { label: 'STATUS PEMBAYARAN', value: 'LUNAS (PAID)', color: C.brandEmerald, weight: 0.22 },
  ];

  const metaColWidths = metaCols.map((m) => CONTENT_W * m.weight);
  const metaWrapped = metaCols.map((m, i) => wrapText(m.value, fontBold, 8.1, metaColWidths[i] - 16));
  const maxMetaLines = Math.max(...metaWrapped.map((l) => l.length), 1);
  const metaH = 24 + maxMetaLines * 10.5 + 8;

  ensureSpace(metaH + 12);

  page.drawRectangle({
    x: MARGIN,
    y: y - metaH,
    width: CONTENT_W,
    height: metaH,
    color: C.surface,
    borderColor: C.border,
    borderWidth: 0.8,
  });

  let metaCursorX = MARGIN;
  metaCols.forEach((col, idx) => {
    const colX = metaCursorX;
    const colW = metaColWidths[idx];
    metaCursorX += colW;
    if (idx > 0) {
      page.drawLine({
        start: { x: colX, y: y - 7 },
        end: { x: colX, y: y - metaH + 7 },
        thickness: 0.6,
        color: C.border,
      });
    }
    page.drawText(col.label, {
      x: colX + 9,
      y: y - 14.5,
      size: 6.5,
      font: fontBold,
      color: C.ink500,
    });
    metaWrapped[idx].forEach((ln, li) => {
      page.drawText(ln, {
        x: colX + 9,
        y: y - 27 - li * 10.5,
        size: 8.1,
        font: fontBold,
        color: col.color,
      });
    });
  });

  y -= metaH + 14;

  // =========================================================================
  // 3. TWO-COLUMN CUSTOMER & SERVICE DETAILS (DYNAMIC HEIGHT, ZERO CLIPPING)
  // =========================================================================
  const colGap = 14;
  const cardW = (CONTENT_W - colGap) / 2;
  const leftCardX = MARGIN;
  const rightCardX = MARGIN + cardW + colGap;
  const fieldInnerW = cardW - 24;

  // Assemble Left Panel Fields (Informasi Pelanggan)
  const customerFields: FieldItem[] = [
    { label: 'Nama Pelanggan', value: data.customerName, emphasize: true },
    { label: 'No. Telepon / WhatsApp', value: data.customerPhone },
  ];
  if (data.customerEmail) {
    customerFields.push({ label: 'Alamat Email', value: data.customerEmail });
  }
  if (isTravel) {
    customerFields.push({
      label: 'Titik Keberangkatan',
      value: td?.originName || data.pickupAddress || '-',
    });
  } else {
    customerFields.push({
      label: 'Alamat Penjemputan',
      value: data.pickupAddress || '-',
    });
    if (data.dropoffAddress && data.dropoffAddress.trim() && data.dropoffAddress !== '-') {
      customerFields.push({
        label: 'Alamat Tujuan',
        value: data.dropoffAddress,
      });
    }
  }

  // Assemble Right Panel Fields (Detail Transaksi & Layanan)
  const serviceFields: FieldItem[] = [];
  if (isTravel && td) {
    const isRoundTrip = td.tripType === 'round_trip';
    const tripLabel = isRoundTrip ? 'Pulang-Pergi (PP)' : 'Sekali Jalan';
    const destMain =
      td.cityOfficeName &&
      td.cityOfficeName !== '-' &&
      !td.cityOfficeName.toLowerCase().includes(td.cityName.toLowerCase())
        ? `${td.cityName}, ${td.provinceName} (${td.cityOfficeName})`
        : `${td.cityName}, ${td.provinceName}`;

    serviceFields.push({
      label: 'Kota / Kabupaten Tujuan',
      value: destMain,
      emphasize: true,
    });
    serviceFields.push({
      label: 'Jenis Perjalanan',
      value: tripLabel,
      accentColor: C.brandTeal,
    });
    serviceFields.push({
      label: 'Tanggal & Jadwal Keberangkatan',
      value: `${formatIndonesianDate(data.bookingDate)}, Pukul ${data.bookingTime || '-'} WIB`,
    });
    if (isRoundTrip) {
      const returnScheduleText = td.returnDate
        ? `${formatIndonesianDate(td.returnDate)}${td.returnTime ? `, Pukul ${td.returnTime} WIB` : ' (Jam Fleksibel)'}`
        : 'Fleksibel / Konfirmasi CS';
      serviceFields.push({
        label: 'Tanggal & Jadwal Kepulangan',
        value: returnScheduleText,
      });
    }
    serviceFields.push({
      label: 'Jumlah Penumpang',
      value: `${td.passengerCount} Penumpang`,
    });
    if (td.totalDistanceKm > 0) {
      const durText = td.totalDurationMin > 0 ? ` (~${formatDurationId(td.totalDurationMin)})` : '';
      const distText =
        isRoundTrip && td.returnDistanceKm > 0
          ? `${td.totalDistanceKm.toFixed(1)} km (Pergi ${td.outboundDistanceKm.toFixed(1)} km + Pulang ${td.returnDistanceKm.toFixed(1)} km)${durText}`
          : `${td.totalDistanceKm.toFixed(1)} km${durText}`;
      serviceFields.push({
        label: 'Estimasi Rute Perjalanan',
        value: distText,
      });
    }
  } else if (isTaxi) {
    const vehicleLabel = data.plateNumber
      ? `${data.vehicleModel} (${data.plateNumber})`
      : data.vehicleModel || 'VinFast VF e34';
    serviceFields.push({ label: 'Jenis Kendaraan', value: vehicleLabel, emphasize: true });
    serviceFields.push({
      label: 'Tanggal & Jam Penjemputan',
      value: `${formatIndonesianDate(data.bookingDate)}, Pukul ${data.bookingTime || '-'} WIB`,
    });
    serviceFields.push({
      label: 'Detail Layanan',
      value: `Taksi Mobil Listrik - Wilayah ${data.city}${data.distanceKm ? ` (${data.distanceKm} km)` : ''}`,
    });
    if (data.driverName) {
      serviceFields.push({ label: 'Pengemudi', value: data.driverName });
    }
  } else {
    // Rental Mobil Listrik
    const vehicleLabel = data.plateNumber
      ? `${data.vehicleModel} (${data.plateNumber})`
      : data.vehicleModel || 'VinFast VF e34';
    const durHrs = data.durationHours || 3;
    const kmLim = data.kmLimit || 60;

    serviceFields.push({ label: 'Jenis Kendaraan', value: vehicleLabel, emphasize: true });
    serviceFields.push({
      label: 'Tanggal & Jam Penjemputan',
      value: `${formatIndonesianDate(data.bookingDate)}, Pukul ${data.bookingTime || '-'} WIB`,
    });
    serviceFields.push({
      label: 'Durasi Rental & Batas Jarak',
      value: `Paket ${durHrs} Jam (Batas ${kmLim} km)`,
    });
    serviceFields.push({
      label: 'Detail Layanan',
      value: `Rental Mobil Listrik + Pengemudi Profesional (${data.city})`,
    });
    if (data.driverName) {
      serviceFields.push({ label: 'Pengemudi Bertugas', value: data.driverName });
    }
  }

  const measureFieldsHeight = (fields: FieldItem[]): { totalH: number; layouts: Array<{ item: FieldItem; lines: string[]; fontSize: number }> } => {
    const layouts = fields.map((item) => {
      const fontSize = item.emphasize ? 9.2 : 8.3;
      const lines = wrapText(item.value, fontBold, fontSize, fieldInnerW);
      return { item, lines, fontSize };
    });
    let h = 24 + 11; // card header + top padding
    for (const entry of layouts) {
      h += 9.5; // label
      h += entry.lines.length * (entry.fontSize + 2); // value lines
      h += 5; // gap after field
    }
    h += 5; // bottom padding
    return { totalH: h, layouts };
  };

  const leftMeasure = measureFieldsHeight(customerFields);
  const rightMeasure = measureFieldsHeight(serviceFields);
  const cardsH = Math.max(leftMeasure.totalH, rightMeasure.totalH, 126);

  ensureSpace(cardsH + 14);

  const drawInfoCard = (
    x: number,
    topY: number,
    w: number,
    h: number,
    title: string,
    layouts: Array<{ item: FieldItem; lines: string[]; fontSize: number }>
  ) => {
    // Card border & crisp white background
    page.drawRectangle({
      x,
      y: topY - h,
      width: w,
      height: h,
      color: C.white,
      borderColor: C.border,
      borderWidth: 0.85,
    });
    // Subtle header bar
    const headH = 23;
    page.drawRectangle({
      x,
      y: topY - headH,
      width: w,
      height: headH,
      color: C.surface,
      borderColor: C.border,
      borderWidth: 0.85,
    });
    // Thin left teal accent bar on header
    page.drawRectangle({
      x,
      y: topY - headH,
      width: 3,
      height: headH,
      color: C.brandTeal,
    });
    page.drawText(title, {
      x: x + 12,
      y: topY - 14.8,
      size: 7.6,
      font: fontBold,
      color: C.brandPrimary,
    });

    let cursorY = topY - headH - 12;
    for (const entry of layouts) {
      page.drawText(toPdfSafeText(entry.item.label), {
        x: x + 12,
        y: cursorY,
        size: 6.9,
        font: fontRegular,
        color: C.ink500,
      });
      cursorY -= 10;
      const lineStep = entry.fontSize + 2;
      const valColor = entry.item.accentColor || (entry.item.emphasize ? C.brandPrimary : C.ink900);
      for (const ln of entry.lines) {
        page.drawText(ln, {
          x: x + 12,
          y: cursorY,
          size: entry.fontSize,
          font: fontBold,
          color: valColor,
        });
        cursorY -= lineStep;
      }
      cursorY -= 4.5;
    }
  };

  drawInfoCard(leftCardX, y, cardW, cardsH, 'INFORMASI PELANGGAN', leftMeasure.layouts);
  drawInfoCard(
    rightCardX,
    y,
    cardW,
    cardsH,
    isTravel ? 'DETAIL PERJALANAN TRAVEL' : 'DETAIL TRANSAKSI & LAYANAN',
    rightMeasure.layouts
  );

  y -= cardsH + 15;

  // =========================================================================
  // 4. ITEMIZED COST BREAKDOWN TABLE (CLEAN EXECUTIVE LEDGER)
  // =========================================================================
  const tableItems: TableLineItem[] = [];

  if (isTravel && td) {
    const isRoundTrip = td.tripType === 'round_trip';
    const originShort = td.originName || 'Surabaya (Terminal Bungurasih - WARKOP BJS)';
    const destShort =
      td.cityOfficeName && td.cityOfficeName !== '-'
        ? `${td.cityName} (${td.cityOfficeName})`
        : `${td.cityName}, ${td.provinceName}`;

    // Show clean customer-facing Travel pricing only (NEVER internal taxi fare / operational costs)
    if (isRoundTrip && td.oneWayTotal > 0 && td.oneWayTotal < data.totalAmount) {
      const outboundFare = Math.round(td.oneWayTotal);
      const returnFare = Math.max(0, Math.round(data.totalAmount - outboundFare));
      tableItems.push({
        title: `Tiket Travel EV - Perjalanan Berangkat (Surabaya -> ${td.cityName})`,
        subtitle: `Dari ${originShort} menuju ${destShort} | Berangkat ${formatIndonesianDate(data.bookingDate)}, ${data.bookingTime || '-'} WIB`,
        qtyLabel: `${td.passengerCount} Penumpang`,
        amount: outboundFare,
      });
      tableItems.push({
        title: `Tiket Travel EV - Perjalanan Pulang (${td.cityName} -> Surabaya)`,
        subtitle: td.returnDate
          ? `Pulang ${formatIndonesianDate(td.returnDate)}${td.returnTime ? `, ${td.returnTime} WIB` : ' (Jam Fleksibel)'} menuju Surabaya`
          : 'Jadwal kepulangan Pulang-Pergi (PP) sesuai konfirmasi CS',
        qtyLabel: `${td.passengerCount} Penumpang`,
        amount: returnFare,
      });
    } else {
      const tripLabel = isRoundTrip ? 'Pulang-Pergi (PP)' : 'Sekali Jalan';
      tableItems.push({
        title: `Layanan Travel EV (${tripLabel}) - Tujuan ${td.cityName}, ${td.provinceName}`,
        subtitle: `Rute: ${originShort} -> ${destShort} | ${formatIndonesianDate(data.bookingDate)}, ${data.bookingTime || '-'} WIB`,
        qtyLabel: `${td.passengerCount} Penumpang`,
        amount: data.totalAmount,
      });
    }

    tableItems.push({
      title: 'Biaya Administrasi & Verifikasi Pembayaran Otomatis',
      subtitle: 'Pembayaran digital terverifikasi melalui ArtoPay',
      qtyLabel: 'Termasuk',
      amount: 0,
    });
  } else if (isTaxi) {
    tableItems.push({
      title: `Layanan Taksi Mobil Listrik ${data.vehicleModel} (${data.city})`,
      subtitle: `Penjemputan ${formatIndonesianDate(data.bookingDate)}, ${data.bookingTime || '-'} WIB`,
      qtyLabel: data.distanceKm ? `${data.distanceKm} km` : '1 Perjalanan',
      amount: data.totalAmount,
    });
    tableItems.push({
      title: 'Biaya Administrasi & Verifikasi Pembayaran Otomatis',
      subtitle: 'Pembayaran digital terverifikasi melalui ArtoPay',
      qtyLabel: 'Termasuk',
      amount: 0,
    });
  } else {
    // Rental Mobil Listrik
    const durHrs = data.durationHours || 3;
    const kmLim = data.kmLimit || 60;
    tableItems.push({
      title: `Paket Rental Mobil Listrik ${data.vehicleModel} + Pengemudi`,
      subtitle: `Wilayah ${data.city} | ${formatIndonesianDate(data.bookingDate)}, ${data.bookingTime || '-'} WIB | Termasuk pengemudi & pengisian daya`,
      qtyLabel: `${durHrs} Jam (maks. ${kmLim} km)`,
      amount: data.totalAmount,
    });
    tableItems.push({
      title: 'Biaya Administrasi & Verifikasi Pembayaran Otomatis',
      subtitle: 'Pembayaran digital terverifikasi melalui ArtoPay',
      qtyLabel: 'Termasuk',
      amount: 0,
    });
  }

  // Table column geometry (strictly inside CONTENT_W = 507.28 pt)
  const colDescW = 280;
  const colQtyX = MARGIN + colDescW + 10;
  const colQtyW = 108;

  const drawTableHeader = () => {
    const thH = 25;
    page.drawRectangle({
      x: MARGIN,
      y: y - thH,
      width: CONTENT_W,
      height: thH,
      color: C.brandPrimary,
    });
    page.drawText('RINCIAN LAYANAN', {
      x: MARGIN + 12,
      y: y - 16,
      size: 7.6,
      font: fontBold,
      color: C.white,
    });
    page.drawText(isTravel ? 'JUMLAH / KETERANGAN' : 'DURASI / KETERANGAN', {
      x: colQtyX,
      y: y - 16,
      size: 7.6,
      font: fontBold,
      color: C.white,
    });
    drawRightText(page, 'BIAYA (IDR)', RIGHT_X - 12, y - 16, fontBold, 7.6, C.white);
    y -= thH;
  };

  // Section heading + table header + at least first row kept together
  ensureSpace(16 + 25 + 52);

  page.drawText('RINCIAN BIAYA', {
    x: MARGIN,
    y,
    size: 8.6,
    font: fontBold,
    color: C.brandPrimary,
  });
  y -= 10;

  drawTableHeader();

  tableItems.forEach((row, idx) => {
    const titleLines = wrapText(row.title, fontBold, 8.5, colDescW - 18);
    const subLines = row.subtitle ? wrapText(row.subtitle, fontRegular, 7.3, colDescW - 18) : [];
    const qtyLines = wrapText(row.qtyLabel, fontRegular, 8.1, colQtyW - 8);

    const leftTextH = titleLines.length * 11 + (subLines.length > 0 ? 2 + subLines.length * 9.5 : 0);
    const qtyH = qtyLines.length * 10.5;
    const rowH = Math.max(leftTextH, qtyH, 18) + 14;

    if (y - rowH < FOOTER_RESERVE_Y) {
      const next = createContinuationPage();
      page = next.page;
      y = next.y;
      drawTableHeader();
    }

    const rowBg = idx % 2 === 1 ? C.surface : C.white;
    page.drawRectangle({
      x: MARGIN,
      y: y - rowH,
      width: CONTENT_W,
      height: rowH,
      color: rowBg,
    });

    // Subtle side borders and bottom hairline
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN, y: y - rowH },
      thickness: 0.7,
      color: C.border,
    });
    page.drawLine({
      start: { x: RIGHT_X, y },
      end: { x: RIGHT_X, y: y - rowH },
      thickness: 0.7,
      color: C.border,
    });
    page.drawLine({
      start: { x: MARGIN, y: y - rowH },
      end: { x: RIGHT_X, y: y - rowH },
      thickness: 0.7,
      color: C.border,
    });

    let descY = y - 14.5;
    for (const ln of titleLines) {
      page.drawText(ln, {
        x: MARGIN + 12,
        y: descY,
        size: 8.5,
        font: fontBold,
        color: C.ink900,
      });
      descY -= 11;
    }
    if (subLines.length > 0) {
      descY -= 1;
      for (const ln of subLines) {
        page.drawText(ln, {
          x: MARGIN + 12,
          y: descY,
          size: 7.3,
          font: fontRegular,
          color: C.ink500,
        });
        descY -= 9.5;
      }
    }

    let qtyY = y - 15;
    for (const ln of qtyLines) {
      page.drawText(ln, {
        x: colQtyX,
        y: qtyY,
        size: 8.1,
        font: fontRegular,
        color: C.ink700,
      });
      qtyY -= 10.5;
    }

    drawRightText(
      page,
      formatIdr(row.amount),
      RIGHT_X - 12,
      y - 15,
      row.amount > 0 ? fontBold : fontRegular,
      8.7,
      row.amount > 0 ? C.ink900 : C.ink500
    );

    y -= rowH;
  });

  y -= 14;

  // =========================================================================
  // 5. PAYMENT DETAILS (LEFT) & EMPHASIZED TOTAL PAYMENT SUMMARY (RIGHT)
  // =========================================================================
  const payBoxW = CONTENT_W * 0.54;
  const totalBoxW = CONTENT_W - payBoxW - colGap;
  const totalBoxX = MARGIN + payBoxW + colGap;

  const payRows: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: 'Status', value: 'LUNAS (PAID - Terverifikasi)', accent: true },
    { label: 'Metode Bayar', value: data.paymentMethod || 'ArtoPay Digital Payment' },
    { label: 'Sistem Gateway', value: formatPaymentProviderLabel(data.paymentProvider) },
    {
      label: 'No. Referensi',
      value: data.providerTransactionId || data.paymentReference || data.bookingNumber,
    },
    { label: 'Waktu Bayar', value: formatWibDateTime(data.paidAt) },
  ];

  const payValOffsetX = 86;
  const payValMaxW = payBoxW - payValOffsetX - 14;
  const payRowLayouts = payRows.map((r) => ({
    ...r,
    lines: wrapText(r.value, fontBold, 7.9, payValMaxW),
  }));

  let payMeasuredH = 34;
  for (const r of payRowLayouts) {
    payMeasuredH += Math.max(1, r.lines.length) * 10.5 + 5.5;
  }
  payMeasuredH += 8;

  const summaryBlockH = Math.max(payMeasuredH, 128);
  ensureSpace(summaryBlockH + 16);

  // Left Panel: Payment Verification Details
  page.drawRectangle({
    x: MARGIN,
    y: y - summaryBlockH,
    width: payBoxW,
    height: summaryBlockH,
    color: C.surface,
    borderColor: C.border,
    borderWidth: 0.85,
  });
  // Crisp emerald left accent stripe
  page.drawRectangle({
    x: MARGIN,
    y: y - summaryBlockH,
    width: 3.5,
    height: summaryBlockH,
    color: C.brandEmerald,
  });

  page.drawText('INFORMASI PEMBAYARAN', {
    x: MARGIN + 14,
    y: y - 18,
    size: 7.8,
    font: fontBold,
    color: C.brandPrimary,
  });
  page.drawLine({
    start: { x: MARGIN + 14, y: y - 24 },
    end: { x: MARGIN + payBoxW - 12, y: y - 24 },
    thickness: 0.6,
    color: C.border,
  });

  let py = y - 38;
  for (const r of payRowLayouts) {
    page.drawText(r.label, {
      x: MARGIN + 14,
      y: py,
      size: 7.6,
      font: fontRegular,
      color: C.ink500,
    });
    r.lines.forEach((ln, li) => {
      page.drawText(ln, {
        x: MARGIN + payValOffsetX,
        y: py - li * 10.5,
        size: 7.9,
        font: fontBold,
        color: r.accent ? C.brandEmerald : C.ink900,
      });
    });
    py -= Math.max(1, r.lines.length) * 10.5 + 5.5;
  }

  // Right Panel: Totals Breakdown & High-Emphasis Grand Total Box
  page.drawRectangle({
    x: totalBoxX,
    y: y - summaryBlockH,
    width: totalBoxW,
    height: summaryBlockH,
    color: C.white,
    borderColor: C.border,
    borderWidth: 0.85,
  });

  let ty = y - 20;
  page.drawText('Subtotal Layanan', {
    x: totalBoxX + 12,
    y: ty,
    size: 8.2,
    font: fontRegular,
    color: C.ink700,
  });
  drawRightText(page, formatIdr(data.totalAmount), RIGHT_X - 12, ty, fontBold, 8.8, C.ink900);

  ty -= 18;
  page.drawText('Biaya Administrasi', {
    x: totalBoxX + 12,
    y: ty,
    size: 8.2,
    font: fontRegular,
    color: C.ink700,
  });
  drawRightText(page, 'Rp 0', RIGHT_X - 12, ty, fontRegular, 8.6, C.ink700);

  ty -= 12;
  page.drawLine({
    start: { x: totalBoxX + 12, y: ty },
    end: { x: RIGHT_X - 12, y: ty },
    thickness: 0.7,
    color: C.border,
  });

  // High-Contrast Emphasized Total Payment Banner
  const totalBannerH = 40;
  const totalBannerY = ty - totalBannerH - 7;
  page.drawRectangle({
    x: totalBoxX + 10,
    y: totalBannerY,
    width: totalBoxW - 20,
    height: totalBannerH,
    color: C.brandPrimary,
  });
  // Thin lime accent on left edge of total banner
  page.drawRectangle({
    x: totalBoxX + 10,
    y: totalBannerY,
    width: 3,
    height: totalBannerH,
    color: C.brandLime,
  });

  page.drawText('TOTAL PEMBAYARAN', {
    x: totalBoxX + 20,
    y: totalBannerY + 26,
    size: 7.1,
    font: fontBold,
    color: rgb(0.80, 0.88, 0.89),
  });
  drawRightText(
    page,
    formatIdr(data.paidAmount),
    RIGHT_X - 18,
    totalBannerY + 10,
    fontBold,
    13.5,
    C.white
  );

  // Remaining balance line cleanly aligned near bottom of right card
  const sisaY = totalBannerY - 15;
  page.drawText('Sisa Tagihan', {
    x: totalBoxX + 12,
    y: sisaY,
    size: 8,
    font: fontRegular,
    color: C.ink500,
  });
  drawRightText(page, 'Rp 0 (Lunas)', RIGHT_X - 12, sisaY, fontBold, 8.6, C.brandEmerald);

  y -= summaryBlockH + 14;

  // =========================================================================
  // 6. OFFICIAL CORPORATE FOOTER ON EVERY PAGE (WITH PAGE NUMBERS IF > 1)
  // =========================================================================
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    const footerRuleY = 74;
    p.drawLine({
      start: { x: MARGIN, y: footerRuleY },
      end: { x: RIGHT_X, y: footerRuleY },
      thickness: 0.8,
      color: C.borderStrong,
    });

    p.drawText(
      `Terima kasih telah menggunakan layanan ${COMPANY_INFO.brandName} (${COMPANY_INFO.legalName}).`,
      {
        x: MARGIN,
        y: footerRuleY - 15,
        size: 8.2,
        font: fontBold,
        color: C.brandPrimary,
      }
    );

    const legalNote =
      'Dokumen ini diterbitkan secara elektronik berdasarkan pembayaran terverifikasi ArtoPay dan sah sebagai bukti transaksi resmi tanpa tanda tangan basah.';
    const legalLines = wrapText(legalNote, fontRegular, 7.1, CONTENT_W);
    legalLines.slice(0, 2).forEach((ln, li) => {
      p.drawText(ln, {
        x: MARGIN,
        y: footerRuleY - 27 - li * 9.5,
        size: 7.1,
        font: fontRegular,
        color: C.ink500,
      });
    });

    const contactLine = `${COMPANY_INFO.legalName}  |  ${COMPANY_INFO.area}  |  WhatsApp CS: ${COMPANY_INFO.phone}  |  Email: ${COMPANY_INFO.email}`;
    p.drawText(contactLine, {
      x: MARGIN,
      y: 24,
      size: 7.1,
      font: fontRegular,
      color: C.ink500,
    });

    if (totalPages > 1) {
      drawRightText(
        p,
        `Halaman ${idx + 1} dari ${totalPages}`,
        RIGHT_X,
        24,
        fontBold,
        7.2,
        C.ink500
      );
    }
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
