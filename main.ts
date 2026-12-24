// Whitespace Squeezer: fastest Node 22 normalizer.
//
// Reads the one file in the input directory and writes the normalized
// bytes to the output directory under the same id. A blank is a space
// (0x20) or a tab (0x09) and nothing else; a line ends at LF (0x0A)
// and nowhere else. Every run of blanks inside a line becomes one
// space; a run at either end of a line is removed. Every other byte
// (UTF-8 sequences, BOM, VT, FF, Unicode spaces, ...) is copied
// exactly as read, and the LFs stay exactly as they are.
//
// Method: one pass over the bytes, compacting in place (the output
// is never longer than the input, so the write pointer never passes
// the read pointer). The buffer carries two sentinel bytes past the
// end (LF, then NUL) so the inner loops need no bounds checks.
// Phase A scans without writing while the text is already normalized
// (clean prefixes cost a pure scan); at the first run that must
// change, phase B takes over and copies. State is one number:
// 0 = start of line, 1 = line has content, 2 = a space is owed if
// more content follows on this line. The pass lives in its own
// function so the JIT can optimize the loops as one hot unit.
const fs = require('node:fs');

function squeeze(buf, n) {
  let w = 0;
  let r = 0;
  let state = 0;

  // Phase A: scan-only while nothing needs to change (w === r).
  phaseA:
  while (r < n) {
    const c = buf[r];
    if (c > 32) {
      while (buf[r] > 32) r++;
      state = 1;
      const d = buf[r];
      if (d === 32 && buf[r + 1] > 32) { r++; continue; }
      if (d === 10 && r < n) { r++; state = 0; continue; }
      if (d === 32 || d === 9) break phaseA;
      // An ordinary byte below 0x21 (VT, FF, ...): loop top copies it.
    } else if (c === 32 || c === 9) {
      break phaseA;
    } else if (c === 10) {
      state = 0;
      do { r++; } while (buf[r] === 10);
      if (r > n) r = n;
    } else {
      state = 1;
      r++;
    }
  }
  w = r;

  // Phase B: compacting copy loop.
  while (r < n) {
    const c = buf[r];
    if (c > 32) {
      if (state === 2) buf[w++] = 32;
      do {
        buf[w++] = buf[r++];
        if (buf[r] <= 32) break;
        buf[w++] = buf[r++];
        if (buf[r] <= 32) break;
        buf[w++] = buf[r++];
        if (buf[r] <= 32) break;
        buf[w++] = buf[r++];
      } while (buf[r] > 32);
      state = 1;
      const d = buf[r];
      if (d === 32) {
        if (buf[r + 1] > 32) { buf[w++] = 32; r++; continue; }
        state = 2;
        r++;
        while (buf[r] === 32 || buf[r] === 9) {
          r++;
          if (buf[r] !== 32 && buf[r] !== 9) break;
          r++;
        }
        continue;
      }
      if (d === 9) {
        state = 2;
        r++;
        while (buf[r] === 32 || buf[r] === 9) {
          r++;
          if (buf[r] !== 32 && buf[r] !== 9) break;
          r++;
        }
        continue;
      }
      if (d === 10 && r < n) { buf[w++] = 10; r++; state = 0; continue; }
    } else if (c === 32 || c === 9) {
      if (state === 1) state = 2;
      r++;
      while (buf[r] === 32 || buf[r] === 9) {
        r++;
        if (buf[r] !== 32 && buf[r] !== 9) break;
        r++;
      }
    } else if (c === 10) {
      state = 0;
      do { buf[w++] = 10; r++; } while (buf[r] === 10);
      if (r > n) { r = n; w--; }
    } else {
      if (state === 2) buf[w++] = 32;
      buf[w++] = c;
      state = 1;
      r++;
    }
  }
  return w;
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir)[0];
const inPath = inDir + '/' + name;
const outPath = outDir + '/' + name.slice(0, -3) + '.out';

const fd = fs.openSync(inPath, 'r');
const n = fs.fstatSync(fd).size;
const buf = Buffer.allocUnsafe(n + 2);
let got = 0;
while (got < n) got += fs.readSync(fd, buf, got, n - got, got);
fs.closeSync(fd);
buf[n] = 10;
buf[n + 1] = 0;

const w = squeeze(buf, n);
fs.writeFileSync(outPath, buf.subarray(0, w));
try { fs.chmodSync(outPath, 0o644); } catch (e) { /* output file only */ }
