export const MAX_MEAL_PHOTO_DATA_URL_CHARS = 700_000;
const MAX_DOWNLOAD_BYTES = 12_000_000;
const MAX_FALLBACK_RAW_BYTES = 500_000;

export interface CompressedMealPhoto {
  dataUrl: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  byteLength: number;
}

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
    throw new MealPhotoError("Meal photo is too large after compression (max ~520 KB).", 400);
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
  return (
    host === "oaiusercontent.com" ||
    host.endsWith(".oaiusercontent.com") ||
    host === "openai.com" ||
    host.endsWith(".openai.com") ||
    host.endsWith(".blob.core.windows.net")
  );
}

function normalizeMimeHint(mimeHint?: string): "webp" | "jpeg" | "png" | null {
  const base = (mimeHint ?? "").split(";")[0]?.trim().toLowerCase();
  if (base === "image/webp") return "webp";
  if (base === "image/jpeg" || base === "image/jpg") return "jpeg";
  if (base === "image/png") return "png";
  return null;
}

export async function compressMealPhotoBuffer(buffer: Buffer, mimeHint?: string): Promise<CompressedMealPhoto> {
  if (!buffer.length) {
    throw new MealPhotoError("Uploaded meal photo is empty.", 400);
  }
  if (buffer.length > MAX_DOWNLOAD_BYTES) {
    throw new MealPhotoError("Uploaded meal photo exceeds the 12 MB limit.", 400);
  }

  try {
    const sharpMod = await import("sharp");
    const sharpFn = sharpMod.default;
    const { data, info } = await sharpFn(buffer)
      .rotate()
      .resize({ width: 1080, height: 1080, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    const dataUrl = validateMealPhotoDataUrl(`data:image/webp;base64,${data.toString("base64")}`);
    return {
      dataUrl,
      mimeType: "image/webp",
      width: info.width ?? null,
      height: info.height ?? null,
      byteLength: info.size ?? data.length,
    };
  } catch (err) {
    if (err instanceof MealPhotoError) throw err;
    const fallbackType = normalizeMimeHint(mimeHint);
    if (fallbackType && buffer.length <= MAX_FALLBACK_RAW_BYTES) {
      const dataUrl = validateMealPhotoDataUrl(`data:image/${fallbackType};base64,${buffer.toString("base64")}`);
      return {
        dataUrl,
        mimeType: `image/${fallbackType}`,
        width: null,
        height: null,
        byteLength: buffer.length,
      };
    }
    throw new MealPhotoError("Could not decode or compress that meal photo.", 400);
  }
}

export async function compressMealPhotoDataUrl(dataUrl: string): Promise<CompressedMealPhoto> {
  const match = dataUrl.trim().match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new MealPhotoError("Invalid image data URL. Expected base64-encoded image.", 400);
  }
  const mime = match[1].toLowerCase();
  const cleanB64 = match[2].replace(/\s+/g, "");
  const buffer = Buffer.from(cleanB64, "base64");
  if (!buffer.length || buffer.length > MAX_DOWNLOAD_BYTES) {
    throw new MealPhotoError("Uploaded meal photo is empty or exceeds the 12 MB limit.", 400);
  }
  return compressMealPhotoBuffer(buffer, mime);
}

export async function fetchAndCompressOpenAiMealPhoto(
  downloadUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<CompressedMealPhoto> {
  let currentUrl = downloadUrl;
  let response: Response | null = null;
  for (let hops = 0; hops < 4; hops++) {
    if (!isAllowedOpenAiFileUrl(currentUrl)) {
      throw new MealPhotoError("Photo download URL must use https on an allowed OpenAI file host.", 400);
    }
    response = await fetcher(currentUrl, {
      signal: AbortSignal.timeout(12_000),
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new MealPhotoError(`ChatGPT file redirect missing location (${response.status}).`, 502);
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    break;
  }

  if (!response || !response.ok) {
    throw new MealPhotoError(`Failed to fetch photo from ChatGPT (${response?.status ?? 502}).`, 502);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("image/")) {
    throw new MealPhotoError("ChatGPT attachment must be an image file.", 400);
  }
  const contentLengthHeader = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_DOWNLOAD_BYTES) {
    throw new MealPhotoError("Uploaded meal photo exceeds the 12 MB limit.", 400);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  return compressMealPhotoBuffer(buffer, contentType);
}
