// Which words differ between two clauses, for showing them side by side. Display only: verdicts never use it.

export interface Part { text: string; same: boolean }

interface Word { key: string; s: number; e: number }

function words(text: string): Word[] {
  return [...text.matchAll(/\S+/g)].map((m) => ({
    key: m[0].toLowerCase().replace(/[^\p{L}\p{N}%₹$€£]/gu, "").replace(/isation/g, "ization") || m[0],
    s: m.index, e: m.index + m[0].length,
  }));
}

function parts(text: string, list: Word[], kept: boolean[]): Part[] {
  const same = [...kept];
  // One short shared word between two changes ("of", "a") reads better as part of the change.
  for (let i = 1; i < same.length - 1; i++) if (same[i] && !same[i - 1] && !same[i + 1] && list[i]!.e - list[i]!.s <= 3) same[i] = false;
  const out: Part[] = [];
  list.forEach((w, i) => {
    const last = out.at(-1);
    const gap = i ? text.slice(list[i - 1]!.e, w.s) : "";
    if (last && last.same === same[i]) last.text += gap + text.slice(w.s, w.e);
    else {
      // The space between two runs stays outside the marked words.
      if (last?.same) last.text += gap;
      out.push({ text: (last && !last.same ? gap : "") + text.slice(w.s, w.e), same: same[i]! });
    }
  });
  return out;
}

/** Both texts split into shared and differing runs. `alike` is 0 to 1: below about 0.4, marking words only adds noise. */
export function diffWords(before: string, after: string): { before: Part[]; after: Part[]; alike: number } {
  const a = words(before), b = words(after);
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i]![j] = a[i]!.key === b[j]!.key ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const keptA = a.map(() => false), keptB = b.map(() => false);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i]!.key === b[j]!.key) { keptA[i++] = true; keptB[j++] = true; }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  const longest = Math.max(a.length, b.length);
  return { before: parts(before, a, keptA), after: parts(after, b, keptB), alike: longest ? table[0]![0]! / longest : 1 };
}
