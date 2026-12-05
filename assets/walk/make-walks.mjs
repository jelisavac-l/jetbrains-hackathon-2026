// Builds walking animations for the four pixel-art mascots.
// Reads the original SVGs (assets/*.svg), rebuilds each walk frame on the
// same pixel grid, and writes:
//   <name>-walk.svg        animated SVG (loops on its own, use it as <img>)
//   <name>-walk-sheet.svg  one walk cycle as a horizontal sprite sheet
//   png/<name>-walk-sheet.png      the same sheet as PNG, 1 px per art pixel (scale it up without smoothing)
//   png/<name>-walk-sheet@4x.png   the same sheet as PNG, 4 px per art pixel
//   gif/<name>-walk-left.gif       animated GIF, 4x, facing left (same loop as the animated SVG)
//   gif/<name>-walk-right.gif      animated GIF, 4x, facing right
//   walk.json              frame size, frame count, timing and file names per mascot
// Usage: node assets/walk/make-walks.mjs [assetsDir] [outDir]
// (defaults: the folder above this script, and this script's folder). Needs only Node, no packages.
// Set ASCII=1 to print every frame as letters, one per pixel, for checking edits.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.argv[2] ?? path.join(here, '..'));
const OUT = path.resolve(process.argv[3] ?? here);

// Every frame is W x H art pixels; the feet stand on the bottom row.
const W = 22, H = 18, GROUND = H - 1;
const SCALE = 10; // default display size: 10 screen px per art pixel

// One letter per colour of the mascot palette.
const PAL = {
  k: '#000000', w: '#ffffff', b: '#087cfa', p: '#6b57ff', y: '#fcf84a', a: '#fdb60d', o: '#fc801d',
  r: '#fe2857', m: '#dd1265', g: '#21d789', l: '#3dea62', P: '#ff45ed', c: '#07c3f2', G: '#7d7d7d',
};
const SYM = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [v, k]));
SYM['#fff'] = 'w';

// ---------- pixel grid ----------
class Grid {
  constructor(m) { this.m = new Map(m ?? []); }
  static key(r, c) { return r + ',' + c; }
  get(r, c) { return this.m.get(Grid.key(r, c)); }
  set(r, c, v) { if (v) this.m.set(Grid.key(r, c), v); else this.m.delete(Grid.key(r, c)); return this; }
  clone() { return new Grid(this.m); }
  each(fn) { for (const [k, v] of this.m) { const [r, c] = k.split(',').map(Number); fn(r, c, v); } }
  // rows of letters; '.' or ' ' keeps what is there, '_' erases
  paint(rows, r0 = 0, c0 = 0) {
    rows.forEach((row, i) => [...row].forEach((ch, j) => {
      if (ch !== '.' && ch !== ' ') this.set(r0 + i, c0 + j, ch === '_' ? null : ch);
    }));
    return this;
  }
  // move the pixels inside rows r0..r1, cols c0..c1 by (dr, dc)
  shift(r0, r1, c0, c1, dr, dc) {
    const moved = [];
    this.each((r, c, v) => { if (r >= r0 && r <= r1 && c >= c0 && c <= c1) moved.push([r, c, v]); });
    moved.forEach(([r, c]) => this.set(r, c, null));
    moved.forEach(([r, c, v]) => this.set(r + dr, c + dc, v));
    return this;
  }
  // stretch: row r is doubled and everything above it moves up one row
  dupRow(r) {
    const g = new Grid();
    this.each((rr, c, v) => { if (rr < r) g.set(rr - 1, c, v); else if (rr === r) { g.set(r - 1, c, v); g.set(r, c, v); } else g.set(rr, c, v); });
    return g;
  }
  // squash: row r is removed and everything above it moves down one row
  delRow(r) {
    const g = new Grid();
    this.each((rr, c, v) => { if (rr < r) g.set(rr + 1, c, v); else if (rr > r) g.set(rr, c, v); });
    return g;
  }
  dropRows(from) { const g = new Grid(); this.each((r, c, v) => { if (r < from) g.set(r, c, v); }); return g; }
}

const rowsGrid = rows => new Grid().paint(rows);

