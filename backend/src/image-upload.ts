import { readFile, stat } from 'node:fs/promises';

export function getImageExtension(mimeType: string): string | undefined {
  switch (mimeType) {
    case 'image/jpeg': return '.jpg';
    case 'image/png': return '.png';
    case 'image/webp': return '.webp';
    case 'image/heic': return '.heic';
    case 'image/heif': return '.heif';
    default: return undefined;
  }
}

type ImageDimensions = { width: number; height: number };

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function configuredLimit(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function readPngDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 24 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

function readJpegDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (data[offset] === 0xff) offset += 1;
    const marker = data[offset++];
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (offset + 2 > data.length) break;
    const segmentLength = data.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > data.length) break;
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xc3
      || marker >= 0xc5 && marker <= 0xc7
      || marker >= 0xc9 && marker <= 0xcb
      || marker >= 0xcd && marker <= 0xcf;
    if (isStartOfFrame && offset + 7 < data.length) {
      return { height: data.readUInt16BE(offset + 3), width: data.readUInt16BE(offset + 5) };
    }
    offset += segmentLength;
  }
  return null;
}

function readWebpDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 16 || data.subarray(0, 4).toString() !== 'RIFF' || data.subarray(8, 12).toString() !== 'WEBP') return null;
  const chunk = data.subarray(12, 16).toString();
  if (chunk === 'VP8X' && data.length >= 30) {
    return {
      width: 1 + data[24] + (data[25] << 8) + (data[26] << 16),
      height: 1 + data[27] + (data[28] << 8) + (data[29] << 16),
    };
  }
  if (chunk === 'VP8 ' && data.length >= 30 && data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a) {
    return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

function hasHeifContainer(data: Buffer): boolean {
  if (data.length < 12 || data.subarray(4, 8).toString() !== 'ftyp') return false;
  const brands = [data.subarray(8, 12).toString()];
  for (let offset = 16; offset + 4 <= data.length && offset <= 64; offset += 4) brands.push(data.subarray(offset, offset + 4).toString());
  return brands.some((brand) => /^(heic|heix|hevc|hevx|mif1|msf1)$/i.test(brand));
}

function assertDimensions(dimensions: ImageDimensions | null): void {
  if (!dimensions) return;
  const maxDimension = configuredLimit('MEDIA_MAX_IMAGE_DIMENSION', 12_000);
  const maxPixels = configuredLimit('MEDIA_MAX_IMAGE_PIXELS', 40_000_000);
  if (!Number.isInteger(dimensions.width) || !Number.isInteger(dimensions.height)
    || dimensions.width <= 0 || dimensions.height <= 0
    || dimensions.width > maxDimension || dimensions.height > maxDimension
    || dimensions.width * dimensions.height > maxPixels) {
    throw new Error('Image dimensions are too large. Choose a smaller image.');
  }
}

/** Validate both the declared MIME type and the file signature before storage. */
export async function validateImageFile(filePath: string, mimeType: string): Promise<void> {
  const fileStats = await stat(filePath);
  if (!fileStats.isFile() || fileStats.size <= 0 || fileStats.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be smaller than 5 MB.');
  }
  const data = await readFile(filePath);
  const normalizedMime = mimeType.toLowerCase();
  const valid = normalizedMime === 'image/jpeg'
    ? data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
    : normalizedMime === 'image/png'
      ? data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      : normalizedMime === 'image/webp'
        ? data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP'
        : (normalizedMime === 'image/heic' || normalizedMime === 'image/heif') && hasHeifContainer(data);
  if (!valid) throw new Error('The uploaded file is not a valid image.');

  const dimensions = normalizedMime === 'image/png'
    ? readPngDimensions(data)
    : normalizedMime === 'image/jpeg'
      ? readJpegDimensions(data)
      : normalizedMime === 'image/webp'
        ? readWebpDimensions(data)
        : null;
  assertDimensions(dimensions);
}
