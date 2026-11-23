'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertIcon, ArrowLeftIcon, ArrowRightIcon, ImageIcon, PlusIcon } from '@/components/icons';
import { buttonClass } from '../Button';

/* The Photos section of Add-a-bus. Nothing is uploaded here: photos are picked (or dropped),
   previewed, put in order and removed freely, and the form saves them one by one right after the bus
   is created. The same rules as the bus page are checked as they are picked: JPEG, PNG or WebP, each
   under 10 MB, at most 12; the first is the cover. */

export const MAX_PHOTOS = 12;
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type PickedPhoto = { key: string; file: File; url: string };

let n = 0;

/** Why a file can't be used, or null when it can. The server checks the bytes again. */
function problemOf(file: File): string | null {
  if (file.type && !TYPES.includes(file.type)) return 'Only JPEG, PNG or WebP images';
  if (file.size >= MAX_BYTES) return 'Images must be under 10 MB';
  return null;
}

export default function NewBusPhotos({
  photos,
  onChange,
  disabled = false,
}: {
  photos: PickedPhoto[];
  onChange: (next: PickedPhoto[]) => void;
  disabled?: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [refused, setRefused] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const focusKey = useRef<string | null>(null);

  // the previews are let go of when the form goes (each is also let go of when removed)
  const latest = useRef(photos);
  latest.current = photos;
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  function add(files: FileList | File[] | null) {
    if (!files || disabled) return;
    const next = [...photos];
    const notes: string[] = [];
    for (const file of Array.from(files)) {
      const problem = problemOf(file);
      if (problem) notes.push(`${file.name}: ${problem}`);
      else if (next.length >= MAX_PHOTOS) notes.push(`${file.name}: a bus can have up to ${MAX_PHOTOS} photos`);
      else next.push({ key: `np${++n}`, file, url: URL.createObjectURL(file) });
    }
    setRefused(notes);
    onChange(next);
    if (picker.current) picker.current.value = '';
  }

  function move(index: number, by: -1 | 1) {
    const j = index + by;
    if (j < 0 || j >= photos.length) return;
    const next = [...photos];
    [next[index], next[j]] = [next[j], next[index]];
    focusKey.current = next[j].key;
    onChange(next);
  }

  function remove(index: number) {
    URL.revokeObjectURL(photos[index].url);
    focusKey.current = '';
    onChange(photos.filter((_, i) => i !== index));
  }

  // after a move the pressed arrow travels with its photo (or its other arrow, at an end); after a
  // remove, focus goes back to the picker
  useEffect(() => {
    const key = focusKey.current;
    if (key === null) return;
    focusKey.current = null;
    if (key === '') return picker.current?.focus();
    const tile = listRef.current?.querySelector(`[data-key="${key}"]`);
    const now = document.activeElement as HTMLButtonElement | null;
    if (!tile || (now && tile.contains(now) && !now.disabled)) return;
    tile.querySelector<HTMLButtonElement>('[data-move]:not(:disabled)')?.focus();
  }, [photos]);

  const full = photos.length >= MAX_PHOTOS;

  return (
    <div
      className={`bx-photos${dragging ? ' is-dragging' : ''}`}
      onDragOver={(e) => {
        if (disabled || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        setDragging(false);
        add(e.dataTransfer.files);
      }}
    >
      {photos.length ? (
        <ol className="bp-photo-grid" ref={listRef} aria-label="Photos to add, the first is the cover">
          {photos.map((p, i) => (
            <li key={p.key} className="bp-photo" data-key={p.key}>
              <div className="bp-photo__img">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a file not uploaded yet */}
                <img src={p.url} alt={`Photo ${i + 1}: ${p.file.name}`} />
                {i === 0 ? <span className="bp-photo__cover">Cover</span> : null}
              </div>
              <div className="bp-photo__tools">
                <button
                  type="button"
                  className="st-iconbtn"
                  data-move="earlier"
                  onClick={() => move(i, -1)}
                  disabled={disabled || i === 0}
                  aria-label={i === 1 ? `Make photo ${i + 1} the cover` : `Move photo ${i + 1} earlier`}
                >
                  <ArrowLeftIcon />
                </button>
                <button
                  type="button"
                  className="st-iconbtn"
                  data-move="later"
                  onClick={() => move(i, 1)}
                  disabled={disabled || i === photos.length - 1}
                  aria-label={`Move photo ${i + 1} later`}
                >
                  <ArrowRightIcon />
                </button>
                <button type="button" className="bp-photo__remove" onClick={() => remove(i)} disabled={disabled} aria-label={`Remove photo ${i + 1}`}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="bp-photos__none bx-photos__none">
          <ImageIcon />
          <p>No photos yet. Drop them here or choose them. Passengers see the first one when they pick a bus.</p>
        </div>
      )}

      {refused.length ? (
        <div className="st-callout st-callout--warning bx-photos__refused" role="alert">
          <AlertIcon />
          <div>
            <p>
              <strong>{refused.length === 1 ? 'This file was left out:' : 'These files were left out:'}</strong>
            </p>
            <ul>
              {refused.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <div className="bp-photos__add">
        <input
          ref={picker}
          id="bx-photos-pick"
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={full || disabled}
          onChange={(e) => add(e.target.files)}
        />
        <label
          className={buttonClass({ variant: 'secondary', className: `bp-photos__pick${full || disabled ? ' is-disabled' : ''}` })}
          htmlFor="bx-photos-pick"
          aria-disabled={full || disabled || undefined}
        >
          <PlusIcon />
          <span className="st-btn__label">{photos.length ? 'Add more photos' : 'Choose photos'}</span>
        </label>
        <p className="st-field__hint">
          {full
            ? `${MAX_PHOTOS} photos is the most. Remove one to add another.`
            : `JPEG, PNG or WebP, each under 10 MB. ${photos.length} of ${MAX_PHOTOS}.`}
        </p>
      </div>
    </div>
  );
}
