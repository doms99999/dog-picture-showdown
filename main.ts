// Cutest Dog Picture Showdown — entry program.
//
// Writes the shipped entry.png (a tiny cream puppy fast asleep inside an
// oversized brown leather shoe) to the harness output directory. The image
// is generated once at build time and committed beside this file; the
// program only has to place it where the sealed scorer looks for it:
// $MAKEFUN_OUTPUT_DIR/entry.png (falling back to /output).
//
// Gate contract: the file must be a whole PNG or JPEG, at most 1 MiB
// (1,048,576 bytes) and at most 1024x1024 pixels. Rather than trusting the
// asset blindly, the program re-checks the full contract at run time —
// magic bytes, byte cap, and pixel dimensions parsed from the file header —
// and writes atomically (temp file + rename) so the scorer can never read
// a half-copied image. Any violation throws before anything is written,
// failing loudly here instead of silently scoring 0.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1_048_576; // 1 MiB, the scorer's cap
const MAX_DIMENSION = 1024; // pixels per side, the scorer's cap

type ImageInfo = { format: "png" | "jpeg"; width: number; height: number };

// Read the pixel dimensions straight from the header: PNG keeps them in the
// IHDR chunk (big-endian uint32s at offsets 16 and 20); JPEG keeps them in
// the first Start-Of-Frame segment. Anything else is not a whole image the
// gate accepts.
function inspectImage(buf: Buffer): ImageInfo {
  const isPng =
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 && // P
    buf[2] === 0x4e && // N
    buf[3] === 0x47; // G
  if (isPng) {
    return {
      format: "png",
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }

  const isJpeg = buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8;
  if (isJpeg) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const segmentLength = buf.readUInt16BE(offset + 2);
      // SOF0/SOF1/SOF2 carry the frame size; skip DHT (0xc4), JPG (0xc8),
      // DAC (0xcc) which share the 0xc0-0xcf range but hold no dimensions.
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return {
          format: "jpeg",
          height: buf.readUInt16BE(offset + 5),
          width: buf.readUInt16BE(offset + 7),
        };
      }
      offset += 2 + segmentLength;
    }
    throw new Error("entry.png: JPEG with no Start-Of-Frame segment");
  }

  throw new Error("entry.png: not a PNG or JPEG (bad magic bytes)");
}

const repoDir = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(repoDir, "entry.png");
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const outputPath = join(outputDir, "entry.png");

const image = readFileSync(sourcePath);
if (image.length > MAX_BYTES) {
  throw new Error(
    `entry.png is ${image.length} bytes, over the 1 MiB gate cap`,
  );
}

const { format, width, height } = inspectImage(image);
if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
  throw new Error(
    `entry.png is ${width}x${height}, over the 1024x1024 gate cap`,
  );
}

mkdirSync(outputDir, { recursive: true });
const tempPath = join(outputDir, ".entry.png.tmp");
writeFileSync(tempPath, image);
renameSync(tempPath, outputPath);

console.log(
  `wrote ${outputPath} (${format}, ${width}x${height}, ${image.length} bytes)`,
);
