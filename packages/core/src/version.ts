import type { Blackboard } from "./board.ts";
import { parseDoc, type ParsedDoc } from "./text.ts";

/**
 * IRDAI product id, for example SHAHLIP25027V072425:
 * insurer SHA, line HLIP, filed in 2025 as number 027, version 07, financial year 2024-25.
 * The filing number changes with every revision, so two versions of one product
 * share only the insurer and line. The UIN alone cannot link them.
 */
export interface Uin { full: string; insurer: string; line: string; version: number; year: string }

export function findUin(text: string): Uin | null {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/\b([A-Z]{3})([A-Z]{3,4})(\d{5})V(\d{2})(\d{4})(?!\d)/g)) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
  const full = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const m = full && /^([A-Z]{3})([A-Z]{3,4})\d{5}V(\d{2})(\d{4})$/.exec(full);
  return m ? { full, insurer: m[1]!, line: m[2]!, version: Number(m[3]), year: `20${m[4]!.slice(0, 2)}-${m[4]!.slice(2)}` } : null;
}

/** Share of the old document's clauses that appear word for word in the new one. */
export function clauseOverlap(a: ParsedDoc, b: ParsedDoc): number {
  const join = (d: ParsedDoc, from: number, to: number) => d.tokens.slice(from, to).map((t) => t.t).join(" ");
  const hay = ` ${join(b, 0, b.tokens.length)} `;
  const long = a.segments.filter((s) => s.to - s.from >= 8);
  return long.length ? long.filter((s) => hay.includes(` ${join(a, s.from, s.to)} `)).length / long.length : 0;
}

/** The policy's own title, taken from the first page: the line naming a policy, plan or product. */
export function findTitle(text: string): string | null {
  for (const line of text.split(/[\n\f]/).slice(0, 40)) {
    const t = line.replace(/\|.*|UIN.*|Unique Identification.*|\b\d[\d-]*\b/gi, " ").replace(/policy wordings?|\bPOL\b.*/gi, " ").replace(/[^\p{L}]+/gu, " ").trim().toLowerCase();
    if (/\b(policy|plan|mediclaim)\b/.test(t) && !/company|limited|sample|\b(the|this|means)\b/.test(t) && t.split(" ").length >= 3 && t.split(" ").length <= 12) return t;
  }
  return null;
}

export interface VersionLink { doc_id: string; overlap: number; reason: string }

// Overlap has to be high in both directions. Star Health's Red Carpet and Assure are
// different products, yet 62% of Red Carpet's clauses appear in Assure, because both
// carry the standard IRDAI text. The reverse is only 37%. Two real versions of Red
// Carpet score 72% and 61%.
const SAME_PRODUCT = 0.5;

export function detectVersionOf(bb: Blackboard, name: string, text: string): VersionLink | null {
  const next = parseDoc(text);
  const uin = findUin(text);
  let best: VersionLink | null = null;
  for (const doc of bb.documents) {
    const prev = parseDoc(doc.text);
    const overlap = Math.min(clauseOverlap(prev, next), clauseOverlap(next, prev));
    const old = findUin(doc.text);
    if (old && uin && (old.insurer !== uin.insurer || old.line !== uin.line)) continue;
    const pct = Math.round(overlap * 100);
    let reason = "";
    const title = findTitle(doc.text);
    if (old && uin && old.full === uin.full) reason = `Both carry UIN ${uin.full}`;
    else if (overlap >= SAME_PRODUCT) reason = `At least ${pct}% of the clauses are word for word the same`;
    else if (title && uin && old && title === findTitle(text)) reason = `Same insurer and policy title, “${title}”`;
    else if (doc.name === name) reason = "Same document name";
    if (reason && (!best || overlap > best.overlap)) best = { doc_id: doc.id, overlap, reason };
  }
  return best;
}
