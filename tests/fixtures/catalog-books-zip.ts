import { crc32, deflateRawSync } from "node:zlib";

export type ZipEntry = {
  name: string;
  data: Buffer;
  level?: number;
  localName?: string;
  zip64ExtraFault?: "short" | "missing";
  centralLengthOverrun?: "name" | "extra" | "comment";
};

export type ZipOptions = { zip64?: boolean; comment?: Buffer };

const ZIP64_SENTINEL = 0xffffffff;
const DOS_DATE = ((2026 - 1980) << 9) | (7 << 5) | 30;

function zip64Extra(...values: number[]) {
  const extra = Buffer.alloc(4 + values.length * 8);
  extra.writeUInt16LE(1, 0);
  extra.writeUInt16LE(values.length * 8, 2);
  values.forEach((value, index) => extra.writeBigUInt64LE(BigInt(value), 4 + index * 8));
  return extra;
}

export function fixtureZip(entries: ZipEntry[], { zip64 = false, comment = Buffer.alloc(0) }: ZipOptions = {}): Blob {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  const version = zip64 ? 45 : 20;
  let offset = 0;
  let directorySize = 0;

  for (const { name, data, level, localName = name, zip64ExtraFault, centralLengthOverrun } of entries) {
    const filename = Buffer.from(name);
    const localFilename = Buffer.from(localName);
    const compressed = deflateRawSync(data, { level });
    const crc = crc32(data);
    const sizes = zip64 ? zip64Extra(data.length, compressed.length) : Buffer.alloc(0);
    const metadata = zip64 && zip64ExtraFault !== "missing" ? zip64Extra(data.length, compressed.length, offset) : Buffer.alloc(0);
    // Move the compressed size and local offset out of the ZIP64 field and into the entry comment.
    const entryCommentLength = zip64 && zip64ExtraFault === "short" ? 16 : 0;
    if (entryCommentLength) metadata.writeUInt16LE(8, 2);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(version, 4);
    local.writeUInt16LE(8, 8); // DEFLATE
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(zip64 ? ZIP64_SENTINEL : compressed.length, 18);
    local.writeUInt32LE(zip64 ? ZIP64_SENTINEL : data.length, 22);
    local.writeUInt16LE(localFilename.length, 26);
    local.writeUInt16LE(sizes.length, 28);
    files.push(local, localFilename, sizes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(version, 4);
    central.writeUInt16LE(version, 6);
    central.writeUInt16LE(8, 10); // DEFLATE
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(zip64 ? ZIP64_SENTINEL : compressed.length, 20);
    central.writeUInt32LE(zip64 ? ZIP64_SENTINEL : data.length, 24);
    central.writeUInt16LE(filename.length + Number(centralLengthOverrun === "name"), 28);
    central.writeUInt16LE(metadata.length - entryCommentLength + Number(centralLengthOverrun === "extra"), 30);
    central.writeUInt16LE(entryCommentLength + Number(centralLengthOverrun === "comment"), 32);
    central.writeUInt32LE(zip64 ? ZIP64_SENTINEL : offset, 42);
    directory.push(central, filename, metadata);
    directorySize += central.length + filename.length + metadata.length;
    offset += local.length + localFilename.length + sizes.length + compressed.length;
  }

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : entries.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  end.writeUInt32LE(zip64 ? ZIP64_SENTINEL : directorySize, 12);
  end.writeUInt32LE(zip64 ? ZIP64_SENTINEL : offset, 16);
  end.writeUInt16LE(comment.length, 20);
  if (!zip64) return new Blob([...files, ...directory, end, comment]);

  const zip64End = Buffer.alloc(56);
  zip64End.writeUInt32LE(0x06064b50, 0);
  zip64End.writeBigUInt64LE(44n, 4);
  zip64End.writeUInt16LE(version, 12);
  zip64End.writeUInt16LE(version, 14);
  zip64End.writeBigUInt64LE(BigInt(entries.length), 24);
  zip64End.writeBigUInt64LE(BigInt(entries.length), 32);
  zip64End.writeBigUInt64LE(BigInt(directorySize), 40);
  zip64End.writeBigUInt64LE(BigInt(offset), 48);

  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + directorySize), 8);
  locator.writeUInt32LE(1, 16);
  return new Blob([...files, ...directory, zip64End, locator, end, comment]);
}
