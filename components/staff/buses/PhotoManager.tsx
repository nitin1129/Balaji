'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, ArrowLeftIcon, ArrowRightIcon, CloseIcon, ImageIcon, PlusIcon } from '@/components/icons';
import { addBusPhotoAction, removeBusPhotoAction, reorderBusPhotosAction, type PhotoResult } from '@/lib/server/bus-actions';
import type { BusPhoto } from '@/lib/server/buses';
import { buttonClass } from '../Button';
import { toast } from '../Toast';
import { takeOverPhotos } from './photoHandover';

/* A bus's photos: the first is the cover passengers see. Choosing photos uploads them straight
   away, one request each (each stays under the 10 MB limit), with a preview tile while it goes up;
   one that fails stays as a tile saying why, to try again or let go. Photos move earlier or later
   and are removed with a second press to confirm. Thumbnails come resized through next/image.
   Photos picked on Add-a-bus that could not be saved arrive here as failed tiles, with the reason. */

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTOS = 12;
const NOT_SAVED = 'Not saved. Check the connection and try again.';

type Upload = { key: string; file: File; url: string; problem: string | null; busy: boolean };

let n = 0;

/** Run a photo action; a dropped connection comes back as a readable error, never a crash. */
async function call(run: () => Promise<PhotoResult>): Promise<PhotoResult> {
  try {
    return (await run()) ?? { ok: false, error: NOT_SAVED };
  } catch {
    return { ok: false, error: NOT_SAVED };
  }
}

