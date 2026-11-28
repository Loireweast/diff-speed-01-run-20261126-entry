// Fast drop-in for makefun-diff 1.0.0: the same answer for every input, less CPU.
// Myers's greedy search with the deletion-wins tie-break, no edge-diagonal pruning,
// snake-following, 3 lines of context, hunks merged at most 6 kept lines apart, and
// '%' after a final line with no newline. Lines are interned to integer ids so the
// search compares ints, and the search keeps its furthest-x values in flat
// Int32Arrays, one per depth, which the backtrack walks to rebuild the exact
// same edit script the reference builds with its linked-list paths.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(last + (parts[last] !== '' ? 1 : 0));
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  return lines;
}

/** Intern two line arrays to integer ids; equal strings share an id. */
function intern(aLines, bLines) {
  const map = new Map();
  const a = new Int32Array(aLines.length);
  const b = new Int32Array(bLines.length);
  let next = 0;
  for (let i = 0; i < aLines.length; i++) {
    const s = aLines[i];
    let id = map.get(s);
    if (id === undefined) {
      id = next++;
      map.set(s, id);
    }
    a[i] = id;
  }
  for (let i = 0; i < bLines.length; i++) {
    const s = bLines[i];
    let id = map.get(s);
    if (id === undefined) {
      id = next++;
      map.set(s, id);
    }
    b[i] = id;
  }
  return [a, b];
}

/**
 * The edit runs of a into b (interned line ids), in order: [{ kind, count }].
 * Myers greedy: for d edits and each diagonal k, the furthest point a path of d
 * edits reaches is one old line past the (d-1)-point on k-1 (a deletion) or one
 * new line past the (d-1)-point on k+1 (an insertion), whichever lies further
 * into the old text, the deletion when both reach the same point; no move past
 * either text's end, no edge-diagonal pruning, and every run of equal lines is
 * followed as far as it goes. The first path to reach both ends is the script.
 * hist[d] holds, for each diagonal k = 2j - d (j = 0..d), the old lines consumed
 * at its furthest point; -1 means that diagonal was not reached.
 */
function editRuns(a, b) {
  const N = a.length;
  const M = b.length;
  if (N === 0 && M === 0) return [];
  const hist = [];
  // d = 0: diagonal 0, snake from (0, 0).
  const v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[x] === b[y]) {
    x++;
    y++;
  }
  v0[0] = x;
  hist.push(v0);
  if (x >= N && y >= M) return [{ kind: KEEP, count: x }];
  let D = -1;
  for (let d = 1; d <= N + M; d++) {
    const prev = hist[d - 1];
    const cur = new Int32Array(d + 1).fill(-1);
    let done = false;
    for (let j = 0; j <= d; j++) {
      const k = 2 * j - d;
      // Deletion from diagonal k-1 (prev[j-1]), insertion from k+1 (prev[j]).
      const vDel = j > 0 ? prev[j - 1] : -1;
      const vIns = j < d ? prev[j] : -1;
      const canRemove = vDel >= 0 && vDel < N;
      const canAdd = vIns >= 0 && vIns - k <= M;
      const xDel = canRemove ? vDel + 1 : -1;
      const xIns = canAdd ? vIns : -1;
      if (xDel < 0 && xIns < 0) continue;
      let xx = xDel >= xIns ? xDel : xIns;
      let yy = xx - k;
      while (xx < N && yy < M && a[xx] === b[yy]) {
        xx++;
        yy++;
      }
      cur[j] = xx;
      if (xx >= N && yy >= M) {
        done = true;
        break;
      }
    }
    hist.push(cur);
    if (done) {
      D = d;
      break;
    }
  }
  if (D < 0) throw new Error('diff: the search ended without reaching both ends');
  // Backtrack from (D, N-M) to (0, 0), collecting runs in reverse.
  const rev = [];
  let k = N - M;
  for (let d = D; d > 0; d--) {
    const prev = hist[d - 1];
    const j = (k + d) / 2;
    const xx = hist[d][j];
    const vDel = j > 0 ? prev[j - 1] : -1;
    const vIns = j < d ? prev[j] : -1;
    const canRemove = vDel >= 0 && vDel < N;
    const canAdd = vIns >= 0 && vIns - k <= M;
    const xDel = canRemove ? vDel + 1 : -1;
    const xIns = canAdd ? vIns : -1;
    let xE;
    let isDel;
    let kPrev;
    if (xDel >= xIns) {
      xE = xDel;
      isDel = true;
      kPrev = k - 1;
    } else {
      xE = xIns;
      isDel = false;
      kPrev = k + 1;
    }
    const snake = xx - xE;
    if (snake > 0) rev.push([KEEP, snake]);
    rev.push([isDel ? DELETE : INSERT, 1]);
    k = kPrev;
  }
  const x0 = hist[0][0];
  if (x0 > 0) rev.push([KEEP, x0]);
  // Reverse and merge consecutive runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const kind = rev[i][0];
    const count = rev[i][1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new. */
function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = tokenize(input.old);
  const bLines = tokenize(input.new);
  const n = aLines.length;
  const m = bLines.length;
  const ab = intern(aLines, bLines);
  const a = ab[0];
  const b = ab[1];
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, aLines[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
