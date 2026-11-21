import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react';
import type { Icon } from '@/components/icons';

/* The one button of the staff screens. Variants: primary (the page's main action, red, one per
   view), secondary (outlined), ghost (quiet, for toolbars), danger (destructive). Sizes sm / md.
   With `href` it is a link that looks like a button. `loading` keeps the width, shows a small
   spinner, disables it and tells assistive tech it is busy. */

type Common = {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  icon?: Icon;
  /** Put the icon after the label (e.g. an arrow). */
  iconEnd?: boolean;
  loading?: boolean;
  className?: string;
  children?: React.ReactNode;
};

type AsButton = Common & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type AsLink = Common & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

export function buttonClass({ variant = 'secondary', size = 'md', className = '' }: Pick<Common, 'variant' | 'size' | 'className'>) {
  return `st-btn st-btn--${variant} st-btn--${size} ${className}`.trim();
}

export default function Button(props: AsButton | AsLink) {
  const { variant, size, icon: IconEl, iconEnd, loading = false, className, children, ...rest } = props;
  const cls = buttonClass({ variant, size, className });
  const inner = (
    <>
      {loading ? <span className="st-btn__spinner" aria-hidden="true" /> : IconEl && !iconEnd ? <IconEl /> : null}
      {children !== undefined ? <span className="st-btn__label">{children}</span> : null}
      {!loading && IconEl && iconEnd ? <IconEl /> : null}
    </>
  );

  if ('href' in rest && typeof rest.href === 'string') {
    const linkProps = rest as AnchorHTMLAttributes<HTMLAnchorElement>;
    return (
      <a {...linkProps} className={cls} aria-busy={loading || undefined}>
        {inner}
      </a>
    );
  }

  const { type = 'button', disabled, ...buttonProps } = rest as ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button {...buttonProps} type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined}>
      {inner}
    </button>
  );
}
