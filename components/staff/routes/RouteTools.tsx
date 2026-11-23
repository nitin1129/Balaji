'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CopyIcon, FareIcon, InfoIcon, RouteIcon } from '@/components/icons';
import { copyReversedFaresAction, createReturnRouteAction, duplicateRouteAction, type MadeRouteResult } from '@/lib/server/route-actions';
import Button from '../Button';
import { toast } from '../Toast';
import { confirmLeave } from '../formGuard';

/* What a route page offers besides its stops: make the way back (the stops reversed, the times
   mirrored), or a copy to turn into another route (a new destination, other drop points). Either
   opens the new route straight away. Under the header, a note when the route has no fares yet, with
   the fares of its reverse to copy across when there is one. */

const OFFLINE = 'Not done. Check the connection and try again.';

async function call<T>(run: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return (await run()) ?? { ok: false, error: OFFLINE };
  } catch {
    return { ok: false, error: OFFLINE };
  }
}

export function RouteMakeButtons({ routeId, canReverse }: { routeId: number; canReverse: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<'return' | 'copy' | null>(null);

  async function make(kind: 'return' | 'copy') {
    if (pending || !confirmLeave()) return;
    setPending(kind);
    const result: MadeRouteResult = await call(() => (kind === 'return' ? createReturnRouteAction(routeId) : duplicateRouteAction(routeId)));
    if (!result.ok) {
      setPending(null);
      toast(result.error, 'error');
      return;
    }
    toast(kind === 'return' ? `${result.name} added` : `${result.name} added. Change it and save.`);
    router.push(`/admin/routes/${result.id}?made=${kind}&from=${routeId}`);
  }

  return (
    <>
      <Button icon={CopyIcon} onClick={() => make('copy')} loading={pending === 'copy'} disabled={pending !== null}>
        Duplicate
      </Button>
      {canReverse ? (
        <Button icon={RouteIcon} onClick={() => make('return')} loading={pending === 'return'} disabled={pending !== null}>
          Add return route
        </Button>
      ) : null}
    </>
  );
}

/** "No fares yet": with a reverse route that has fares, its fares can be copied across reversed. */
export function FaresNote({
  routeId,
  routeName,
  reverse,
}: {
  routeId: number;
  routeName: string;
  reverse: { id: number; name: string; fares: number } | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copy() {
    if (!reverse || pending) return;
    setPending(true);
    setError(null);
    const result = await call(() => copyReversedFaresAction(reverse.id, routeId));
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast(`${result.copied} ${result.copied === 1 ? 'fare' : 'fares'} copied to ${routeName}`);
    router.refresh();
  }

  return (
    <div className="st-callout st-callout--warning rt-fares-note" role="status">
      <InfoIcon />
      <p>
        <strong>No fares yet.</strong> Fares belong to pairs of stops, so a new route starts without them and can’t be sold until it has some.
        {reverse ? ` ${reverse.name} runs the same stops the other way and has ${reverse.fares} ${reverse.fares === 1 ? 'fare' : 'fares'}.` : null}
        {error ? <span className="rt-fares-note__error"> {error}</span> : null}
      </p>
      <span className="rt-fares-note__actions">
        {reverse ? (
          <Button icon={CopyIcon} onClick={copy} loading={pending}>
            {`Copy fares from ${reverse.name} reversed`}
          </Button>
        ) : null}
        <Button href={`/admin/fares?route=${routeId}`} icon={FareIcon} variant={reverse ? 'ghost' : 'secondary'}>
          Set fares
        </Button>
      </span>
    </div>
  );
}
