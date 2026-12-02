'use client';

/**
 * Burnt border for game-winner cards (.flame-card / .reward-card).
 *
 * A charred, uneven rim with glowing ember cracks drawn ONCE on a small canvas around the
 * card (and redrawn only when the card's size changes). No fire, no sparks, no animation
 * loop – zero ongoing CPU/GPU cost, so pages stay fast and comfortable.
 *
 * Cards are found automatically (MutationObserver, debounced), so every winner card on any
 * page gets the border without extra code at the call sites.
 */

const SELECTOR = '.flame-card, .reward-card';
const PAD = 8; // room around the card for the uneven rim

interface Rim {
  host: HTMLElement;
  canvas: HTMLCanvasElement;
  ro: ResizeObserver;
  w: number;
  h: number;
}

const rims = new Map<HTMLElement, Rim>();

/** smooth 1-D noise in [0,1] (deterministic → the rim keeps the same shape on redraw) */
function noise(x: number): number {
  return 0.5 + 0.25 * Math.sin(x * 1.7 + 1.3) + 0.15 * Math.sin(x * 0.63 + 4.1) + 0.1 * Math.sin(x * 3.1 + 0.7);
}

/** points along the rounded card edge, pushed in/out → a burnt, uneven rim */
function jaggedRim(x0: number, y0: number, x1: number, y1: number, radius: number): [number, number][] {
  const pts: [number, number][] = [];
  const r = Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2);
  const seg = (ax: number, ay: number, bx: number, by: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 5));
    for (let i = 0; i < n; i++) pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
  };
  const arc = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i < 6; i++) {
      const a = a0 + (i / 6) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  seg(x0 + r, y0, x1 - r, y0);
  arc(x1 - r, y0 + r, -Math.PI / 2);
  seg(x1, y0 + r, x1, y1 - r);
  arc(x1 - r, y1 - r, 0);
  seg(x1 - r, y1, x0 + r, y1);
  arc(x0 + r, y1 - r, Math.PI / 2);
  seg(x0, y1 - r, x0, y0 + r);
  arc(x0 + r, y0 + r, Math.PI);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return pts.map(([x, y], i) => {
    const nx = x - cx;
    const ny = y - cy;
    const l = Math.hypot(nx, ny) || 1;
    const d = (noise(i * 0.42) - 0.5) * 6 + (noise(i * 1.7 + 5) - 0.5) * 3 + (noise(i * 4.3 + 2) - 0.5) * 2 + 1;
    return [x + (nx / l) * d, y + (ny / l) * d];
  });
}

function draw(rim: Rim) {
  const rect = rim.host.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const w = Math.ceil(rect.width + PAD * 2);
  const h = Math.ceil(rect.height + PAD * 2);
  if (w === rim.w && h === rim.h) return; // same size → nothing to redraw
  rim.w = w;
  rim.h = h;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = rim.canvas;
  // safety: the canvas must never take part in the card's layout (that would feed a resize loop)
  c.style.position = 'absolute';
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const radius = parseFloat(getComputedStyle(rim.host).borderTopLeftRadius) || 14;
  const pts = jaggedRim(PAD, PAD, PAD + rect.width, PAD + rect.height, radius);
  const path = new Path2D();
  pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();

  ctx.lineJoin = 'round';
  // warm outer heat glow (soft, static)
  ctx.shadowColor = 'rgba(234, 88, 12, 0.55)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = 'rgba(14, 7, 3, 0.97)';
  ctx.lineWidth = 11;
  ctx.stroke(path);
  ctx.shadowBlur = 0;
  // charred layers
  ctx.strokeStyle = 'rgba(46, 18, 7, 0.95)';
  ctx.lineWidth = 6;
  ctx.stroke(path);
  // glowing ember line
  ctx.globalCompositeOperation = 'lighter';
  ctx.shadowColor = 'rgba(255, 120, 30, 0.9)';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = 'rgba(255, 128, 36, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.stroke(path);
  // brighter ember cracks here and there
  ctx.shadowBlur = 6;
  ctx.lineWidth = 2.4;
  for (let i = 0; i < pts.length - 1; i++) {
    const v = noise(i * 0.37 + 11);
    if (v < 0.62) continue;
    ctx.strokeStyle = `rgba(255, ${170 + ((v - 0.62) * 250) | 0}, 70, ${Math.min(1, (v - 0.6) * 2.6)})`;
    ctx.beginPath();
    ctx.moveTo(pts[i][0], pts[i][1]);
    ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = 'source-over';
}

function attach(host: HTMLElement) {
  if (rims.has(host)) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'flame-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.left = `${-PAD}px`;
  canvas.style.top = `${-PAD}px`;
  host.prepend(canvas);
  const rim: Rim = { host, canvas, w: 0, h: 0, ro: new ResizeObserver(() => draw(rim)) };
  rims.set(host, rim);
  host.classList.add('has-flames');
  draw(rim);
  rim.ro.observe(host);
}

function detach(host: HTMLElement) {
  const rim = rims.get(host);
  if (!rim) return;
  rim.ro.disconnect();
  rim.canvas.remove();
  host.classList.remove('has-flames');
  rims.delete(host);
}

function scan() {
  document.querySelectorAll<HTMLElement>(SELECTOR).forEach(attach);
  for (const host of [...rims.keys()]) if (!host.isConnected || !host.matches(SELECTOR)) detach(host);
}

let started = false;

/** Start once (client only). Returns a cleanup. */
export function startFlames(): () => void {
  if (started || typeof window === 'undefined') return () => {};
  started = true;
  let pending = 0;
  const mo = new MutationObserver(() => {
    if (pending) return;
    pending = window.setTimeout(() => {
      pending = 0;
      scan();
    }, 150);
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  scan();
  return () => {
    mo.disconnect();
    for (const h of [...rims.keys()]) detach(h);
    started = false;
  };
}
