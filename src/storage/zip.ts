export type ZipInputFile = {
  name: string;
  data: string | Uint8Array;
};

export type ZipEntry = {
  name: string;
  data: Uint8Array;
};

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const UTF8_FLAG = 0x0800;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

export function crc32(data: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = (table[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * 압축하지 않은(STORE) 표준 ZIP 파일을 만든다. 외부 라이브러리 없이 브라우저·Node에서 동작.
 * 파일 이름은 UTF-8 플래그(bit 11)로 저장한다.
 */
export function createZip(files: readonly ZipInputFile[], date: Date = new Date()): Uint8Array {
  const { time, date: dosDate } = dosDateTime(date);
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  const seenNames = new Set<string>();
  let offset = 0;

  for (const file of files) {
    if (seenNames.has(file.name)) throw new Error(`ZIP에 같은 이름의 파일이 두 번 들어 있어요: ${file.name}`);
    seenNames.add(file.name);

    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL_SIG, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, UTF8_FLAG, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localChunks.push(local, dataBytes);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, CENTRAL_SIG, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, UTF8_FLAG, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralChunks.push(central);

    offset += local.length + dataBytes.length;
  }

  const centralDirectory = concatBytes(centralChunks);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralDirectory.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatBytes([...localChunks, centralDirectory, eocd]);
}

/**
 * 이 앱이 만든 ZIP(STORE, 비압축)을 읽는다.
 * 압축된 항목이나 암호화된 ZIP은 안내 문구와 함께 거부한다.
 */
export function readZip(input: Uint8Array): ZipEntry[] {
  const data = input;
  if (data.length < 22) throw new Error("ZIP 파일이 너무 작아요.");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  let eocdOffset = -1;
  const minOffset = Math.max(0, data.length - 22 - 65535);
  for (let i = data.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("ZIP 파일 형식이 아니에요.");

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralSize = view.getUint32(eocdOffset + 12, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  if (centralOffset + centralSize > data.length) throw new Error("ZIP 파일이 손상됐어요.");

  const entries: ZipEntry[] = [];
  let pointer = centralOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (pointer + 46 > data.length || view.getUint32(pointer, true) !== CENTRAL_SIG) {
      throw new Error("ZIP 파일의 중앙 목록이 손상됐어요.");
    }
    const flags = view.getUint16(pointer + 8, true);
    const method = view.getUint16(pointer + 10, true);
    const compSize = view.getUint32(pointer + 20, true);
    const nameLen = view.getUint16(pointer + 28, true);
    const extraLen = view.getUint16(pointer + 30, true);
    const commentLen = view.getUint16(pointer + 32, true);
    const localOffset = view.getUint32(pointer + 42, true);
    const nameStart = pointer + 46;
    if (nameStart + nameLen > data.length) throw new Error("ZIP 파일이 손상됐어요.");
    const name = decoder.decode(data.subarray(nameStart, nameStart + nameLen));

    if ((flags & 0x1) !== 0) {
      throw new Error("암호화된 ZIP 파일은 읽을 수 없어요.");
    }
    if (method !== 0) {
      throw new Error("압축된 ZIP 파일은 읽을 수 없어요. 이 앱에서 내보낸 ZIP 백업만 가져올 수 있어요.");
    }
    if (localOffset + 30 > data.length || view.getUint32(localOffset, true) !== LOCAL_SIG) {
      throw new Error("ZIP 파일의 항목이 손상됐어요.");
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > data.length) throw new Error("ZIP 파일의 데이터가 손상됐어요.");
    entries.push({ name, data: data.slice(dataStart, dataStart + compSize) });

    pointer = nameStart + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function isZipBytes(data: Uint8Array): boolean {
  return data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && (data[2] === 0x03 || data[2] === 0x05);
}
