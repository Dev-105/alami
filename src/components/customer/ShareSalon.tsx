'use client';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { usePrefs } from '@/components/Providers';
import { Button, Modal } from '@/components/ui';
import { Ico } from '@/components/Icon';

/** Salon QR for a friend, opened on top of the active ticket (which stays where it is). */
export function ShareSalon({ name, slug }: { name: string; slug: string }) {
  const { t, toast } = usePrefs();
  const [open, setOpen] = useState(false);
  const base = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '');
  const url = `${base.replace(/\/$/, '')}/salon/${slug}`;

  async function send() {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: name, url }).catch(() => {}); // closed by the user = not an error
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(t('shareCopied'));
    } catch {
      toast(url, 'info');
    }
  }

  return (
    <>
      <Button size="lg" variant="soft" className="w-full" onClick={() => setOpen(true)}>
        <Ico name="qr" size={20} /> {t('shareSalon')}
      </Button>
      <Modal centered open={open} onClose={() => setOpen(false)} title={name}>
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="rounded-3xl bg-white p-4 shadow-xl">
            <QRCodeSVG value={url} size={240} />
          </div>
          <p className="text-base font-bold">{t('shareSalonHint')}</p>
          <Button size="lg" className="w-full" onClick={send}>
            <Ico name="share" /> {t('shareSend')}
          </Button>
        </div>
      </Modal>
    </>
  );
}
