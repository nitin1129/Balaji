'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { CheckIcon, PencilIcon } from '@/components/icons';
import Button from './Button';
import { useSavedFlash } from './formGuard';

/* A profile card that reads first and can turn into its own small form: Edit swaps the rows for
   the form, in the same card, with Cancel and Save at its foot. The form (passed as `form`) asks
   useEditCard() to close the card after a save or on Cancel. While it is open the form is
   registered with the form guard as usual, so leaving with changes still asks. Focus goes to the
   form's first field on Edit and back to the Edit button when it closes. EditTrigger opens a card
   from elsewhere (the hero's Edit button). */

type Card = { close: (saved?: boolean) => void };

const CardContext = createContext<Card | null>(null);

/** Inside an EditCard's form: close the card (after a save, `saved` flashes "Saved" on it). */
export function useEditCard(): Card | null {
  return useContext(CardContext);
}

const OPEN_EVENT = 'pf:edit';

export function EditCard({
  id,
  icon,
  title,
  meta,
  editLabel = 'Edit',
  view,
  form,
  locked,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  meta?: React.ReactNode;
  /** The Edit button's words ("Edit", "Change password"). */
  editLabel?: string;
  view: React.ReactNode;
  form: React.ReactNode;
  /** Why it can't be edited now; no Edit button then. */
  locked?: string;
}) {
  const [open, setOpen] = useState(false);
  const [saved, markSaved] = useSavedFlash(`card-${id}`);
  const root = useRef<HTMLElement>(null);
  const editBtn = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    const onOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) return;
      moved.current = true;
      setOpen(true);
      root.current?.scrollIntoView({ block: 'start' });
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [id]);

  // focus follows the card: the first field on open, the Edit button on close
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (open) {
      const first = root.current?.querySelector<HTMLElement>('.ic__body input:not([type=hidden]), .ic__body select, .ic__body textarea, .ic__body button');
      first?.focus();
    } else {
      editBtn.current?.focus();
    }
  }, [open]);

  const card: Card = {
    close: (didSave) => {
      moved.current = true;
      setOpen(false);
      if (didSave) markSaved();
    },
  };

  return (
    <section className="ic" id={id} aria-labelledby={`${id}-title`} ref={root} data-editing={open || undefined} data-saved={saved || undefined}>
      <div className="ic__head">
        <span className="ic__icon" aria-hidden="true">
          {icon}
        </span>
        <div className="ic__titles">
          <h2 className="ic__title" id={`${id}-title`}>
            {title}
          </h2>
          {meta ? <p className="ic__meta">{meta}</p> : null}
        </div>
        <div className="ic__actions">
          {saved && !open ? (
            <span className="ic__saved" role="status">
              <CheckIcon />
              Saved
            </span>
          ) : null}
          {open || locked ? null : (
            <button
              ref={editBtn}
              type="button"
              className="st-btn st-btn--secondary st-btn--sm"
              onClick={() => {
                moved.current = true;
                setOpen(true);
              }}
            >
              <PencilIcon />
              <span className="st-btn__label">
                {editLabel}
                <span className="sr-only">{` ${title.toLowerCase()}`}</span>
              </span>
            </button>
          )}
        </div>
      </div>
      <div className="ic__body">{open ? <CardContext.Provider value={card}>{form}</CardContext.Provider> : view}</div>
      {locked && !open ? <p className="ic__locked">{locked}</p> : null}
    </section>
  );
}

/** A button that opens an EditCard elsewhere on the page (by its id). */
export function EditTrigger({ card, children, variant = 'secondary' }: { card: string; children: React.ReactNode; variant?: 'primary' | 'secondary' }) {
  return (
    <Button variant={variant} icon={PencilIcon} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: card }))}>
      {children}
    </Button>
  );
}
