/* Photos picked on Add-a-bus that could not be saved, handed to the new bus's page so it can show
   them with the reason and offer to try again. Kept in the browser's memory only: the new-bus form
   opens the bus page with a client-side navigation, so the files are still here when it mounts. A
   reload loses them, which is fine: the bus itself is saved, and photos can be added there any time. */

export type FailedPhoto = { file: File; message: string };

const pending = new Map<number, FailedPhoto[]>();

export function handOverPhotos(busId: number, photos: FailedPhoto[]): void {
  if (photos.length > 0) pending.set(busId, photos);
}

/** The photos left for this bus, once: taking them clears them. */
export function takeOverPhotos(busId: number): FailedPhoto[] {
  const photos = pending.get(busId) ?? [];
  pending.delete(busId);
  return photos;
}
