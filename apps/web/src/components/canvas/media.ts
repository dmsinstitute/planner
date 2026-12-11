/** Files → data URLs for canvas containers (images are downscaled). */

export const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1800;

export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = src;
  });
}

/** Returns a (possibly downscaled) data URL and natural size. */
export async function imageFileToDataUrl(
  file: Blob,
): Promise<{ src: string; width: number; height: number }> {
  const raw = await readAsDataUrl(file);
  const img = await loadImage(raw);
  const { naturalWidth: w, naturalHeight: h } = img;
  // Keep GIFs (animation) and small images untouched.
  if (file.type === "image/gif" || Math.max(w, h) <= MAX_IMAGE_EDGE) {
    return { src: raw, width: w, height: h };
  }
  const scale = MAX_IMAGE_EDGE / Math.max(w, h);
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { src: raw, width: w, height: h };
  ctx.drawImage(img, 0, 0, cw, ch);
  const type = file.type === "image/png" ? "image/png" : "image/webp";
  return { src: canvas.toDataURL(type, 0.86), width: cw, height: ch };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function pickFiles(accept: string, capture?: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = !capture;
    if (capture) input.setAttribute("capture", capture);
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

export function downloadDataUrl(name: string, src: string) {
  const a = document.createElement("a");
  a.href = src;
  a.download = name;
  a.click();
}
