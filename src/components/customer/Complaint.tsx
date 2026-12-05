'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Field, Modal, Textarea } from '@/components/ui';
import { Ico } from '@/components/Icon';
import { apiPost } from '@/lib/api';
import { cx } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { fmtTime } from '@/lib/time';

/**
 * Three clear faces instead of stars: unhappy / so-so / happy.
 * Stored on the usual 1–5 scale (1, 3, 5) so the owner's averages keep working.
 */
export const SATISFACTION = [
  { value: 1, face: '😞', key: 'satisfactionBad', tone: 'satisfaction-bad' },
  { value: 3, face: '😐', key: 'satisfactionOk', tone: 'satisfaction-ok' },
  { value: 5, face: '😄', key: 'satisfactionGood', tone: 'satisfaction-good' },
] as const;

export function SatisfactionPicker({ value, onChange }: { value: number | null; onChange: (v: number) => void }) {
  const { t } = usePrefs();
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup">
      {SATISFACTION.map((s) => {
        const on = value === s.value;
        return (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(s.value)}
            className={cx('satisfaction-btn btn3d flex flex-col items-center gap-1 rounded-2xl p-3 font-black', s.tone, on ? 'satisfaction-on' : 'btn3d-soft')}
          >
            <span className="text-4xl leading-none">{s.face}</span>
            <span className="text-xs">{t(s.key)}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Complaint ("réclamation") about the barber – opens 10 minutes before the turn and stays
 * available during and after the service. Description + a rating that targets the barber;
 * the owner sees it in the barbers section.
 */
export function ComplaintButton({
  code,
  barberName,
  opensAt,
  sent,
  status,
  onSent,
  disabled,
}: {
  code: string;
  barberName: string;
  /** ms – null = available now */
  opensAt: number | null;
  sent: boolean;
  /** review = received, owner has not handled it yet · resolved = handled */
  status?: 'review' | 'resolved' | null;
  onSent: () => void;
  disabled?: boolean;
}) {
  const { t, toast, errText } = usePrefs();
  const now = useNow(15_000);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [justSent, setJustSent] = useState(false);

  // one complaint per turn: once sent the button is gone for good
  if (sent || justSent)
    return status === 'resolved' ? (
      <Badge tone="green">
        <Ico name="check" size={11} /> {t('complaintResolvedCustomer')}
      </Badge>
    ) : (
      <Badge tone="amber">
        <Ico name="hourglass" size={11} /> {t('complaintReceived')} · {t('complaintInReview')}
      </Badge>
    );
  if (opensAt != null && now < opensAt)
    return (
      <span className="text-xs text-zinc-500">
        <Ico name="warning" size={11} /> {t('complaintOpensAt', { t: fmtTime(opensAt) })}
      </span>
    );

  return (
    <>
      <Button variant="soft" onClick={() => setOpen(true)} disabled={disabled}>
        <Ico name="warning" /> {t('complaint')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('complaintTitle', { n: barberName })}>
        <div className="space-y-3">
          <p className="text-xs text-zinc-500">{t('complaintHint')}</p>
          <SatisfactionPicker value={rating} onChange={setRating} />
          <Field label={t('complaintWhat')}>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={4} />
          </Field>
          <Button
            className="w-full"
            disabled={!rating || text.trim().length < 3}
            onClick={async () => {
              try {
                await apiPost(`/api/public/tickets/${code}`, { action: 'complaint', rating, description: text.trim() });
                toast(`${t('complaintReceived')} · ${t('complaintInReview')}`);
                setJustSent(true);
                setOpen(false);
                onSent();
                return true;
              } catch (e) {
                toast(errText(e), 'err');
                return null;
              }
            }}
          >
            <Ico name="check" /> {t('send')}
          </Button>
        </div>
      </Modal>
    </>
  );
}
