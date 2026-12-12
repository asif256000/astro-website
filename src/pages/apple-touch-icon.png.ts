import type { APIRoute } from 'astro';
import path from 'node:path';
import sharp from 'sharp';

/**
 * /apple-touch-icon.png: the icon iOS uses for "Add to Home Screen", built
 * from the navbar logo. iOS fills transparency with black, so the logo is
 * placed on a white square with some padding (iOS rounds the corners itself).
 */
const SIZE = 180;
const LOGO_SIZE = 140;
const LOGO = path.resolve(process.cwd(), 'src/assets/logos/profile_logo.png');

export const GET: APIRoute = async () => {
  const logo = await sharp(LOGO)
    .resize(LOGO_SIZE, LOGO_SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const icon = await sharp({
    create: { width: SIZE, height: SIZE, channels: 3, background: '#ffffff' },
  })
    .composite([{ input: logo, gravity: 'center' }])
    .removeAlpha()
    .png()
    .toBuffer();

  return new Response(new Uint8Array(icon), { headers: { 'Content-Type': 'image/png' } });
};
