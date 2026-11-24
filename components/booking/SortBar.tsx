'use client';

import { SORTS, type SortKey } from '@/lib/domain/search-filters';

/**
 * Sort the bus list: Earliest, Cheapest, Most seats, Fastest. A row of radio buttons drawn as a
 * segmented bar (arrow keys move between them, as with any radio group).
 */
export default function SortBar({ value, onChange, idPrefix, variant = 'bar' }: { value: SortKey; onChange: (key: SortKey) => void; idPrefix: string; variant?: 'bar' | 'list' }) {
  return (
    <fieldset className={`bk-sort bk-sort--${variant}`}>
      <legend className={variant === 'bar' ? 'sr-only' : 'bk-fg__title'}>Sort by</legend>
      <div className="bk-sort__opts">
        {SORTS.map((s) => (
          <label key={s.key} className="bk-sort__opt" htmlFor={`${idPrefix}-${s.key}`}>
            <input
              className="bk-sort__radio"
              id={`${idPrefix}-${s.key}`}
              type="radio"
              name={`${idPrefix}-sort`}
              value={s.key}
              checked={value === s.key}
              onChange={() => onChange(s.key)}
            />
            <span>{s.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
