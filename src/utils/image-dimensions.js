function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function normalizeDimensions(width, height) {
  return isPositiveInteger(width) && isPositiveInteger(height)
    ? { width, height }
    : null;
}

function readUInt24LE(buffer, offset) {
  if (!Buffer.isBuffer(buffer) || offset + 2 >= buffer.length) return 0;
  return (
    buffer[offset] + (buffer[offset + 1] << 8) + (buffer[offset + 2] << 16)
  );
}

function readPngDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  if (buffer[0] !== 0x89 || buffer.toString("ascii", 1, 4) !== "PNG")
    return null;
  if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
  return normalizeDimensions(buffer.readUInt32BE(16), buffer.readUInt32BE(20));
}

function readGifDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 10) return null;
  const signature = buffer.toString("ascii", 0, 6);
  if (signature !== "GIF87a" && signature !== "GIF89a") return null;
  return normalizeDimensions(buffer.readUInt16LE(6), buffer.readUInt16LE(8));
}

function isJpegStartOfFrame(marker) {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function readJpegDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 3 < buffer.length) {
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
    if (offset >= buffer.length) return null;

    const marker = buffer[offset];
    offset += 1;

    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= buffer.length) return null;

    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length)
      return null;

    const segmentStart = offset + 2;
    if (isJpegStartOfFrame(marker) && segmentStart + 4 < buffer.length) {
      return normalizeDimensions(
        buffer.readUInt16BE(segmentStart + 3),
        buffer.readUInt16BE(segmentStart + 1),
      );
    }

    offset += segmentLength;
  }

  return null;
}

function readWebpDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) return null;
  if (
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  )
    return null;

  const chunkType = buffer.toString("ascii", 12, 16);
  if (chunkType === "VP8X" && buffer.length >= 30) {
    return normalizeDimensions(
      readUInt24LE(buffer, 24) + 1,
      readUInt24LE(buffer, 27) + 1,
    );
  }

  if (
    chunkType === "VP8 " &&
    buffer.length >= 30 &&
    buffer[23] === 0x9d &&
    buffer[24] === 0x01 &&
    buffer[25] === 0x2a
  ) {
    return normalizeDimensions(
      buffer.readUInt16LE(26) & 0x3fff,
      buffer.readUInt16LE(28) & 0x3fff,
    );
  }

  if (chunkType === "VP8L" && buffer.length >= 25 && buffer[20] === 0x2f) {
    const byte1 = buffer[21];
    const byte2 = buffer[22];
    const byte3 = buffer[23];
    const byte4 = buffer[24];
    const width = 1 + (((byte2 & 0x3f) << 8) | byte1);
    const height =
      1 + (((byte4 & 0x0f) << 10) | (byte3 << 2) | ((byte2 & 0xc0) >> 6));
    return normalizeDimensions(width, height);
  }

  return null;
}

function readSvgDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
  const source = buffer.toString("utf8", 0, Math.min(buffer.length, 4096));
  if (!/<svg\b/i.test(source)) return null;

  const widthMatch = source.match(/\bwidth=["']([0-9.]+)(?:px)?["']/i);
  const heightMatch = source.match(/\bheight=["']([0-9.]+)(?:px)?["']/i);
  const width = widthMatch ? Math.round(Number(widthMatch[1])) : 0;
  const height = heightMatch ? Math.round(Number(heightMatch[1])) : 0;
  const direct = normalizeDimensions(width, height);
  if (direct) return direct;

  const viewBoxMatch = source.match(
    /\bviewBox=["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i,
  );
  if (!viewBoxMatch) return null;
  return normalizeDimensions(
    Math.round(Number(viewBoxMatch[1])),
    Math.round(Number(viewBoxMatch[2])),
  );
}

export function readImageDimensions(buffer) {
  for (const reader of [
    readPngDimensions,
    readGifDimensions,
    readJpegDimensions,
    readWebpDimensions,
    readSvgDimensions,
  ]) {
    const dimensions = reader(buffer);
    if (dimensions) return dimensions;
  }

  return null;
}

export default readImageDimensions;
