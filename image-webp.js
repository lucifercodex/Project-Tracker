'use strict';

const sharp = require('sharp');

const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Converts newly uploaded raster image data URLs (PNG/JPEG/WebP) to compressed WebP
 * using Sharp, shrinking stored payload sizes while keeping GIFs intact if animated.
 */
async function convertDataUrlToWebp(dataUrl, {
  maxWidth = 1400,
  maxHeight = 1400,
  quality = 80,
  maxOutputBytes = 1.6 * 1024 * 1024
} = {}) {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) return '';
  const trimmed = dataUrl.trim();
  const match = trimmed.match(RASTER_DATA_URL_RE);
  if (!match) return trimmed;
  const mimeType = match[1].toLowerCase();
  const rawBase64 = match[2].replace(/\s+/g, '');
  if (mimeType === 'gif') {
    // Keep animated GIF untouched if already reasonably sized; otherwise flatten/convert to WebP
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.length <= maxOutputBytes) return `data:image/gif;base64,${rawBase64}`;
  }

  const inputBuffer = Buffer.from(rawBase64, 'base64');
  if (!inputBuffer.length) return '';

  try {
    let q = quality;
    let outBuffer = await sharp(inputBuffer, { failOn: 'none', animated: false })
      .rotate()
      .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: q, effort: 4 })
      .toBuffer();

    while (outBuffer.length > maxOutputBytes && q > 42) {
      q = Math.max(40, q - 14);
      outBuffer = await sharp(inputBuffer, { failOn: 'none', animated: false })
        .rotate()
        .resize({ width: Math.min(maxWidth, 1024), height: Math.min(maxHeight, 1024), fit: 'inside', withoutEnlargement: true })
        .webp({ quality: q, effort: 4 })
        .toBuffer();
    }

    const webpDataUrl = `data:image/webp;base64,${outBuffer.toString('base64')}`;
    // Only return WebP if smaller or if source was non-webp raster
    if (mimeType !== 'webp' || outBuffer.length < inputBuffer.length) {
      return webpDataUrl;
    }
    return `data:image/webp;base64,${rawBase64}`;
  } catch (_) {
    return trimmed;
  }
}

async function convertBufferToWebp(buffer, { maxWidth = 1400, maxHeight = 1400, quality = 80 } = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return buffer;
  return sharp(buffer, { failOn: 'none' })
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .webp({ quality, effort: 4 })
    .toBuffer();
}

module.exports = { convertDataUrlToWebp, convertBufferToWebp };
