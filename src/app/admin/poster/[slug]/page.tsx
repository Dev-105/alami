'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Button, Card, Field, Select, Spinner } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { apiGet } from '@/lib/api';
import { downloadPosterPdf, renderPoster } from '@/lib/poster';
import type { Lang } from '@/config/alami.config';

interface BranchLite {
  slug: string;
  name: string;
  address: string | null;
  open_time: string;
  close_time: string;
}

/** Owner tool: A4 promotional poster for a salon with its QR code, exported as a print-ready PDF. */
export default function PosterPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { t, toast, errText } = usePrefs();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [branches, setBranches] = useState<BranchLite[] | null>(null);
  const [lang, setLang] = useState<Lang>('darja');
  const [rendered, setRendered] = useState(false);
  const [base, setBase] = useState('');

  // owner only
  useEffect(() => {
    apiGet<{ admin: boolean }>('/api/admin/login')
      .then((r) => !r.admin && router.replace(`/admin/login?next=/admin/poster/${slug}`))
      .catch(() => {});
  }, [router, slug]);

  useEffect(() => {
    // the QR must open the PUBLIC site, not localhost: prefer the configured production URL
    setBase((process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).replace(/\/+$/, ''));
    apiGet<{ branches: BranchLite[] }>('/api/public/branches')
      .then((r) => setBranches(r.branches))
      .catch((e) => toast(errText(e), 'err'));
  }, [toast, errText]);

  const branch = branches?.find((b) => b.slug === slug);
  const url = base ? `${base}/salon/${slug}` : '';
  const localOnly = /\/\/(localhost|127\.|192\.168\.|10\.)/.test(url);

  useEffect(() => {
    if (!branch || !url || !canvasRef.current) return;
    setRendered(false);
    renderPoster(canvasRef.current, {
      name: branch.name,
      address: branch.address,
      hours: `${branch.open_time.slice(0, 5)} – ${branch.close_time.slice(0, 5)}`,
      url,
      lang,
    })
      .then(() => setRendered(true))
      .catch(() => toast(t('error'), 'err'));
  }, [branch, url, lang, toast, t]);

  return (
    <>
      <TopBar title={t('posterTitle')}>
        <ActionButton
          onClick={() => (window.history.length > 1 ? router.back() : router.replace('/admin#branches'))}
          className="btn3d btn3d-soft inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
        >
          <Ico name="back" size={14} /> {t('backToBarbers')}
        </ActionButton>
      </TopBar>
      <main className="mx-auto max-w-5xl space-y-4 px-4 py-4">
        <div className="flex items-center gap-3">
          <Icon3D name="qr" tone="amber" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-black">{t('posterTitle')}</h1>
            <p className="text-xs text-zinc-500">{t('posterHint')}</p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          {/* Live preview = exactly the printed page */}
          <Card className="flex justify-center bg-zinc-100 p-3 dark:bg-zinc-800">
            <div className="relative w-full max-w-[560px]" style={{ aspectRatio: '210 / 297' }}>
              <canvas ref={canvasRef} className="h-full w-full rounded-md bg-white shadow-2xl" />
              {!rendered && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Spinner />
                </div>
              )}
            </div>
          </Card>

          <div className="space-y-4">
            <Card className="space-y-3">
              <Field label={t('branch')}>
                <Select value={slug} onChange={(e) => router.replace(`/admin/poster/${e.target.value}`)}>
                  {(branches ?? []).map((b) => (
                    <option key={b.slug} value={b.slug}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('language')}>
                <Select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
                  <option value="darja">{t('langDarja')}</option>
                  <option value="ar">{t('langAr')}</option>
                </Select>
              </Field>
              <div className="rounded-xl bg-zinc-100 p-2 text-[11px] dark:bg-zinc-800">
                <div className="font-bold text-zinc-500">{t('posterQrTarget')}</div>
                <div className="num truncate font-mono" dir="ltr" title={url}>
                  {url}
                </div>
              </div>
              {localOnly && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">⚠ {t('posterLocalWarn')}</p>}
            </Card>

            <Button
              size="lg"
              className="w-full"
              disabled={!rendered || !branch}
              onClick={async () => {
                if (!canvasRef.current || !branch) return null;
                await downloadPosterPdf(canvasRef.current, `Alami_Poster_${slug}.pdf`, `${branch.name} – Alami · النوبة`);
                return true;
              }}
            >
              <Ico name="download" /> {t('posterDownload')}
            </Button>
            <p className="text-center text-[11px] text-zinc-500">{t('posterPrintHint')}</p>
          </div>
        </div>
      </main>
    </>
  );
}
