/**
 * Compresses and resizes an image file on the client before uploading through Next.js Server Actions.
 * Keeps GIF/AVIF and already-small files (< 350 KB) untouched.
 */
export async function compressProductImage(
  file: File,
  options: { maxDimension?: number; maxBytes?: number; quality?: number } = {}
): Promise<File> {
  const { maxDimension = 1600, maxBytes = 350 * 1024, quality = 0.84 } = options;

  if (typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }

  const mime = (file.type || "").toLowerCase();
  if (!mime.startsWith("image/") || mime === "image/gif" || mime === "image/avif" || file.size <= maxBytes) {
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });

      const { naturalWidth, naturalHeight } = img;
      if (!naturalWidth || !naturalHeight) return file;

      const scale = Math.min(1, maxDimension / Math.max(naturalWidth, naturalHeight));
      const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
      const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      // Prefer WebP for smaller uploads while keeping PNG transparency as WebP (WebP supports alpha)
      const outputMime = "image/webp";
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((result) => resolve(result), outputMime, quality)
      );

      if (!blob || blob.size >= file.size) {
        return file;
      }

      const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
      return new File([blob], `${baseName}.webp`, {
        type: outputMime,
        lastModified: Date.now(),
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return file;
  }
}
