'use client';
import { useEffect } from 'react';

let printed = false;

/**
 * One clean, styled console banner per page load (never per action / refresh, never any
 * user, ticket, wallet or session data) + the standard "don't paste code here" warning
 * that protects staff from self-XSS scams.
 */
export function ConsoleBrand() {
  useEffect(() => {
    if (printed || typeof window === 'undefined') return;
    printed = true;
    const tile =
      'background:linear-gradient(145deg,#fde68a,#d97706);color:#18181b;font:800 20px "Segoe UI",Tahoma,sans-serif;padding:8px 14px;border-radius:10px 0 0 10px;';
    const name =
      'background:#18181b;color:#fafafa;font:800 20px "Segoe UI",Tahoma,sans-serif;padding:8px 14px;border-radius:0 10px 10px 0;';
    const sub = 'color:#a1a1aa;font:600 12px "Segoe UI",Tahoma,sans-serif;padding:6px 0;';
    const warnTitle = 'color:#dc2626;font:800 16px "Segoe UI",Tahoma,sans-serif;';
    const warn = 'color:#71717a;font:600 12px "Segoe UI",Tahoma,sans-serif;';
    /* eslint-disable no-console */
    console.log('%c✂ Alami%cالنوبة', tile, name);
    console.log('%cنظام الدور للحلاقة · Barbershop queue · File d’attente coiffeur', sub);
    console.log(
      '%c⚠ وقف! / Stop!%c\nما تلصق والو هنا إلا طلبو منك: هادشي يقدر يعطي الحساب ديالك لشي حد آخر.\nDo not paste anything here – it can give someone access to your account.',
      warnTitle,
      warn,
    );
    /* eslint-enable no-console */
  }, []);
  return null;
}
