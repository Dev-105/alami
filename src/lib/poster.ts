'use client';
import type { Lang } from '@/config/alami.config';

/**
 * A4 promotional poster ("طومبليت الإشهار A4") for a salon, drawn on a canvas at
 * 300 DPI (2480×3508 px). A canvas is used (not a PDF text layer) so Arabic is shaped
 * correctly by the browser; the same canvas is the on-screen preview and the PDF page.
 */

export const A4_PX = { w: 2480, h: 3508 } as const; // 210 × 297 mm @ 300 dpi

export interface PosterInfo {
  name: string;
  address?: string | null;
  hours?: string | null; // e.g. "09:00 → 22:00"
  url: string; // what the QR opens: <site>/salon/<slug>
  lang: Lang;
}

const FONT = '"Segoe UI", Tahoma, "Noto Sans Arabic", "Noto Naskh Arabic", "Geeza Pro", Arial, sans-serif';
const C = {
  ink: '#18181b',
  night: '#09090b',
  amber: '#f59e0b',
  amberLight: '#fde68a',
  amberDark: '#b45309',
  muted: '#52525b',
  paper: '#ffffff',
  soft: '#fef3c7',
};

const TEXT: Record<Lang, Record<string, string>> = {
  darja: {
    headline: 'ما بقاش خاصك تسنى فالصالون!',
    sub: 'شد النوبة ديالك من التليفون فثواني',
    scan: 'سكاني الكود',
    s1: 'سكاني الكود',
    s2: 'ختار الحلاق و الخدمة',
    s3: 'جي فالوقت ديالك',
    hours: 'الوقت',
  },
  ar: {
    headline: 'لا داعي للانتظار في الصالون!',
    sub: 'احجز دورك من هاتفك في ثوانٍ',
    scan: 'امسح الرمز',
    s1: 'امسح الرمز',
    s2: 'اختر الحلاق والخدمة',
    s3: 'تعال في موعدك',
    hours: 'ساعات العمل',
  },
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Write centred text, shrinking the font until it fits `maxW`. */
function fitText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, maxW: number, size: number, weight = 800, color = C.ink, dir: CanvasDirection = 'rtl') {
  let s = size;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  do {
    ctx.font = `${weight} ${s}px ${FONT}`;
    if (ctx.measureText(text).width <= maxW) break;
    s -= 4;
  } while (s > 24);
  ctx.fillText(text, cx, y);
  return s;
}

