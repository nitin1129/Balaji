'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { AlertIcon, CheckIcon } from '@/components/icons';
import type { SettingGroup } from '@/lib/domain/settings';
import { formatPhone } from '@/lib/format';
import { saveSettingsAction } from '@/lib/server/settings-actions';
import type { Settings } from '@/lib/server/settings';
import Button from '../Button';
import { toast } from '../Toast';
import { useFormGuard } from '../formGuard';

/* One settings card: its fields, what customers or staff will see with them (the preview), and its
   own Save at the foot. It saves only its own keys, keeps everything typed when a value is refused
   (each message under its field), says "Saved" for a moment after, and asks before leaving with
   changes (Ctrl+S saves it while focus is inside). */

const OFFLINE = 'Not saved. Check the connection and try again.';

export type Draft = Record<string, string | boolean>;

export default function SettingsCard<D extends Draft>({
  id,
  group,
  title,
  description,
  initial,
  toInput,
  fromSettings,
  savedText,
  children,
  preview,
}: {
  id: string;
  group: SettingGroup;
  title: string;
  description: string;
  /** The fields as they stand in the database, as the form holds them (text and switches). */
  initial: D;
  /** What is sent for each field (the trip rules' text, numbers as typed: the server turns them into their kind). */
  toInput?: (draft: D) => Record<string, unknown>;
  /** The fields from the settings as saved, when they are not held as stored (a rate typed as a percent). */
  fromSettings?: (s: Settings) => D;
  /** The toast after a save, from the settings as saved. */
  savedText: (s: Settings) => string;
  children: (form: { draft: D; set: <K extends keyof D>(key: K, value: D[K]) => void; errors: Record<string, string>; busy: boolean }) => React.ReactNode;
  preview?: (draft: D) => React.ReactNode;
}) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [base, setBase] = useState<D>(initial);
  const [draft, setDraft] = useState<D>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  useEffect(() => {
    if (!focusKey || busy) return;
    document.getElementById(`${id}-${focusKey}`)?.focus();
    setFocusKey(null);
  }, [focusKey, busy, id]);
  const dirty = Object.keys(draft).some((k) => draft[k] !== base[k]);
  useFormGuard({ dirty, root: formRef });

  function set<K extends keyof D>(key: K, value: D[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
    if (errors[key as string]) setErrors(({ [key as string]: _gone, ...rest }) => rest);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setErrors({});
    let result;
    try {
      result = await saveSettingsAction(group, toInput ? toInput(draft) : draft);
    } catch {
      result = { ok: false as const, errors: { form: OFFLINE } };
    }
    setBusy(false);
    if (!result.ok) {
      setErrors(result.errors);
      // the first field with a problem, once it is enabled again
      setFocusKey(Object.keys(result.errors).find((k) => k !== 'form') ?? null);
      return;
    }
    // the card now holds what was saved, tidied (a phone written out, spaces taken in)
    const fresh = fromSettings ? fromSettings(result.settings) : (Object.fromEntries(Object.keys(draft).map((k) => [k, fromSaved(result.settings, k)])) as D);
    setBase(fresh);
    setDraft(fresh);
    setSaved(true);
    toast(savedText(result.settings));
    startRefresh(() => router.refresh());
  }

  return (
    <section className="st-panel set-card" id={id} aria-labelledby={`${id}-title`}>
      <div className="set-card__head">
        <h2 className="set-card__title" id={`${id}-title`}>
          {title}
        </h2>
        <p className="set-card__desc">{description}</p>
      </div>
      <form ref={formRef} className="set-card__form" onSubmit={save} noValidate>
        <div className="set-card__body">
          <div className="set-card__fields">{children({ draft, set, errors, busy })}</div>
          {preview ? <div className="set-card__preview">{preview(draft)}</div> : null}
        </div>
        <div className="set-card__foot">
          <p className="set-card__state" role="status">
            {errors.form ? (
              <span className="set-card__error">
                <AlertIcon />
                {errors.form}
              </span>
            ) : busy ? (
              'Saving'
            ) : dirty ? (
              'Unsaved changes'
            ) : saved ? (
              <span className="set-card__ok">
                <CheckIcon />
                Saved
              </span>
            ) : null}
          </p>
          {dirty ? (
            <Button variant="ghost" onClick={() => (setDraft(base), setErrors({}))} disabled={busy}>
              Undo changes
            </Button>
          ) : null}
          <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>
            Save {title.toLowerCase()}
          </Button>
        </div>
      </form>
    </section>
  );
}

/** A saved setting as its field holds it: text for text and numbers, one line per trip rule. */
export function fromSaved(s: Settings, key: string): string | boolean {
  const v = s[key as keyof Settings];
  if (typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.join('\n');
  // the phone as people read it (98400 12345); it is stored as normalizePhone keeps it
  if (key === 'supportPhone' && typeof v === 'string') return formatPhone(v);
  return v === null || v === undefined ? '' : String(v);
}
