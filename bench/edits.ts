// Edits with a known right answer, applied to the raw text of real clauses.
export interface Edit {
  name: string;
  /** Does the edit change what the policy says? */
  changesTerms: boolean;
  /** Returns the edited clause, or null when the edit does not apply to it. */
  apply(clause: string, rand: () => number): string | null;
}

const pick = <T>(xs: T[], rand: () => number) => xs[Math.floor(rand() * xs.length)]!;

function replaceNumber(clause: string, re: RegExp, options: number[], rand: () => number): string | null {
  const m = re.exec(clause);
  if (!m) return null;
  const old = Number(m[1]!.replace(/,/g, ""));
  const next = pick(options.filter((x) => x !== old), rand);
  return clause.slice(0, m.index) + m[0].replace(m[1]!, next.toLocaleString("en-IN")) + clause.slice(m.index + m[0].length);
}

const swaps: Array<[RegExp, string]> = [
  [/\bshall be\b/i, "will be"], [/\binsured person\b/i, "insured member"], [/\bthe company\b/i, "the insurer"],
  [/\bexpenses\b/i, "costs"], [/\bprior to\b/i, "before"], [/\bhospitali[sz]ation\b/i, "hospital admission"],
  [/\bavailed\b/i, "used"], [/\bin respect of\b/i, "for"], [/\bcommencement\b/i, "start"], [/\bincurred\b/i, "spent"],
  [/\bpolicyholder\b/i, "policy owner"], [/\btreatment\b/i, "medical care"],
];

export const EDITS: Edit[] = [
  { name: "percentage changed", changesTerms: true, apply: (c, r) => replaceNumber(c, /(\d{1,3})\s?%/, [5, 15, 20, 35, 40, 60], r) },
  { name: "waiting period or time limit changed", changesTerms: true, apply: (c, r) => replaceNumber(c, /\b(\d{1,3})\s+(?:months?|days?|years?)\b/i, [6, 18, 45, 48, 90], r) },
  { name: "rupee limit changed", changesTerms: true, apply: (c, r) => replaceNumber(c, /(?:Rs\.?|₹|INR)\s?(\d[\d,]*\d)/i, [1500, 4000, 8000, 35000, 150000], r) },
  { name: "covered becomes not covered", changesTerms: true, apply: (c) => {
    if (/\b(not|no)\b/i.test(c)) return null;
    const out = c.replace(/\b(is|are|shall be|will be)\s+(covered|payable|allowed|applicable|available)\b/i, "$1 not $2");
    return out === c ? null : out;
  } },
  { name: "co-payment condition added", changesTerms: true, apply: (c) => `${c.replace(/[\s.;,]+$/, "")}, subject to a co-payment of 25% for persons aged 65 years and above. ` },
  { name: "clause removed", changesTerms: true, apply: () => " " },

  { name: "synonyms", changesTerms: false, apply: (c) => {
    let out = c, n = 0;
    for (const [re, to] of swaps) if (n < 3 && re.test(out)) { out = out.replace(re, to); n++; }
    return n ? out : null;
  } },
  { name: "lines broken and hyphenated elsewhere", changesTerms: false, apply: (c) => {
    let i = 0;
    return c.replace(/\s+/g, " ").replace(/ /g, () => (++i % 6 ? " " : "\n")).replace(/\b(\p{Ll}{5})(\p{Ll}{4,})\b/u, "$1-\n$2");
  } },
  { name: "months written as years", changesTerms: false, apply: (c) => {
    const m = /\b(12|24|36|48)\s+months\b/i.exec(c);
    return m ? c.replace(m[0], `${Number(m[1]) / 12} years`) : null;
  } },
  { name: "polite lead-in added", changesTerms: false, apply: (c) => `We wish to inform you of the following. ${c}` },
  { name: "left alone", changesTerms: false, apply: (c) => c },
];
