/**
 * Minimal zero-dependency ZIP archive builder (STORE method, CRC-32 verified).
 * Generates valid .zip files fully in-browser for batch customer exports.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()): { time: number; dateVal: number } {
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f);
  const year = Math.max(1980, date.getFullYear()) - 1980;
  const dateVal = ((year & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time, dateVal };
}

export function createZipBlob(entries: ZipEntry[]): Blob {
  const enc = new TextEncoder();
  const { time, dateVal } = dosDateTime();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const centralDirs: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);
    const size = data.length;

    // Local file header (30 bytes + name)
    const localBuf = new ArrayBuffer(30 + nameBytes.length);
    const localView = new DataView(localBuf);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true); // version needed
    localView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    localView.setUint16(8, 0, true); // STORE (uncompressed)
    localView.setUint16(10, time, true);
    localView.setUint16(12, dateVal, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, size, true);
    localView.setUint32(22, size, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    const localBytes = new Uint8Array(localBuf);
    localBytes.set(nameBytes, 30);

    const dataCopy = new Uint8Array(data.length);
    dataCopy.set(data);

    chunks.push(localBytes, dataCopy);

    // Central directory header (46 bytes + name)
    const cdBuf = new ArrayBuffer(46 + nameBytes.length);
    const cdView = new DataView(cdBuf);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, 0x0800, true);
    cdView.setUint16(10, 0, true);
    cdView.setUint16(12, time, true);
    cdView.setUint16(14, dateVal, true);
    cdView.setUint32(16, crc, true);
    cdView.setUint32(20, size, true);
    cdView.setUint32(24, size, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint16(30, 0, true);
    cdView.setUint16(32, 0, true);
    cdView.setUint16(34, 0, true);
    cdView.setUint16(36, 0, true);
    cdView.setUint32(38, 0, true);
    cdView.setUint32(42, offset, true);
    const cdBytes = new Uint8Array(cdBuf);
    cdBytes.set(nameBytes, 46);
    centralDirs.push(cdBytes);

    offset += localBytes.length + dataCopy.length;
  }

  let cdSize = 0;
  for (const cd of centralDirs) cdSize += cd.length;

  // End of central directory record (22 bytes)
  const eocdBuf = new ArrayBuffer(22);
  const eocdView = new DataView(eocdBuf);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  return new Blob([...chunks, ...centralDirs, new Uint8Array(eocdBuf)], {
    type: "application/zip",
  });
}
