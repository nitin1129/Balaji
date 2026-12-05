'use client';

import { buttonClass } from './Button';

/** Opens the browser's print dialog (the page's own print styles decide what goes on paper). */
export default function PrintButton({ label = 'Print' }: { label?: string }) {
  return (
    <button type="button" className={buttonClass({ variant: 'primary' })} onClick={() => window.print()}>
      <span className="st-btn__label">{label}</span>
    </button>
  );
}
