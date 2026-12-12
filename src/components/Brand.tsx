import { cx } from '@/lib/format';

/**
 * The shop's logo on the page's own background: dark lines in light mode, white lines in dark
 * mode. The file is chosen in CSS (.brand-*), so it follows the theme before the first paint
 * and only the version in use is downloaded.
 */
export function BrandLogo({ className, onClick }: { className?: string; onClick?: () => void }) {
  return <div role="img" aria-label="Salon Alami" className={cx('brand-logo select-none', className)} onClick={onClick} style={{ WebkitTapHighlightColor: 'transparent' }} />;
}

/** Small version for the header: the moustache in its circle. */
export function BrandMark({ className }: { className?: string }) {
  return <span aria-hidden className={cx('brand-mark', className)} />;
}
