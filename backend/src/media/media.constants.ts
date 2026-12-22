import { join } from 'node:path';

export const MEDIA_BUCKETS = ['profile-images', 'request-images'] as const;
export type MediaBucket = (typeof MEDIA_BUCKETS)[number];
export const PRIVATE_MEDIA_ROOT = join(__dirname, '..', '..', 'private-media');
