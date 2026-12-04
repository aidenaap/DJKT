/**
 * Replaces Serato's GEOB frames in an MP3's ID3v2 tag and keeps every other frame byte for byte. Frames are written
 * the way Serato writes them (Latin-1 text fields), which general tag libraries do not do. ID3v2.3 and v2.4 tags
 * without unsynchronisation or an extended header are edited in place; other tags are refused, so the caller can
 * rewrite them with a tag library first.
 */

export interface GeobFrame {
  description: string;
  data: Buffer;
}

export class UnsupportedTagError extends Error {}

const PADDING = 1024;

const readSyncsafe = (b: Buffer, o: number) => ((b[o]! & 0x7f) << 21) | ((b[o + 1]! & 0x7f) << 14) | ((b[o + 2]! & 0x7f) << 7) | (b[o + 3]! & 0x7f);

function syncsafe(n: number): Buffer {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}

/** The description of a GEOB frame body, in any of the four ID3 text encodings. */
function geobDescription(body: Buffer): string {
  const encoding = body[0];
  const wide = encoding === 1 || encoding === 2;
  let o = body.indexOf(0, 1) + 1; // MIME type is always Latin-1
  const end = (from: number) => {
    if (!wide) return body.indexOf(0, from);
    for (let i = from; i + 1 < body.length; i += 2) if (body[i] === 0 && body[i + 1] === 0) return i;
    return -1;
  };
  const decode = (a: number, b: number) => {
    const slice = body.subarray(a, b);
    if (encoding === 3) return slice.toString('utf8');
    if (!wide) return slice.toString('latin1');
    const bigEndian = slice[0] === 0xfe || encoding === 2;
    const text = bigEndian ? Buffer.from(slice).swap16() : slice;
    return text.toString('utf16le').replace(/^﻿/, '');
  };
  const fileEnd = end(o);
  if (fileEnd < 0) return '';
  o = fileEnd + (wide ? 2 : 1);
  const descEnd = end(o);
  return descEnd < 0 ? '' : decode(o, descEnd);
}

function frame(version: number, id: string, body: Buffer): Buffer {
  const size = Buffer.alloc(4);
  if (version === 4) syncsafe(body.length).copy(size);
  else size.writeUInt32BE(body.length);
  return Buffer.concat([Buffer.from(id, 'latin1'), size, Buffer.alloc(2), body]);
}

function geob(version: number, { description, data }: GeobFrame): Buffer {
  const text = (s: string) => Buffer.from(`${s}\0`, 'latin1');
  return frame(version, 'GEOB', Buffer.concat([Buffer.from([0]), text('application/octet-stream'), text(''), text(description), data]));
}

/** The file with every GEOB frame whose description starts with "Serato " replaced by `frames`. */
export function replaceSeratoFrames(file: Buffer, frames: GeobFrame[]): Buffer {
  let version = 3;
  let body: Buffer = Buffer.alloc(0);
  let audio = file;
  if (file.toString('latin1', 0, 3) === 'ID3') {
    version = file[3]!;
    const flags = file[5]!;
    if (version < 3 || version > 4 || flags & 0xc0) throw new UnsupportedTagError('This ID3 tag version or layout is not edited in place.');
    const size = readSyncsafe(file, 6);
    body = file.subarray(10, 10 + size);
    audio = file.subarray(10 + size + (flags & 0x10 ? 10 : 0));
  }

  const kept: Buffer[] = [];
  for (let o = 0; o + 10 <= body.length; ) {
    const id = body.toString('latin1', o, o + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break; // padding
    const size = version === 4 ? readSyncsafe(body, o + 4) : body.readUInt32BE(o + 4);
    const whole = body.subarray(o, o + 10 + size);
    if (!(id === 'GEOB' && geobDescription(whole.subarray(10)).startsWith('Serato '))) kept.push(whole);
    o += 10 + size;
  }

  const content = Buffer.concat([...kept, ...frames.map((f) => geob(version, f))]);
  const header = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([version, 0, 0]), syncsafe(content.length + PADDING)]);
  return Buffer.concat([header, content, Buffer.alloc(PADDING), audio]);
}
