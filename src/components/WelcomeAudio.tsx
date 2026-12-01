'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { cx } from '@/lib/format';

const SRC = '/audio/hi.mp3';

/**
 * Small welcome-audio button beside the salon name (customer view).
 * Tap = play /audio/hi.mp3 · tap again = stop + rewind. Stops by itself at the end,
 * when the page is hidden / left, and never breaks the UI if the file can't load.
 * The file is only fetched on the first tap (nothing preloaded for customers).
 */
export function WelcomeAudio() {
  const { t, toast } = usePrefs();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');

  const stop = useCallback(() => {
    const a = audio.current;
    if (a) {
      a.pause();
      try {
        a.currentTime = 0;
      } catch {}
    }
    setState('idle');
  }, []);

  // leaving the view / hiding the tab → silence
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && stop();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', stop);
      const a = audio.current;
      if (a) {
        a.pause();
        a.removeAttribute('src');
        a.load();
      }
      audio.current = null;
    };
  }, [stop]);

  async function toggle() {
    if (state !== 'idle') return stop();
    try {
      if (!audio.current) {
        const a = new Audio(SRC);
        a.preload = 'auto';
        a.onended = () => setState('idle');
        a.onerror = () => {
          setState('idle');
          toast(t('audioError'), 'err');
        };
        audio.current = a;
      }
      setState('loading');
      audio.current.currentTime = 0;
      await audio.current.play(); // user gesture → allowed by autoplay rules
      setState('playing');
    } catch {
      setState('idle'); // blocked / failed: stay quiet, UI intact
      if (audio.current?.error) toast(t('audioError'), 'err');
    }
  }

  const on = state !== 'idle';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? t('audioStop') : t('audioPlay')}
      title={on ? t('audioStop') : t('audioPlay')}
      className={cx(
        'btn3d relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition',
        on ? 'btn3d-primary' : 'btn3d-soft',
      )}
    >
      {on && <span className="absolute inset-0 animate-ping rounded-xl bg-brand-500/30" aria-hidden />}
      <Ico name={state === 'playing' ? 'stop' : on ? 'speaker' : 'mic'} size={18} className="relative" />
    </button>
  );
}
