import type { APIRoute } from 'astro';
import path from 'node:path';
import sharp from 'sharp';

/**
 * /favicon.ico, generated at build time from the same logo as the navbar.
 *
 * Pages link a PNG icon in <head>, but bookmarks, feed readers and search
 * engines often request /favicon.ico directly. Without this file that URL
 * returned the 404 page, so those clients kept showing an old cached icon.
 *
 * The ICO holds 16, 32 and 48px images, each stored as PNG data (supported
 * by every current browser), so the logo's transparency is kept.
 */
const SIZES = [16, 32, 48];
const LOGO = path.resolve(process.cwd(), 'src/assets/logos/profile_logo.png');

export const GET: APIRoute = async () => {
  const pngs = await Promise.all(
    SIZES.map((size) => sharp(LOGO).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()),
  );

  // ICONDIR (6 bytes) + one 16-byte ICONDIRENTRY per image, then the images.
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);

  let offset = header.length;
  pngs.forEach((png, i) => {
    const entry = 6 + 16 * i;
    const size = SIZES[i];
    header.writeUInt8(size >= 256 ? 0 : size, entry); // width (0 means 256)
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1); // height
    header.writeUInt8(0, entry + 2); // palette colours
    header.writeUInt8(0, entry + 3); // reserved
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(png.length, entry + 8); // image size
    header.writeUInt32LE(offset, entry + 12); // image offset
    offset += png.length;
  });

  return new Response(new Uint8Array(Buffer.concat([header, ...pngs])), {
    headers: { 'Content-Type': 'image/x-icon' },
  });
};
