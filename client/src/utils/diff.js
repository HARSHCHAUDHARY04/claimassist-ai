// Minimal LCS-based diff for comparing appeal letter versions.

// Longest-common-subsequence table, then walk it back into ops.
function lcsOps(a, b) {
  const n = a.length;
  const m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      ops.push({ type: "del", text: a[i++] });
    } else {
      ops.push({ type: "add", text: b[j++] });
    }
  }
  while (i < n) ops.push({ type: "del", text: a[i++] });
  while (j < m) ops.push({ type: "add", text: b[j++] });
  return ops;
}

// Word-level diff of two strings, keeping whitespace attached so segments rejoin exactly.
export function diffWords(before, after) {
  const split = (s) => s.match(/\s+|[^\s]+/g) || [];
  return lcsOps(split(before), split(after));
}

// Line diff from `before` to `after`. When a run of deleted lines is
// immediately replaced by the same number of added lines, each pair becomes
// a single "change" entry with word-level segments, which reads far better
// for letters where a paragraph is one long line.
export function diffLines(before = "", after = "") {
  const ops = lcsOps(before.split("\n"), after.split("\n"));
  const out = [];
  for (let k = 0; k < ops.length; ) {
    if (ops[k].type !== "del") {
      out.push(ops[k++]);
      continue;
    }
    let delEnd = k;
    while (delEnd < ops.length && ops[delEnd].type === "del") delEnd++;
    let addEnd = delEnd;
    while (addEnd < ops.length && ops[addEnd].type === "add") addEnd++;
    const dels = ops.slice(k, delEnd);
    const adds = ops.slice(delEnd, addEnd);
    if (dels.length === adds.length) {
      dels.forEach((d, idx) => out.push({ type: "change", segments: diffWords(d.text, adds[idx].text) }));
    } else {
      out.push(...dels, ...adds);
    }
    k = addEnd;
  }
  return out;
}

export function diffStats(entries) {
  return entries.reduce(
    (acc, e) => {
      if (e.type === "add") acc.added++;
      else if (e.type === "del") acc.removed++;
      else if (e.type === "change") acc.changed++;
      return acc;
    },
    { added: 0, removed: 0, changed: 0 }
  );
}
