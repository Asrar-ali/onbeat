/** A photo is shrunk to this on its longest side before it is sent: enough to read small print, small enough to upload. */
export const MAX_SIDE = 1600;
export const JPEG_QUALITY = 0.8;

export interface DecodedImage {
  width: number;
  height: number;
  /** Frees the decoded picture. */
  close?(): void;
  source: unknown;
}

/** The browser's picture tools, so tests can stand in for them. */
export interface ImageOps {
  decode(file: File): Promise<DecodedImage>;
  encode(image: DecodedImage, width: number, height: number, type: string, quality: number): Promise<Blob | null>;
}

export const browserImageOps: ImageOps = {
  async decode(file) {
    const bitmap = await createImageBitmap(file);
    return { width: bitmap.width, height: bitmap.height, close: () => bitmap.close(), source: bitmap };
  },
  encode(image, width, height, type, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return Promise.resolve(null);
    ctx.drawImage(image.source as CanvasImageSource, 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  },
};

/**
 * A photo with its longest side at most 1600 px, as a JPEG at quality 0.8, so an ordinary phone photo
 * fits the upload limit. Anything that is not a picture the browser can shrink (a GIF, a file it can't
 * decode) comes back unchanged, and so does a result that is not smaller.
 */
export async function resizeImage(file: File, ops: ImageOps = browserImageOps): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  let image: DecodedImage | null = null;
  try {
    image = await ops.decode(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    // A small picture that is already small in bytes is left alone.
    if (scale === 1 && file.size <= 1024 * 1024) return file;
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const blob = await ops.encode(image, width, height, "image/jpeg", JPEG_QUALITY);
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    image?.close?.();
  }
}
