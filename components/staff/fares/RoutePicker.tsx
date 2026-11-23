'use client';

import { useRouter } from 'next/navigation';
import { confirmLeave } from '../formGuard';

/* Which route's fares the grid shows. Picking one opens it (?route=id); without script the
   Show button does the same. Unsaved changes on the grid ask first, like every staff form. */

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
            // unsaved fares on the grid: ask first, as every in-app link does
            if (!confirmLeave()) {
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