// Read a mascot SVG made of equal squares into a Grid (row 0 / col 0 = top-left pixel).
function readSprite(file) {
  const s = fs.readFileSync(path.join(SRC, file), 'utf8');
  const styles = Object.fromEntries([...s.matchAll(/\.(cls-\d+)\s*\{\s*fill:\s*(#[0-9a-fA-F]+);/g)].map(m => [m[1], m[2].toLowerCase()]));
  const rects = [...s.matchAll(/<rect(?: class="(cls-\d+)")? x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)];
  const step = parseFloat(rects[0][4]);
  const x0 = Math.min(...rects.map(m => +m[2])), y0 = Math.min(...rects.map(m => +m[3]));
  const g = new Grid();
  for (const [, cls, x, y] of rects) {
    const hex = cls ? styles[cls] : '#000000';
    if (!SYM[hex]) throw new Error(`${file}: colour ${hex} is not in the palette`);
    g.set(Math.round((y - y0) / step), Math.round((x - x0) / step), SYM[hex]);
  }
  return g;
}

// Put layers on a W x H canvas. Each layer: [grid, rowOffset, colOffset]; later layers paint over earlier ones.
function compose(...layers) {
  const g = new Grid();
  for (const [src, dr, dc] of layers) src.each((r, c, v) => g.set(r + dr, c + dc, v));
  g.each((r, c) => { if (r < 0 || r >= H || c < 0 || c >= W) throw new Error(`pixel ${r},${c} is outside the ${W}x${H} frame`); });
  return g;
}

// Legs are drawn as rows whose last row is the ground.
const legsLayer = (rows, ox) => [rowsGrid(rows), GROUND - rows.length + 1, ox];

// ---------- the mascots ----------
// Each one returns { cycle: [frame(opts)], frameMs, blinkFrame } where frame(opts) builds one frame.
// opts.blink closes the eyes; the animated SVG uses it once every few cycles.

// Duck: waddles with a head bob, little orange feet and a flicking tail.
function patkica(src) {
  const ox = 3, bottom = 14;
  const tailUp = g => g.clone().paint(['.bb.', '.yyb'], 5, 11);
  const headFwd = g => g.clone().shift(0, 6, 0, 10, 0, -1);
  const blink = g => g.clone().paint(['yyyy', 'yyyy', 'yyyy'], 2, 4).paint(['kkk'], 3, 5);
  const legs = {
    down: ['....o....o', '..ooo..ooo'],
    nearUp: ['....o....o', '.ooo.....o', '.......ooo'],
    farUp: ['....o....o', '....o.ooo.', '..ooo.....'],
  };
  const pose = (bodyFx, bob, leg) => o => {
    let b = o.blink ? blink(src) : src;
    b = bodyFx(b);
    return compose(legsLayer(leg, ox), [b, GROUND - 2 - bottom + bob, ox]);
  };
  return {
    frameMs: 150,
    cycle: [pose(tailUp, 0, legs.down), pose(headFwd, -1, legs.nearUp), pose(tailUp, 0, legs.down), pose(headFwd, -1, legs.farUp)],
  };
}

// Frog: hops along with squash and stretch.
function zabica(src) {
  const ox = 2, bottom = 14;
  const blink = g => g.clone().paint(['bb', 'kk'], 2, 6);
  const squash = g => g.delRow(8);
  const stretch = g => g.dupRow(11);
  const pose = (fx, lift) => o => {
    const b = fx(o.blink ? blink(src) : src);
    return compose([b, GROUND - bottom - lift, ox]);
  };
  const id = g => g;
  return {
    frameMs: 80,
    cycle: [pose(id, 0), pose(squash, 0), pose(stretch, 0), pose(stretch, 2), pose(id, 3), pose(id, 3), pose(id, 1), pose(squash, 0)],
  };
}

// Fox: bouncy trot, legs spreading and gathering, tail swishing.
function lisica(src) {
  const ox = 1, bottom = 12;
  const body = src.dropRows(13);
  const swish = g => g.clone().shift(3, 6, 15, 19, 0, 1).paint(['p'], 5, 15).paint(['o'], 6, 15);
  const blink = g => g.clone().paint(['oo', 'kk'], 3, 6);
  const legs = {
    spread: ['..pmp.pmpmpppmp', '..ppp.ppppp.ppp'],
    gatherA: ['...pmpmpppmpmp', '...pmppp.pmppp', '...ppp...ppp'],
    gatherB: ['...pmpmpppmpmp', '...pppmp.pppmp', '.....ppp...ppp'],
  };
  const pose = (fx, bob, leg) => o => {
    const b = fx(o.blink ? blink(body) : body);
    return compose(legsLayer(leg, ox), [b, GROUND - 2 - bottom + bob, ox]);
  };
  const id = g => g;
  return {
    frameMs: 140,
    cycle: [pose(id, 0, legs.spread), pose(swish, -1, legs.gatherA), pose(id, 0, legs.spread), pose(swish, -1, legs.gatherB)],
  };
}

// Parrot: waddles on grey feet with a head bob, tail bouncing behind.
function papagaj(src) {
  const ox = 2, bottom = 14;
  const tailDown = g => g.clone().paint(['pyyp', '.pp.'], 13, 13);
  const headFwd = g => g.clone().shift(0, 5, 0, 16, 0, -1).paint(['p'], 5, 11);
  const step = g => headFwd(tailDown(g));
  const blink = g => g.clone().paint(['ww', 'kk'], 2, 4);
  const legs = {
    down: ['......G..G', '.....GG.GG'],
    nearUp: ['......G..G', '....GG...G', '........GG'],
    farUp: ['......G..G', '......G.GG', '.....GG...'],
  };
  const pose = (fx, bob, leg) => o => {
    const b = fx(o.blink ? blink(src) : src);
    return compose(legsLayer(leg, ox), [b, GROUND - 2 - bottom + bob, ox]);
  };
  const id = g => g;
  return {
    frameMs: 150,
    cycle: [pose(id, 0, legs.down), pose(step, -1, legs.nearUp), pose(id, 0, legs.down), pose(step, -1, legs.farUp)],
  };
}

const MASCOTS = [
  { name: 'patkica', label: 'Duck', file: 'patkica.svg', build: patkica },
  { name: 'zabica', label: 'Frog', file: 'zabica.svg', build: zabica },
  { name: 'lisica', label: 'Fox', file: 'lisica.svg', build: lisica },
  { name: 'papagaj', label: 'Parrot', file: 'papagaj-05.svg', build: papagaj },
];

// ---------- SVG output ----------
// One <path> per colour; horizontal runs of a colour become one rectangle.
function framePaths(g) {
  const rows = new Map();
  g.each((r, c, v) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push([c, v]); });
  const byColour = {};
  for (const [r, cells] of [...rows].sort((a, b) => a[0] - b[0])) {
    cells.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < cells.length;) {
      let j = i;
      while (j + 1 < cells.length && cells[j + 1][0] === cells[j][0] + 1 && cells[j + 1][1] === cells[i][1]) j++;
      const n = j - i + 1;
      byColour[cells[i][1]] = (byColour[cells[i][1]] ?? '') + `M${cells[i][0]} ${r}h${n}v1h-${n}z`;
      i = j + 1;
    }
  }
  return Object.entries(byColour).map(([s, d]) => `<path fill="${PAL[s]}" d="${d}"/>`).join('');
}

function svgDoc({ name, label, width, frames, strip, css }) {
  const defs = frames.map((g, i) => `<g id="${name}-f${i}">${framePaths(g)}</g>`).join('\n');
  const uses = strip.map((fi, k) => `<use href="#${name}-f${fi}" x="${k * W}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${H}" width="${width * SCALE}" height="${H * SCALE}" shape-rendering="crispEdges" role="img" aria-label="${label}">
<title>${label}</title>
${css ? `<style>${css}</style>\n` : ''}<defs>
<clipPath id="${name}-clip"><rect width="${width}" height="${H}"/></clipPath>
${defs}
</defs>
<g clip-path="url(#${name}-clip)"><g class="${name}-strip">${uses}</g></g>
</svg>
`;
}

// ---------- PNG and GIF output ----------
// Colour index 0 is transparent; index i is the i-th palette colour.
const PAL_KEYS = Object.keys(PAL);
const RGB = [[0, 0, 0], ...PAL_KEYS.map(k => [1, 3, 5].map(i => parseInt(PAL[k].slice(i, i + 2), 16)))];

// Frames side by side, `scale` screen px per art pixel; `flip` mirrors each frame to face right.
function raster(frames, scale, flip = false) {
  const w = frames.length * W * scale, h = H * scale, idx = new Uint8Array(w * h);
  frames.forEach((g, f) => g.each((r, c, v) => {
    const i = PAL_KEYS.indexOf(v) + 1, x0 = (f * W + (flip ? W - 1 - c : c)) * scale;
    for (let dy = 0; dy < scale; dy++) idx.fill(i, (r * scale + dy) * w + x0, (r * scale + dy) * w + x0 + scale);
  }));
  return { w, h, idx };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
// Indexed-colour PNG with a transparent index 0.
function png({ w, h, idx }) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) raw.set(idx.subarray(y * w, (y + 1) * w), y * (w + 1) + 1); // filter byte 0 per row
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3; // 8-bit palette indices
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr),
    pngChunk('PLTE', Buffer.from(RGB.flat())), pngChunk('tRNS', Buffer.from([0])),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// GIF image data: LZW codes packed LSB-first, in sub-blocks of at most 255 bytes.
function lzw(indices, minCodeSize) {
  const clear = 1 << minCodeSize, eoi = clear + 1, bytes = [];
  let codeSize = minCodeSize + 1, next = eoi + 1, table = new Map(), acc = 0, bits = 0;
  const emit = code => { acc |= code << bits; bits += codeSize; while (bits >= 8) { bytes.push(acc & 0xff); acc >>>= 8; bits -= 8; } };
  emit(clear);
  let cur = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = (cur << 8) | k, found = table.get(key);
    if (found !== undefined) { cur = found; continue; }
    emit(cur);
    if (next === 4096) { emit(clear); table = new Map(); next = eoi + 1; codeSize = minCodeSize + 1; }
    else { if (next >= 1 << codeSize) codeSize++; table.set(key, next++); }
    cur = k;
  }
  emit(cur); emit(eoi);
  if (bits > 0) bytes.push(acc & 0xff);
  const blocks = [];
  for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); blocks.push(part.length, ...part); }
  return Buffer.from([minCodeSize, ...blocks, 0]);
}
// Looping animated GIF; every frame is a full image with transparent index 0.
function gif(images, delayMs) {
  const { w, h } = images[0];
  let bits = 1; while (1 << bits < RGB.length) bits++;
  const table = Buffer.alloc(3 << bits); Buffer.from(RGB.flat()).copy(table);
  const u16 = v => [v & 0xff, v >> 8];
  const parts = [
    Buffer.from('GIF89a', 'ascii'), Buffer.from([...u16(w), ...u16(h), 0x80 | ((bits - 1) << 4) | (bits - 1), 0, 0]), table,
    Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'ascii'), 0x03, 0x01, 0, 0, 0]), // loop forever
  ];
  for (const img of images) {
    parts.push(Buffer.from([0x21, 0xf9, 0x04, (2 << 2) | 1, ...u16(Math.round(delayMs / 10)), 0, 0])); // clear to transparent after each frame
    parts.push(Buffer.from([0x2c, 0, 0, 0, 0, ...u16(w), ...u16(h), 0]));
    parts.push(lzw(img.idx, Math.max(2, bits)));
  }
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'png'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'gif'), { recursive: true });
const manifest = { frameWidth: W, frameHeight: H, facing: 'left', mascots: {} };

