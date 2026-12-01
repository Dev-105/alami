export const dynamic = 'force-dynamic';

/**
 * Stateless .ics generator for "أضف في التقويم" (Apple Calendar / any calendar app).
 * Everything comes from the query (already shown to the customer on their ticket page);
 * nothing is read from or written to the database. Includes a VALARM reminder.
 */
const clip = (v: string | null, max: number) => (v ?? '').slice(0, max);

/** RFC 5545 text escaping + 75-octet line folding */
function esc(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const start = Number(sp.get('start'));
  let end = Number(sp.get('end'));
  if (!Number.isFinite(start) || start <= 0) return new Response('bad request', { status: 400 });
  if (!Number.isFinite(end) || end <= start) end = start + 30 * 60_000;
  const alarm = Math.min(24 * 60, Math.max(0, Math.round(Number(sp.get('alarm')) || 30)));
  const uid = clip(sp.get('uid'), 60).replace(/[^\w.-]/g, '') || String(start);
  const title = clip(sp.get('title'), 200);
  const details = clip(sp.get('details'), 1500);
  const location = clip(sp.get('location'), 300);
  const url = clip(sp.get('url'), 500);
  const safeUrl = /^https?:\/\//.test(url) ? url : '';

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Alami//Nouba//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}@alami-nouba`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(safeUrl ? `${details}\n\n${safeUrl}` : details)}`,
    ...(location ? [`LOCATION:${esc(location)}`] : []),
    ...(safeUrl ? [`URL:${safeUrl}`] : []),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(title)}`,
    `TRIGGER:-PT${alarm}M`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="alami-${uid}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}
