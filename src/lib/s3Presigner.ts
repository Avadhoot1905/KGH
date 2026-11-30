import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

let globalS3Client: S3Client | null = null;
const presignCache = new Map<string, { url: string; refreshAfter: number }>();
const MAX_CACHE_SIZE = 2000;

function getS3Client(): { client: S3Client; bucketName: string } {
  const region = process.env.AWS_REGION || "eu-north-1";
  const bucketName = process.env.AWS_BUCKET_NAME || "buyairgunsindiakgh-product-images";

  if (!globalS3Client) {
    globalS3Client = new S3Client({ region });
  }

  return { client: globalS3Client, bucketName };
}

/**
 * Extracts object key from full S3 URL or relative key string.
 */
export function extractS3Key(urlOrKey: string): string | null {
  if (!urlOrKey) return null;
  const trimmed = urlOrKey.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.includes("amazonaws.com")) {
        const key = parsed.pathname.substring(1);
        return key ? decodeURIComponent(key) : null;
      }
      return null;
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith("/")) {
    return null;
  }

  return trimmed;
}

/**
 * Converts a raw image URL/key to a private S3 presigned GET URL.
 * Caches each presigned URL for half of `expiresIn` so browser/Next.js/CDN caches hit consistently.
 */
export async function getPresignedImageUrl(urlOrKey: string, expiresIn = 3600): Promise<string> {
  if (!urlOrKey) return urlOrKey;

  const key = extractS3Key(urlOrKey);
  if (!key) {
    return urlOrKey;
  }

  const cacheKey = `${key}:${expiresIn}`;
  const now = Date.now();
  const cached = presignCache.get(cacheKey);
  if (cached && now < cached.refreshAfter) {
    return cached.url;
  }

  try {
    const { client, bucketName } = getS3Client();
    const command = new GetObjectCommand({
      Bucket: bucketName,
      Key: key,
    });

    const presignedUrl = await getSignedUrl(client, command, { expiresIn });

    if (presignCache.size >= MAX_CACHE_SIZE) {
      presignCache.clear();
    }
    // Refresh after 50% of TTL (e.g., 30 minutes for a 1-hour signature)
    presignCache.set(cacheKey, {
      url: presignedUrl,
      refreshAfter: now + Math.max(60_000, Math.floor((expiresIn * 1000) / 2)),
    });

    return presignedUrl;
  } catch (error) {
    console.error("Error generating presigned GET URL for key:", key, error);
    return urlOrKey;
  }
}

/**
 * Helper to process arrays of objects containing photo URLs or photo arrays.
 */
export async function presignPhotos<T extends { url: string }>(photos: T[]): Promise<T[]> {
  if (!photos || photos.length === 0) return photos;
  return Promise.all(
    photos.map(async (photo) => ({
      ...photo,
      url: await getPresignedImageUrl(photo.url),
    }))
  );
}