export default function PhotoManager({ busId, code, initialPhotos }: { busId: number; code: string; initialPhotos: BusPhoto[] }) {
  const router = useRouter();
  const [photos, setPhotos] = useState<BusPhoto[]>(initialPhotos);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // let go of the preview images when the page goes
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const held = urls.current;
    return () => held.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // photos from Add-a-bus that were not saved: shown after the first paint (the server never has them)
  const [leftOver, setLeftOver] = useState(0);
  useEffect(() => {
    const failed = takeOverPhotos(busId);
    if (failed.length === 0) return;
    setLeftOver(failed.length);
    setUploads((list) => [
      ...list,
      ...failed.map(({ file, message }) => {
        const url = URL.createObjectURL(file);
        urls.current.add(url);
        return { key: `u${++n}`, file, url, problem: message, busy: false };
      }),
    ]);
  }, [busId]);

  function forget(key: string) {
    setUploads((list) => {
      const gone = list.find((u) => u.key === key);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return list.filter((u) => u.key !== key);
    });
  }

  async function send(item: Upload) {
    setUploads((list) => list.map((u) => (u.key === item.key ? { ...u, busy: true, problem: null } : u)));
    const form = new FormData();
    form.set('busId', String(busId));
    form.set('photo', item.file);
    const result = await call(() => addBusPhotoAction(form));
    if (!result.ok) {
      setUploads((list) => list.map((u) => (u.key === item.key ? { ...u, busy: false, problem: result.error } : u)));
      return false;
    }
    setPhotos(result.photos);
    forget(item.key);
    return true;
  }

  async function choose(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    const room = MAX_PHOTOS - photos.length - uploads.filter((u) => !u.problem).length;
    const picked = Array.from(files);
    const added: Upload[] = picked.map((file, i) => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      const problem =
        i >= room
          ? `A bus can have up to ${MAX_PHOTOS} photos`
          : file.type && !TYPES.includes(file.type)
            ? 'Only JPEG, PNG or WebP images'
            : file.size >= MAX_BYTES
              ? 'Images must be under 10 MB'
              : null;
      return { key: `u${++n}`, file, url, problem, busy: problem === null };
    });
    setUploads((list) => [...list, ...added]);
    if (picker.current) picker.current.value = '';
    let done = 0;
    // one at a time, in the order chosen, so they keep that order
    for (const item of added.filter((u) => !u.problem)) {
      if (await send(item)) done++;
    }
    if (done) {
      toast(done === 1 ? 'Photo added' : `${done} photos added`);
      router.refresh();
    }
  }

  async function move(index: number, by: -1 | 1) {
    const order = photos.map((p) => p.id);
    const j = index + by;
    if (j < 0 || j >= order.length || busy) return;
    [order[index], order[j]] = [order[j], order[index]];
    setBusy(true);
    const result = await call(() => reorderBusPhotosAction(busId, order));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    setPhotos(result.photos);
    toast(j === 0 ? 'Cover photo changed' : 'Order saved');
    router.refresh();
    // the pressed arrow moves with its photo and keeps focus; at the first or last place it turns
    // off, so focus goes to the photo's other arrow
    focusPhoto.current = order[j];
  }

  const focusPhoto = useRef<number | null>(null);
  useEffect(() => {
    const id = focusPhoto.current;
    if (id === null) return;
    focusPhoto.current = null;
    if (id === 0) return picker.current?.focus();
    const here = listRef.current?.querySelector(`[data-photo="${id}"]`);
    const now = document.activeElement as HTMLButtonElement | null;
    if (!here || (now && here.contains(now) && !now.disabled)) return;
    here.querySelector<HTMLButtonElement>('[data-move]:not(:disabled)')?.focus();
  }, [photos]);

  async function remove(id: number) {
    if (confirming !== id) return setConfirming(id);
    setConfirming(null);
    setBusy(true);
    const result = await call(() => removeBusPhotoAction(id));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    setPhotos(result.photos);
    toast('Photo removed');
    router.refresh();
    // its buttons are gone: focus goes to Add photos, once the list is drawn again
    focusPhoto.current = 0;
  }

  const full = photos.length >= MAX_PHOTOS;

  return (
    <section className="st-panel" aria-labelledby="bp-h-photos" id="bp-photos">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="bp-h-photos">
          Photos
        </h2>
        <p className="st-panel__meta">
          {photos.length} of {MAX_PHOTOS}
        </p>
      </div>
      <div className="st-panel__body bp-photos">
        {error ? (
          <p className="st-callout st-callout--danger bp-photos__error" role="alert">
            {error}
          </p>
        ) : null}
        {leftOver && uploads.some((u) => u.problem) ? (
          <p className="st-callout st-callout--warning">
            {leftOver === 1
              ? 'One photo was not saved when the bus was added. Try it again, or let it go.'
              : `${leftOver} photos were not saved when the bus was added. Try them again, or let them go.`}
          </p>
        ) : null}

        {photos.length || uploads.length ? (
          <ol className="bp-photo-grid" ref={listRef} aria-busy={busy || undefined} aria-label={`Photos of ${code}, the first is the cover`}>
            {photos.map((p, i) => (
              <li key={p.id} className="bp-photo" data-photo={p.id}>
                <div className="bp-photo__img">
                  <Image src={`/uploads/${p.path}`} alt={`${code}, photo ${i + 1}`} fill sizes="(max-width: 640px) 45vw, 160px" />
                  {i === 0 ? <span className="bp-photo__cover">Cover</span> : null}
                </div>
                <div className="bp-photo__tools">
                  <button
                    type="button"
                    className="st-iconbtn"
                    data-move="earlier"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={i === 1 ? `Make photo ${i + 1} the cover` : `Move photo ${i + 1} earlier`}
                  >
                    <ArrowLeftIcon />
                  </button>
                  <button
                    type="button"
                    className="st-iconbtn"
                    data-move="later"
                    onClick={() => move(i, 1)}
                    disabled={i === photos.length - 1}
                    aria-label={`Move photo ${i + 1} later`}
                  >
                    <ArrowRightIcon />
                  </button>
                  <button
                    type="button"
                    className={`bp-photo__remove${confirming === p.id ? ' is-sure' : ''}`}
                    onClick={() => remove(p.id)}
                    onBlur={() => setConfirming((c) => (c === p.id ? null : c))}
                    disabled={busy}
                    aria-label={confirming === p.id ? `Press again to remove photo ${i + 1}` : `Remove photo ${i + 1}`}
                  >
                    {confirming === p.id ? 'Remove?' : 'Remove'}
                  </button>
                </div>
              </li>
            ))}
            {uploads.map((u) => (
              <li key={u.key} className={`bp-photo bp-photo--upload${u.problem ? ' is-bad' : ''}`} aria-busy={u.busy || undefined}>
                <div className="bp-photo__img">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a file not uploaded yet */}
                  <img src={u.url} alt={`Preview of ${u.file.name}`} />
                  {u.busy ? <span className="bp-photo__state">Uploading</span> : null}
                </div>
                {u.problem ? (
                  <div className="bp-photo__problem">
                    <p>
                      <AlertIcon />
                      {u.problem}
                    </p>
                    <div className="bp-photo__tools">
                      {u.problem !== 'Only JPEG, PNG or WebP images' && u.problem !== 'Images must be under 10 MB' && !full ? (
                        <button type="button" className="bp-photo__retry" onClick={() => send(u).then((ok) => ok && router.refresh())}>
                          Try again
                        </button>
                      ) : null}
                      <button type="button" className="st-iconbtn" onClick={() => forget(u.key)} aria-label={`Let go of ${u.file.name}`}>
                        <CloseIcon />
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <div className="bp-photos__none">
            <ImageIcon />
            <p>No photos yet. Passengers see the first one when they choose a bus.</p>
          </div>
        )}

        <div className="bp-photos__add">
          <input
            ref={picker}
            id={`bp-photo-pick-${busId}`}
            className="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={full}
            onChange={(e) => choose(e.target.files)}
          />
          <label
            className={buttonClass({ variant: 'secondary', className: `bp-photos__pick${full ? ' is-disabled' : ''}` })}
            htmlFor={`bp-photo-pick-${busId}`}
            aria-disabled={full || undefined}
          >
            <PlusIcon />
            <span className="st-btn__label">Add photos</span>
          </label>
          <p className="st-field__hint">{full ? `${MAX_PHOTOS} photos is the most. Remove one to add another.` : 'JPEG, PNG or WebP, each under 10 MB.'}</p>
        </div>
      </div>
    </section>
  );
}
