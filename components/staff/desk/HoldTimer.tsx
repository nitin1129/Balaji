'use client';

import { useEffect, useRef, useState } from 'react';
import { ClockIcon } from '@/components/icons';
import { formatIstTime } from '@/lib/format';

/* How long a hold has left, counting down each second: "14:32 left". Amber from 5 minutes, and once
   it runs out it says so. Screen readers hear it twice at most (at 5 minutes, and when it runs out),
   never every second. No animation: the numbers changing are the feedback. */

const WARN_MS = 5 * 60_000;

function left(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export default function HoldTimer({ expiresAt, onExpire }: { expiresAt: Date | string; onExpire?: () => void }) {
  const end = new Date(expiresAt).getTime();
  // null until mounted: the server's clock and the browser's never render the same second
  const [now, setNow] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const warned = useRef(false);
  const done = useRef(false);
  const remaining = now === null ? Infinity : end - now;
  const over = remaining <= 0;
  const warn = !over && remaining <= WARN_MS;

  useEffect(() => {
    if (over) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [over]);

  useEffect(() => {
    if (warn && !warned.current) {
      warned.current = true;
      setSaid('5 minutes left on this hold.');
    }
    if (over && !done.current) {
      done.current = true;
      setSaid('The hold has run out. Payment can still be taken while the seats are free.');
      onExpire?.();
    }
  }, [warn, over, onExpire]);

  return (
    <div className="dk-timer" data-tone={over ? 'over' : warn ? 'warn' : 'ok'}>
      <ClockIcon />
      {over ? (
        <span className="dk-timer__text">Hold ran out at {formatIstTime(new Date(end))}</span>
      ) : (
        <span className="dk-timer__text">
          {now === null ? null : (
            <>
              <span className="dk-timer__left">{left(remaining)}</span> left,{' '}
            </>
          )}
          on hold until {formatIstTime(new Date(end))}
        </span>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </div>
  );
}