for (const m of MASCOTS) {
  const spec = m.build(readSprite(m.file));
  const n = spec.cycle.length;
  // Animated loop: several walk cycles, eyes closed for one frame near the end (~every 3 s).
  const cycles = Math.max(1, Math.round(3000 / (n * spec.frameMs)));
  const blinkAt = (cycles - 1) * n + (spec.blinkFrame ?? 0);
  const frames = [...spec.cycle.map(f => f({})), spec.cycle[spec.blinkFrame ?? 0]({ blink: true })];
  const strip = Array.from({ length: cycles * n }, (_, k) => (k === blinkAt ? n : k % n));
  const N = strip.length;
  const id = `${m.name}-walk`; // prefix for ids, classes and keyframes, so several SVGs can sit inline in one page
  const css = `.${id}-strip{animation:${id} ${N * spec.frameMs}ms steps(${N}) infinite}`
    + `@keyframes ${id}{to{transform:translateX(-${N * W}px)}}`
    + `@media (prefers-reduced-motion:reduce){.${id}-strip{animation:none}}`;
  fs.writeFileSync(path.join(OUT, `${id}.svg`),
    svgDoc({ name: id, label: `${m.label} walking`, width: W, frames, strip, css }));
  fs.writeFileSync(path.join(OUT, `${m.name}-walk-sheet.svg`),
    svgDoc({ name: `${m.name}-sheet`, label: `${m.label} walk cycle, ${n} frames`, width: W * n, frames: frames.slice(0, n), strip: [...Array(n).keys()] }));
  const files = {
    animated: `${id}.svg`, sheet: `${m.name}-walk-sheet.svg`,
    sheetPng: `png/${m.name}-walk-sheet.png`, sheetPng4x: `png/${m.name}-walk-sheet@4x.png`,
    gifLeft: `gif/${id}-left.gif`, gifRight: `gif/${id}-right.gif`,
  };
  fs.writeFileSync(path.join(OUT, files.sheetPng), png(raster(frames.slice(0, n), 1)));
  fs.writeFileSync(path.join(OUT, files.sheetPng4x), png(raster(frames.slice(0, n), 4)));
  for (const [file, flip] of [[files.gifLeft, false], [files.gifRight, true]])
    fs.writeFileSync(path.join(OUT, file), gif(strip.map(fi => raster([frames[fi]], 4, flip)), spec.frameMs));
  manifest.mascots[m.name] = { label: m.label, frames: n, frameMs: spec.frameMs, ...files };
  if (process.env.ASCII) {
    const lines = Array.from({ length: H }, (_, r) => frames.map(g => Array.from({ length: W }, (_, c) => g.get(r, c) ?? '.').join('')).join('  '));
    console.log(lines.join('\n'));
  }
  console.log(`${m.name}: ${n} frames x ${spec.frameMs} ms, loop ${N} frames (${N * spec.frameMs} ms)`);
}
fs.writeFileSync(path.join(OUT, 'walk.json'), JSON.stringify(manifest, null, 2) + '\n');
