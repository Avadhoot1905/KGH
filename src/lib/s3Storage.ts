import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import fs from "fs/promises";
import path from "path";

const ALLOWED_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const MAX_RETURN_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * Parses a base64 image data URL and uploads it to S3 (or local public/uploads in dev).
 * Throws if invalid format or exceeds 5MB.
 */
export async function uploadBase64ImageToStorage(
  dataUrlOrUrl: string,
  subFolder = "returns"
): Promise<string> {
  const trimmed = (dataUrlOrUrl || "").trim();
  if (!trimmed) {
    throw new Error("Return photo is required.");
  }

  // Already a stored URL
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/uploads/")) {
    return trimmed;
  }

  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(trimmed);
  if (!match) {
    throw new Error("Invalid return photo format. Please upload a valid image.");
  }

  const mime = match[1].toLowerCase();
  const ext = ALLOWED_MIME_EXT[mime];
  if (!ext) {
    throw new Error("Unsupported image format. Allowed: JPEG, PNG, WEBP, GIF, AVIF.");
  }

  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length === 0 || bytes.length > MAX_RETURN_PHOTO_BYTES) {
    throw new Error("Return photo must be under 5MB.");
  }

  const safeFolder = subFolder.replace(/[^a-zA-Z0-9_-]/g, "");
  const fileName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const key = `uploads/${safeFolder}/${fileName}`;

  const region = process.env.AWS_REGION;
  const bucketName = process.env.AWS_BUCKET_NAME;
  const cdnUrl = process.env.AWS_CDN_URL;

  if (region && bucketName && cdnUrl) {
    try {
      const client = new S3Client({ region });
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: bytes,
          ContentType: mime,
          CacheControl: "public, max-age=31536000, immutable",
        })
      );
      return `${cdnUrl.replace(/\/$/, "")}/${key}`;
    } catch (err) {
      console.error("S3 return photo upload failed:", err instanceof Error ? err.message : String(err));
      if (process.env.NODE_ENV === "production") {
        throw new Error("Failed to upload return photo to storage.");
      }
    }
  } else if (process.env.NODE_ENV === "production") {
    throw new Error("S3 storage is not configured.");
  }

  const localDir = path.join(process.cwd(), "public", "uploads", safeFolder);
  await fs.mkdir(localDir, { recursive: true });
  await fs.writeFile(path.join(localDir, fileName), bytes);
  return `/uploads/${safeFolder}/${fileName}`;
}
