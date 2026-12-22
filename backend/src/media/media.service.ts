import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, rename, unlink } from 'node:fs/promises';
import { extname, join, normalize, relative } from 'node:path';
import { getImageExtension, validateImageFile } from '../image-upload';
import { MEDIA_BUCKETS, MediaBucket, PRIVATE_MEDIA_ROOT } from './media.constants';

type SignedMedia = { bucket: MediaBucket; fileName: string; expiresAt: number; signature: string };

@Injectable()
export class MediaService implements OnModuleInit {
  private readonly signingSecret = process.env.MEDIA_SIGNING_SECRET
    ?? process.env.AUTH_TOKEN_SECRET
    ?? 'farmhands-development-media-secret';
  private readonly ttlSeconds = Math.max(300, Number(process.env.MEDIA_URL_TTL_SECONDS ?? 86_400));

  async onModuleInit(): Promise<void> {
    await Promise.all(MEDIA_BUCKETS.map((bucket) => mkdir(this.bucketPath(bucket), { recursive: true })));
  }

  bucketPath(bucket: MediaBucket): string {
    return join(PRIVATE_MEDIA_ROOT, bucket);
  }

  async storeUploadedFile(sourcePath: string, bucket: MediaBucket, mimeType: string): Promise<string> {
    const extension = getImageExtension(mimeType);
    if (!extension) throw new BadRequestException('Upload a JPEG, PNG, WebP, or HEIC image.');
    const fileName = `${randomUUID()}${extension}`;
    const destination = join(this.bucketPath(bucket), fileName);
    try {
      await validateImageFile(sourcePath, mimeType);
      await mkdir(this.bucketPath(bucket), { recursive: true });
      await rename(sourcePath, destination);
      return `private://${bucket}/${fileName}`;
    } catch (error) {
      await unlink(sourcePath).catch(() => undefined);
      throw new BadRequestException(error instanceof Error ? error.message : 'The uploaded file is invalid.');
    }
  }

  toStorageReference(value: string | null | undefined): string | null | undefined {
    if (value === undefined || value === null || value.trim() === '') return value === null ? null : undefined;
    const trimmed = value.trim();
    if (trimmed.startsWith('private://')) {
      this.assertSafeKey(trimmed.slice('private://'.length));
      return trimmed;
    }
    const signed = this.parseSignedUrl(trimmed);
    if (signed) return `private://${signed.bucket}/${signed.fileName}`;
    if (trimmed.startsWith('/uploads/') || trimmed.includes('/uploads/')) return trimmed;
    throw new BadRequestException('Use an image uploaded through Farmhands.');
  }

  toClientUrl(value: string | null | undefined): string | null {
    if (!value) return null;
    if (value.startsWith('private://')) return this.signKey(value.slice('private://'.length));
    const signed = this.parseSignedUrl(value);
    if (signed) return this.signKey(`${signed.bucket}/${signed.fileName}`);
    // Legacy public files remain readable during migration. New uploads never use this path.
    return value;
  }

  resolveSignedMedia(bucketValue: string, fileNameValue: string, expiresValue: string, signature: string) {
    if (!MEDIA_BUCKETS.includes(bucketValue as MediaBucket)) throw new ForbiddenException('Invalid media link.');
    const bucket = bucketValue as MediaBucket;
    const fileName = fileNameValue.trim();
    const expiresAt = Number(expiresValue);
    if (!Number.isInteger(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
      throw new ForbiddenException('This media link has expired.');
    }
    if (!this.isValidSignature(`${bucket}/${fileName}`, expiresAt, signature)) {
      throw new ForbiddenException('Invalid media link.');
    }
    this.assertSafeKey(`${bucket}/${fileName}`);
    const filePath = join(this.bucketPath(bucket), fileName);
    const rootRelative = relative(this.bucketPath(bucket), normalize(filePath));
    if (rootRelative.startsWith('..') || rootRelative.includes('..\\') || rootRelative.includes('../')) {
      throw new ForbiddenException('Invalid media link.');
    }
    const mimeType = this.mimeTypeFor(fileName);
    return { filePath, mimeType };
  }

  async fileExists(filePath: string): Promise<boolean> {
    try {
      await access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  createReadStream(filePath: string) {
    return createReadStream(filePath);
  }

  private signKey(key: string): string {
    this.assertSafeKey(key);
    const expiresAt = Math.floor(Date.now() / 1000) + this.ttlSeconds;
    const signature = this.signatureFor(key, expiresAt);
    const [bucket, fileName] = key.split('/');
    return `/api/media/${encodeURIComponent(bucket)}/${encodeURIComponent(fileName)}?expires=${expiresAt}&signature=${signature}`;
  }

  private parseSignedUrl(value: string): SignedMedia | null {
    let parsed: URL;
    try {
      parsed = new URL(value, 'http://farmhands.local');
    } catch {
      return null;
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    const mediaIndex = parts[0] === 'media' ? 0 : parts[0] === 'api' && parts[1] === 'media' ? 1 : -1;
    if (mediaIndex < 0 || parts.length !== mediaIndex + 3) return null;
    const bucket = decodeURIComponent(parts[mediaIndex + 1]) as MediaBucket;
    const fileName = decodeURIComponent(parts[mediaIndex + 2]);
    const expiresAt = Number(parsed.searchParams.get('expires'));
    const signature = parsed.searchParams.get('signature') ?? '';
    if (!MEDIA_BUCKETS.includes(bucket) || !Number.isInteger(expiresAt) || !signature) return null;
    if (expiresAt < Math.floor(Date.now() / 1000) || !this.isValidSignature(`${bucket}/${fileName}`, expiresAt, signature)) return null;
    this.assertSafeKey(`${bucket}/${fileName}`);
    return { bucket, fileName, expiresAt, signature };
  }

  private signatureFor(key: string, expiresAt: number): string {
    return createHmac('sha256', this.signingSecret).update(`${key}:${expiresAt}`).digest('hex');
  }

  private isValidSignature(key: string, expiresAt: number, signature: string): boolean {
    const expected = Buffer.from(this.signatureFor(key, expiresAt), 'utf8');
    const actual = Buffer.from(signature, 'utf8');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  private assertSafeKey(key: string): void {
    const [bucket, fileName] = key.split('/');
    if (!MEDIA_BUCKETS.includes(bucket as MediaBucket)
      || !fileName
      || fileName.includes('/')
      || fileName.includes('\\')
      || fileName === '.'
      || fileName === '..'
      || extname(fileName).length === 0) {
      throw new BadRequestException('Invalid media reference.');
    }
  }

  private mimeTypeFor(fileName: string): string {
    switch (extname(fileName).toLowerCase()) {
      case '.jpg':
      case '.jpeg': return 'image/jpeg';
      case '.png': return 'image/png';
      case '.webp': return 'image/webp';
      case '.heic': return 'image/heic';
      case '.heif': return 'image/heif';
      default: throw new NotFoundException('Media file not found.');
    }
  }
}
