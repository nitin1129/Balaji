'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, ImageIcon, TrashIcon } from '@/components/icons';
import { initials } from '@/lib/format';
import { removeCrewPhotoAction, setCrewPhotoAction, type PhotoActionResult } from '@/lib/server/crew-actions';
import Button, { buttonClass } from '../Button';
import { toast } from '../Toast';

/* A driver's or cleaner's photo, kept private: it is shown through /admin/files (admins only) as a
   plain <img>, never through the public image resizer. Choosing a file uploads it at once and
   replaces the old one; removing asks once, in place. */

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const OFFLINE = 'Not saved. Check the connection and try again.';

async function call(run: () => Promise<PhotoActionResult>): Promise<PhotoActionResult> {
  try {
    return (await run()) ?? { ok: false, error: OFFLINE };
  } catch {
    return { ok: false, error: OFFLINE };
  }
}

/** The photo (or initials) at the top of a crew member's page and in their Photo panel. */
export function CrewAvatar({ name, photoPath, size = 'md' }: { name: string; photoPath: string | null; size?: 'md' | 'lg' }) {
  return (
    <span className={`cw-avatar cw-avatar--${size}`} aria-hidden={photoPath ? undefined : true}>
      {photoPath ? (
        // eslint-disable-next-line @next/next/no-img-element -- private file, admin-only route
        <img src={`/admin/files/${photoPath}`} alt={`Photo of ${name}`} />
      ) : (
        initials(name)
      )}
    </span>
  );
}

export default function CrewPhoto({ crewId, name, photoPath }: { crewId: number; name: string; photoPath: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const first = name.trim().split(/\s+/)[0] || name;

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  async function upload(file: File | undefined) {
    if (picker.current) picker.current.value = '';
    if (!file) return;
    setError(null);
    if (file.type && !TYPES.includes(file.type)) return setError('Only JPEG, PNG or WebP images');
    if (file.size >= MAX_BYTES) return setError('Images must be under 10 MB');
    setBusy('upload');
    const form = new FormData();
    form.set('crewId', String(crewId));
    form.set('photo', file);
    const result = await call(() => setCrewPhotoAction(form));
    setBusy(null);
    if (!result.ok) return setError(result.error);
    toast(photoPath ? 'Photo replaced' : 'Photo added');
    router.refresh();
  }

  async function remove() {
    setBusy('remove');
    setError(null);
    const result = await call(() => removeCrewPhotoAction(crewId));
    setBusy(null);
    setConfirming(false);
    if (!result.ok) return setError(result.error);
    toast('Photo removed');
    router.refresh();
  }

  return (
    <section className="st-panel sf-form" aria-labelledby="cw-h-photo">
      <div className="sf-section">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cw-h-photo">
            Photo
          </h2>
          <p className="sf-section__desc">A clear face photo, so conductors and the office know who is driving. Only admins see it.</p>
        </div>
        <div className="sf-section__body">
          <div className="cw-photo">
            <CrewAvatar name={name} photoPath={photoPath} size="lg" />
            <div className="cw-photo__actions">
              <input
                ref={picker}
                id={`cw-photo-pick-${crewId}`}
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy !== null}
                onChange={(e) => upload(e.target.files?.[0])}
              />
              <label
                className={buttonClass({ variant: photoPath ? 'secondary' : 'primary', className: `cw-pick${busy !== null ? ' is-disabled' : ''}` })}
                htmlFor={`cw-photo-pick-${crewId}`}
                aria-disabled={busy !== null || undefined}
              >
                {busy === 'upload' ? <span className="st-btn__spinner" aria-hidden="true" /> : <ImageIcon />}
                <span className="st-btn__label">{busy === 'upload' ? 'Uploading' : photoPath ? 'Replace photo' : 'Add a photo'}</span>
              </label>
              {photoPath && !confirming ? (
                <Button variant="ghost" icon={TrashIcon} disabled={busy !== null} onClick={() => setConfirming(true)}>
                  Remove
                </Button>
              ) : null}
              <p className="st-field__hint">JPEG, PNG or WebP, under 10 MB.</p>
            </div>
          </div>

          {confirming ? (
            <div
              className="st-callout st-callout--danger sf-confirm"
              role="group"
              aria-label={`Remove ${first}’s photo`}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setConfirming(false);
              }}
            >
              <p>
                <strong>Remove {first}’s photo?</strong> The file is deleted.
              </p>
              <div className="sf-confirm__actions">
                <Button variant="danger" className="st-btn--danger-solid" loading={busy === 'remove'} onClick={remove}>
                  {busy === 'remove' ? 'Removing' : 'Remove photo'}
                </Button>
                <button ref={cancelRef} type="button" className="st-btn st-btn--ghost st-btn--md" disabled={busy !== null} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="st-field__error" role="alert">
              <AlertIcon />
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
