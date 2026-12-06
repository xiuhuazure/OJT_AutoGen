/** Reads pixel dimensions from PNG/JPEG/GIF headers (no decoding). */
export function imageSize(bytes: Uint8Array): { width: number; height: number; type: 'png' | 'jpg' | 'gif' } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20), type: 'png' };
  }
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8), type: 'gif' };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], type: 'jpg' };
      }
      i += 2 + len;
    }
  }
  return null;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function dataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${toBase64(bytes)}`;
}

/** Fit an image to a max width/height in points, keeping aspect ratio. */
export function fitImage(bytes: Uint8Array, maxWidthPt: number, maxHeightPt: number): { width: number; height: number } {
  const s = imageSize(bytes);
  if (!s || !s.width || !s.height) return { width: maxWidthPt, height: maxWidthPt * 0.6 };
  const scale = Math.min(maxWidthPt / s.width, maxHeightPt / s.height, 1e9);
  return { width: s.width * scale, height: s.height * scale };
}
