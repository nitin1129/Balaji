'use client';

import { useRouter } from 'next/navigation';

/* Which route's fares the grid shows. Picking one opens it (?route=id); without script the
   Show button does the same. Unsaved changes on the grid are guarded by its own leave warning. */

export default function RoutePicker({ routes, current }: { routes: { id: number; label: string }[]; current: number }) {
  const router = useRouter();
  return (
    <form className="fr-picker" method="get" action="/admin/fares">
      <label className="st-field__label" htmlFor="fr-route">
        Route
      </label>
      <div className="fr-picker__row">
        <select
          id="fr-route"
          name="route"
          className="st-select"
          defaultValue={String(current)}
          onChange={(e) => {
            const go = `/admin/fares?route=${e.target.value}`;
            // the grid warns about unsaved changes with the browser's own prompt
            if (document.querySelector('[data-fares-dirty]') && !window.confirm('Leave without saving these fares?')) {
              e.target.value = String(current);
              return;
            }
            router.push(go);
          }}
        >
          {routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <noscript>
          <button type="submit" className="st-btn st-btn--secondary st-btn--md">
            Show
          </button>
        </noscript>
      </div>
    </form>
  );
}
