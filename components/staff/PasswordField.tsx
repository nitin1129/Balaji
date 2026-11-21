'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, EyeIcon, EyeOffIcon, KeyIcon } from '@/components/icons';
import { generatePassword } from '@/lib/password';
import Button from './Button';
import { Field } from './Field';
import { toast } from './Toast';

/** Copy text, falling back to a hidden textarea where the clipboard API is not allowed (plain http). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** A Copy button that says "Copied" for 2 s, and a toast if the browser would not copy. */
export function CopyButton({ text, label = 'Copy', what = 'Password' }: { text: string; label?: string; what?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={copied ? CheckIcon : CopyIcon}
        disabled={!text}
        onClick={async () => {
          if (await copyText(text)) {
            setCopied(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 2000);
          } else {
            toast('Could not copy. Select the text and copy it by hand.', 'error');
          }
        }}
      >
        {copied ? 'Copied' : label}
      </Button>
      <span className="sr-only" role="status">
        {copied ? `${what} copied` : ''}
      </span>
    </>
  );
}

/**
 * A new password: typed, or made with Generate. A generated one is shown in full with Copy and a
 * note to copy it now, since nobody sees it again once it is saved. Typed ones stay hidden
 * unless Show is pressed.
 */
export default function PasswordField({
  id,
  label = 'Password',
  value,
  onChange,
  error,
  forWhom,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /** Their first name, for the copy-it-now note. */
  forWhom?: string;
}) {
  const [shown, setShown] = useState(false);
  const [generated, setGenerated] = useState<string | null>(null);
  const isGenerated = generated !== null && generated === value;

  const generate = useCallback(() => {
    const next = generatePassword();
    setGenerated(next);
    setShown(true);
    onChange(next);
  }, [onChange]);

  return (
    <div className="st-pass">
      <Field
        id={id}
        label={label}
        error={error}
        hint={isGenerated ? undefined : 'At least 10 characters. Generate makes a strong one that is easy to read out.'}
      >
        {(control) => (
          <div className="st-pass__row">
            <div className="st-input-wrap">
              <input
                {...control}
                className="st-input st-input--mono"
                type={shown ? 'text' : 'password'}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                autoComplete="new-password"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={200}
              />
              <button
                type="button"
                className="st-input-wrap__btn"
                onClick={() => setShown((s) => !s)}
                aria-pressed={shown}
                aria-controls={id}
              >
                {shown ? <EyeOffIcon /> : <EyeIcon />}
                <span className="sr-only">{shown ? 'Hide password' : 'Show password'}</span>
              </button>
            </div>
            <Button icon={KeyIcon} onClick={generate}>
              Generate
            </Button>
          </div>
        )}
      </Field>
      {isGenerated ? (
        <div className="st-callout st-callout--info st-pass__note" role="status">
          <p>
            <strong>Copy it now.</strong> Share it with {forWhom?.trim().split(/\s+/)[0] || 'them'} in person or by phone. It is not
            shown again after you save.
          </p>
          <CopyButton text={value} />
        </div>
      ) : null}
    </div>
  );
}
