// Client-side image pipeline: validate (magic bytes) → downscale → compress → thumbnail → upload.
// The bucket also enforces mime type and size server-side (see migration 004).
import { sniffImage } from '../core/validate.js';
import * as api from './api.js';

const MAX_INPUT = 15 * 1024 * 1024;

async function toBlob(canvas, type, q) {
  return new Promise((res) => canvas.toBlob((b) => res(b), type, q));
}

async function render(bitmap, maxSide, targetBytes) {
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  let type = 'image/webp', blob = await toBlob(c, type, 0.82);
  if (!blob || blob.type !== 'image/webp') { type = 'image/jpeg'; blob = await toBlob(c, type, 0.82); }
  for (let q = 0.72; blob.size > targetBytes && q > 0.4; q -= 0.1) blob = await toBlob(c, type, q);
  return { blob, ext: type === 'image/webp' ? 'webp' : 'jpg' };
}

/** Returns {full, thumb, ext}. Throws Error with .key on invalid input. */
export async function prepareImage(file) {
  if (file.size > MAX_INPUT) throw Object.assign(new Error('too_big'), { key: 'err.file_too_big' });
  if (!(await sniffImage(file))) throw Object.assign(new Error('type'), { key: 'err.file_type' });
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw Object.assign(new Error('decode'), { key: 'err.file_type' }); }
  const full = await render(bitmap, 1600, 900 * 1024);
  const thumb = await render(bitmap, 480, 70 * 1024);
  bitmap.close?.();
  return { full: full.blob, thumb: thumb.blob, ext: full.ext };
}

const uuid = () => crypto.randomUUID();

/** Uploads a prepared image under {artisanId}/ and returns the DB paths. */
export async function uploadImage(artisanId, prepared, prefix = 'p') {
  const id = uuid();
  const storage_path = `${artisanId}/${prefix}-${id}.${prepared.ext}`;
  const thumb_path = `${artisanId}/${prefix}-${id}-t.${prepared.ext}`;
  await api.uploadMedia(storage_path, prepared.full);
  await api.uploadMedia(thumb_path, prepared.thumb);
  return { storage_path, thumb_path };
}
