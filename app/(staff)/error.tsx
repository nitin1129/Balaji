'use client';

import { useEffect } from 'react';
import Wordmark from '@/components/auth/Wordmark';

/**
 * Something failed while a staff page was made. The details stay in the server log; the person
 * gets Try again, and a way to their own start page (/login sends a signed-in person there).
 */
export default function StaffError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="auth-page">
      <title>Something went wrong · Bus Radio</title>
      <meta name="robots" content="noindex" />
      <header className="auth-page__top">
        <Wordmark tone="paper" />
      </header>
      <main className="auth-page__main">
        <section className="auth-stop" aria-labelledby="staff-error-title">
          <h1 className="auth-card__title" id="staff-error-title">
            This page did not load
          </h1>
          <p className="auth-stop__text">Something went wrong on our side. Try again; if it keeps happening, tell the admin what you were doing.</p>
          <div className="auth-actions">
            <button className="auth-btn auth-btn--go" type="button" onClick={() => retry()}>
              Try again
            </button>
            <a className="auth-btn auth-btn--quiet" href="/login">
              Go to your start page
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
