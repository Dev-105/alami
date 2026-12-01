'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Modal } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { cx } from '@/lib/format';
import { enterWorkMode, forgetBarber, rememberedBarber } from '@/lib/workMode';
import type { AdminData } from './shared';

/**
 * Header button (next to Settings): the owner switches to the barber work view.
 * First time (or when the remembered barber no longer exists) → pick "which barber am I";
 * the choice is remembered on this device so later taps open that work view directly.
 */
export function WorkModeButton({ data }: { data: AdminData | null }) {
  const { t, toast, errText } = usePrefs();
  const router = useRouter();
  const [pickOpen, setPickOpen] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);

  useEffect(() => setRemembered(rememberedBarber()), []);
  // "Change barber" from the work view lands here with ?pickBarber=1
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('pickBarber') === '1') {
      setPickOpen(true);
      window.history.replaceState(null, '', '/admin' + window.location.hash);
    }
  }, []);

  const barbers = data?.barbers.filter((b) => b.is_active) ?? [];
  const current = barbers.find((b) => b.id === remembered);

  async function go(barberId: string) {
    try {
      await enterWorkMode(barberId);
      setRemembered(barberId);
      router.push('/barber');
      return true;
    } catch (e) {
      toast(errText(e), 'err');
      return null;
    }
  }

  return (
    <>
      <ActionButton
        onClick={() => (current ? go(current.id) : (setPickOpen(true), true))}
        disabled={!data}
        title={current ? `${t('workMode')} · ${current.display_name}` : t('workMode')}
        aria-label={t('workMode')}
        className="btn3d btn3d-soft inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-black"
      >
        <Ico name="work" size={16} />
        <span className="hidden max-w-24 truncate sm:inline">{current ? current.display_name : t('workMode')}</span>
      </ActionButton>
      {current && (
        <button
          onClick={() => setPickOpen(true)}
          title={t('changeBarber')}
          aria-label={t('changeBarber')}
          className="btn3d btn3d-soft -ms-1 flex h-9 w-7 items-center justify-center rounded-xl"
        >
          <Ico name="chevron" size={13} />
        </button>
      )}

      <Modal centered open={pickOpen} onClose={() => setPickOpen(false)} title={<><Ico name="work" /> {t('pickBarberTitle')}</>}>
        <p className="mb-3 text-sm text-zinc-500">{t('pickBarberHint')}</p>
        <div className="space-y-3">
          {data?.branches
            .filter((br) => barbers.some((b) => b.branch_id === br.id))
            .map((br) => (
              <div key={br.id}>
                <div className="mb-1.5 text-xs font-bold text-zinc-500">{br.name}</div>
                <div className="grid grid-cols-2 gap-2">
                  {barbers
                    .filter((b) => b.branch_id === br.id)
                    .map((b) => (
                      <ActionButton
                        key={b.id}
                        onClick={() => go(b.id)}
                        className={cx(
                          'btn3d flex items-center gap-2 rounded-2xl p-2.5 text-start text-sm font-black',
                          b.id === remembered ? 'btn3d-primary' : 'btn3d-soft',
                        )}
                      >
                        <Icon3D name="barber" size="sm" />
                        <span className="min-w-0 flex-1 truncate">{b.display_name}</span>
                        <span className="num text-xs opacity-70">#{b.chair_number}</span>
                      </ActionButton>
                    ))}
                </div>
              </div>
            ))}
          {barbers.length === 0 && <p className="text-center text-sm text-zinc-500">—</p>}
        </div>
        {remembered && (
          <button
            onClick={() => {
              forgetBarber();
              setRemembered(null);
            }}
            className="mt-4 w-full text-center text-xs font-bold text-zinc-500 underline"
          >
            {t('forgetBarber')}
          </button>
        )}
      </Modal>
    </>
  );
}
