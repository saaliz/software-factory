// A bounded local byte log. Keep an active segment plus a fixed number of older segments.
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export function rotatingLog(file, { bytes = 1024 * 1024, segments = 4 } = {}) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || !Number.isSafeInteger(segments) || segments < 1 || segments > 100) throw Error('Invalid worker log bounds');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.closeSync(fs.openSync(file, 'a'));
  let size = fs.statSync(file).size;
  return chunk => {
    let rest = Buffer.from(chunk);
    while (rest.length) {
      if (size >= bytes) {
        for (let i = segments - 1; i >= 1; i--) {
          const from = i === 1 ? file : file + '.' + (i - 1);
          if (fs.existsSync(from)) fs.renameSync(from, file + '.' + i);
        }
        if (segments === 1) fs.truncateSync(file, 0);
        size = 0;
      }
      const count = Math.min(bytes - size, rest.length);
      fs.appendFileSync(file, rest.subarray(0, count));
      size += count;
      rest = rest.subarray(count);
    }
  };
}

// Parsing is independent of file rotation. Ignore oversized diagnostic lines and resume at the next newline.
export function lineReader(consume, maxBytes = 4 * 1024 * 1024) {
  const decoder = new StringDecoder('utf8');
  let pending = '', length = 0, skip = false;
  function add(part) {
    if (skip) return;
    length += Buffer.byteLength(part);
    if (length > maxBytes) { pending = ''; skip = true; }
    else pending += part;
  }
  function flush() {
    if (!skip && pending.trim()) consume(pending.trimEnd());
    pending = ''; length = 0; skip = false;
  }
  function write(text) {
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i++) { add(parts[i]); if (i < parts.length - 1) flush(); }
  }
  return { chunk(data) { write(decoder.write(data)); }, end() { write(decoder.end()); flush(); } };
}
