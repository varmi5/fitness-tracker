export const MAX_MEAL_PHOTO_DATA_URL_CHARS = 260_000;
const MAX_DOWNLOAD_BYTES = 8_000_000;
const MAX_FALLBACK_RAW_BYTES = 180_000;

export class MealPhotoError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "MealPhotoError";
    this.status = status;
  }
}

export function validateMealPhotoDataUrl(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length > MAX_MEAL_PHOTO_DATA_URL_CHARS) {
    throw new MealPhotoError("Meal photo is too large after compression (max ~195 KB).", 400);
  }
  if (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new MealPhotoError("Invalid meal photo format. Expected base64 WebP, JPEG, or PNG image.", 400);
  }
  return trimmed;
}

export function isAllowedOpenAiFileUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === "oaiusercontent.com" || host.endsWith(".oaiusercontent.com");
}

function normalizeMimeHint(mimeHint?: string): "webp" | "jpeg" | "png" | null {
  const base = (mimeHint ?? "").split(";")[0]?.trim().toLowerCase();
  if (base === "image/webp") return "webp";
  if (base === "image/jpeg" || base === "image/jpg") return "jpeg";
  if (base === "image/png") return "png";
  return null;
}

export async function compressMealPhotoBuffer(buffer: Buffer, mimeHint?: string): Promise<string> {
  if (!buffer.length) {
    throw new MealPhotoError("Uploaded meal photo is empty.", 400);
  }
  if (buffer.length > MAX_DOWNLOAD_BYTES) {
    throw new MealPhotoError("Uploaded meal photo exceeds the 8 MB limit.", 400);
  }

  try {
    const sharpMod = await import("sharp");
    const sharpFn = sharpMod.default;
    const out = await sharpFn(buffer)
      .rotate()
      .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
    return validateMealPhotoDataUrl(`data:image/webp;base64,${out.toString("base64")}`);
  } catch (err) {
    if (err instanceof MealPhotoError) throw err;
    const fallbackType = normalizeMimeHint(mimeHint);
    if (fallbackType && buffer.length <= MAX_FALLBACK_RAW_BYTES) {
      return validateMealPhotoDataUrl(`data:image/${fallbackType};base64,${buffer.toString("base64")}`);
    }
    throw new MealPhotoError("Could not decode or compress that meal photo.", 400);
  }
}

export async function fetchAndCompressOpenAiMealPhoto(
  downloadUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  if (!isAllowedOpenAiFileUrl(downloadUrl)) {
    throw new MealPhotoError("Photo download URL must use https on oaiusercontent.com.", 400);
  }
  const response = await fetcher(downloadUrl, {
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  if (!response.ok) {
    throw new MealPhotoError(`Failed to fetch photo from ChatGPT (${response.status}).`, 502);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("image/")) {
    throw new MealPhotoError("ChatGPT attachment must be an image file.", 400);
  }
  const contentLengthHeader = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_DOWNLOAD_BYTES) {
    throw new MealPhotoError("Uploaded meal photo exceeds the 8 MB limit.", 400);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  return compressMealPhotoBuffer(buffer, contentType);
}