export async function renderPoster(canvas: HTMLCanvasElement, info: PosterInfo) {
  const { w: W, h: H } = A4_PX;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const t = TEXT[info.lang];
  const cx = W / 2;
  const [logo, QRCode] = await Promise.all([loadImage('/icons/icon-512.png'), import('qrcode')]);

  // ---------- paper
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);

  // ---------- header band (dark, amber glow)
  const HEADER = 1060;
  let g = ctx.createLinearGradient(0, 0, W, HEADER);
  g.addColorStop(0, '#27272a');
  g.addColorStop(1, C.night);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HEADER);
  const glow = ctx.createRadialGradient(W * 0.85, 0, 50, W * 0.85, 0, 1500);
  glow.addColorStop(0, 'rgba(245,158,11,0.35)');
  glow.addColorStop(1, 'rgba(245,158,11,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, HEADER);

  // barber-pole stripe along the bottom of the header
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, HEADER - 46, W, 46);
  ctx.clip();
  for (let x = -100; x < W + 100; x += 120) {
    ctx.fillStyle = C.amber;
    ctx.beginPath();
    ctx.moveTo(x, HEADER);
    ctx.lineTo(x + 46, HEADER - 46);
    ctx.lineTo(x + 92, HEADER - 46);
    ctx.lineTo(x + 46, HEADER);
    ctx.fill();
  }
  ctx.restore();

  // 3D logo tile
  const TILE = 340;
  const tx = cx - TILE / 2;
  const ty = 120;
  ctx.save();
  ctx.shadowColor = 'rgba(217,119,6,0.6)';
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 26;
  g = ctx.createLinearGradient(tx, ty, tx + TILE, ty + TILE);
  g.addColorStop(0, C.amberLight);
  g.addColorStop(1, '#d97706');
  ctx.fillStyle = g;
  roundRect(ctx, tx, ty, TILE, TILE, 84);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, tx + 14, ty + 12, TILE - 28, TILE / 2 - 12, 70);
  ctx.clip();
  g = ctx.createLinearGradient(0, ty, 0, ty + TILE / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(tx, ty, TILE, TILE / 2);
  ctx.restore();
  ctx.drawImage(logo, tx + 60, ty + 60, TILE - 120, TILE - 120);

  // brand
  fitText(ctx, 'النوبة', cx, 760, W - 400, 270, 800, '#fafafa');
  ctx.save();
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '28px';
  fitText(ctx, 'ALAMI', cx, 900, W - 400, 96, 800, C.amber, 'ltr');
  ctx.restore();

  // ---------- salon + message
  fitText(ctx, info.name, cx, 1290, W - 300, 170, 800, C.ink);
  fitText(ctx, t.headline, cx, 1470, W - 300, 118, 800, C.amberDark);
  fitText(ctx, t.sub, cx, 1600, W - 360, 84, 700, C.muted);

  // ---------- QR frame
  const FRAME = 1180; // QR frame (leaves room for the 3 steps above the footer)
  const fx = cx - FRAME / 2;
  const fy = 1700;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  g = ctx.createLinearGradient(fx, fy, fx + FRAME, fy + FRAME);
  g.addColorStop(0, C.amberLight);
  g.addColorStop(1, C.amber);
  ctx.fillStyle = g;
  roundRect(ctx, fx, fy, FRAME, FRAME, 110);
  ctx.fill();
  ctx.restore();
  const INNER = FRAME - 100;
  const ix = cx - INNER / 2;
  const iy = fy + 55;
  ctx.fillStyle = C.paper;
  roundRect(ctx, ix, iy, INNER, INNER, 70);
  ctx.fill();

  // QR (high error correction → a small logo in the middle is safe)
  const QR = INNER - 110;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, info.url, { errorCorrectionLevel: 'H', margin: 0, width: QR, color: { dark: C.night, light: '#ffffff' } });
  const qx = cx - QR / 2;
  const qy = iy + 60;
  ctx.drawImage(qrCanvas, qx, qy, QR, QR);
  const BADGE = 180;
  ctx.fillStyle = C.paper;
  roundRect(ctx, cx - BADGE / 2 - 18, qy + QR / 2 - BADGE / 2 - 18, BADGE + 36, BADGE + 36, 50);
  ctx.fill();
  ctx.drawImage(logo, cx - BADGE / 2, qy + QR / 2 - BADGE / 2, BADGE, BADGE);

  // "scan" pill on the top edge of the frame
  ctx.font = `800 78px ${FONT}`;
  ctx.direction = 'rtl';
  const pillW = ctx.measureText(t.scan).width + 160;
  ctx.fillStyle = C.ink;
  roundRect(ctx, cx - pillW / 2, fy - 70, pillW, 140, 70);
  ctx.fill();
  fitText(ctx, t.scan, cx, fy + 26, pillW - 80, 78, 800, '#fafafa');

  // ---------- 3 steps
  const stepsY = fy + FRAME + 135; // number circles; labels sit 125 px below, all above the footer
  const steps = [t.s1, t.s2, t.s3];
  const colW = (W - 300) / 3;
  steps.forEach((label, i) => {
    // RTL reading order: step 1 on the right
    const colX = W - 150 - colW * i - colW / 2;
    ctx.fillStyle = C.amber;
    ctx.beginPath();
    ctx.arc(colX, stepsY, 62, 0, Math.PI * 2);
    ctx.fill();
    fitText(ctx, String(i + 1), colX, stepsY + 28, 110, 80, 800, C.night, 'ltr');
    fitText(ctx, label, colX, stepsY + 140, colW - 60, 60, 700, C.ink);
  });

  // ---------- footer band
  const FOOT = H - 250;
  ctx.fillStyle = C.ink;
  ctx.fillRect(0, FOOT, W, H - FOOT);
  ctx.fillStyle = C.amber;
  ctx.fillRect(0, FOOT, W, 14);
  const urlShort = info.url.replace(/^https?:\/\//, '');
  fitText(ctx, urlShort, cx, FOOT + 115, W - 300, 66, 800, '#fafafa', 'ltr');
  // hours wrapped in LTR isolates so "09:00 – 22:00" never flips inside the Arabic line
  const meta = [info.hours ? `${t.hours}: ⁦${info.hours}⁩` : '', info.address ?? ''].filter(Boolean).join('  ·  ');
  if (meta) fitText(ctx, meta, cx, FOOT + 200, W - 300, 52, 600, '#a1a1aa');
}

/** Download the rendered canvas as an exact A4 (210 × 297 mm) print-ready PDF. */
export async function downloadPosterPdf(canvas: HTMLCanvasElement, fileName: string, title: string) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title, subject: 'Alami · النوبة – A4 poster', creator: 'Alami · النوبة' });
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  pdf.save(fileName);
}
