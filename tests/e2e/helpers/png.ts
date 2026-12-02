import { inflateSync } from 'node:zlib';

/*
 * Screenshots read in Node (lifted from Planet Golf). Decoding in the page with createImageBitmap
 * and a 2D canvas took about 3 s an image at phone size on the container's Chromium, because the
 * page's main thread is also busy drawing on software GL. Decoding here takes a few tens of ms and
 * leaves the page alone.
 */

/** A decoded screenshot: `rgb` holds 3 bytes a pixel, row by row. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly rgb: Uint8Array;
}

/**
 * Decodes a PNG screenshot. Playwright's screenshots are 8-bit RGB or RGBA and not interlaced,
 * and anything else is refused rather than misread. Alpha is dropped: a screenshot is opaque.
 */
export function decodePng(png: Buffer): Picture {
  if (png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error('Not a PNG');
  }
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      const colourType = data[9];
      if (depth !== 8 || (colourType !== 2 && colourType !== 6) || data[12] !== 0) {
        throw new Error(
          `A PNG of depth ${depth}, colour type ${colourType}, interlace ${data[12]}`,
        );
      }
      channels = colourType === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('A PNG whose data is the wrong size');
  const rgb = new Uint8Array(width * height * 3);
  let prev = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? row[i - channels] : 0;
      const up = prev[i];
      const upLeft = i >= channels ? prev[i - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        // Paeth: whichever of left, up and up-left is nearest to left + up - upLeft.
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) throw new Error(`A PNG row with filter ${filter}`);
      row[i] = (line[i] + predictor) & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      rgb.set(row.subarray(x * channels, x * channels + 3), (y * width + x) * 3);
    }
    [prev, row] = [row, prev];
  }
  return { width, height, rgb };
}

/** Whether the pixel at (x, y) is exactly `colour` (0xRRGGBB). */
export function isColour(picture: Picture, x: number, y: number, colour: number): boolean {
  const i = (y * picture.width + x) * 3;
  return ((picture.rgb[i] << 16) | (picture.rgb[i + 1] << 8) | picture.rgb[i + 2]) === colour;
}

/** The share of the picture's pixels that are exactly `colour`. */
export function colourShare(picture: Picture, colour: number): number {
  let count = 0;
  for (let y = 0; y < picture.height; y += 1) {
    for (let x = 0; x < picture.width; x += 1) if (isColour(picture, x, y, colour)) count += 1;
  }
  return count / (picture.width * picture.height);
}

/** How many pixels within `radius` of (cx, cy), all in image px, are exactly `colour`. */
export function colourNear(
  picture: Picture,
  colour: number,
  cx: number,
  cy: number,
  radius: number,
): number {
  let count = 0;
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(picture.height - 1, Math.ceil(cy + radius));
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(picture.width - 1, Math.ceil(cx + radius));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const near = (x - cx) * (x - cx) + (y - cy) * (y - cy) <= radius * radius;
      if (near && isColour(picture, x, y, colour)) count += 1;
    }
  }
  return count;
}
