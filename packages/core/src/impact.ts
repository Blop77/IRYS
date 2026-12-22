// What a change could cost on one example bill. Every figure is worked out from the
// clause text and the numbers the user typed in. It is an illustration, not a quote.

export interface Bill {
  total: number;
  age: number;
  sumInsured: number;
  roomPerDay: number;
  days: number;
}

export const EXAMPLE_BILL: Bill = { total: 300_000, age: 63, sumInsured: 500_000, roomPerDay: 6_000, days: 5 };

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Patient's share in percent under a co-payment clause, or null when the clause does not settle it. */
export function copayPercent(clause: string, age: number): number | null {
  const text = clause.replace(/(\d)\s*(?:per\s*cent|percent)/gi, "$1%");
  const pcts = [...new Set([...text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])))];
  if (!pcts.length) return /\b(no|nil|without|not\s+applicable|waived)\b/i.test(text) ? 0 : null;
  if (pcts.length > 1) return null; // several rates: do not guess which applies
  const from = /(?:age[sd]?\s*(?:of\s*)?|aged\s*)(\d{2})\s*(?:years?)?\s*(?:\+|and\s+(?:above|over)|or\s+(?:above|over|more))|(?:above|over)\s*(?:the\s+age\s+of\s*)?(\d{2})\s*years|(\d{2})\s*years?\s*(?:of\s+age\s*)?(?:\+|(?:and|or)\s+(?:above|over|older))/i.exec(text);
  if (from) {
    const limit = Number(from[1] ?? from[2] ?? from[3]);
    const strict = from[2] !== undefined;
    return (strict ? age > limit : age >= limit) ? pcts[0]! : 0;
  }
  // An age we could not read as a simple threshold, or a condition on hospital or city.
  if (/\bage|\byears\b|network|zone|tier|city/i.test(text)) return null;
  return pcts[0]!;
}

/** Daily room limit in rupees, null when there is none stated or it depends on a table. */
export function roomLimit(clause: string, sumInsured: number): number | null {
  if (/no\s+(?:limit|cap|sub-?limit)|actuals/i.test(clause)) return Infinity;
  const pct = /(\d+(?:\.\d+)?)\s*%\s*of\s*(?:the\s*)?(?:basic\s*|base\s*)?sum\s*insured/i.exec(clause);
  const cap = /(?:rs\.?|₹|inr)\s*([\d,]+)/i.exec(clause);
  const limits = [pct && (Number(pct[1]) / 100) * sumInsured, cap && Number(cap[1]!.replace(/,/g, ""))].filter((x) => typeof x === "number");
  return limits.length ? Math.min(...limits) : null;
}

/** Co-payment is a share of what the insurer accepts, which never exceeds the sum insured. */
const accepted = (bill: Bill, roomExcess = 0) => Math.min(Math.max(0, bill.total - roomExcess), bill.sumInsured);

export const copayShare = (bill: Bill, percent: number) => (accepted(bill) * percent) / 100;

export interface Impact { before: number; after: number; working: string }

/** What the family pays out of pocket before and after, or null when the text does not support a figure. */
export function impactOf(topic: string, oldClause: string, newClause: string, bill: Bill): Impact | null {
  if (topic === "copay") {
    const a = copayPercent(oldClause, bill.age);
    const b = copayPercent(newClause, bill.age);
    if (a === null || b === null) return null;
    return {
      before: copayShare(bill, a), after: copayShare(bill, b),
      working: `${a}% then ${b}% of ${bill.total > bill.sumInsured ? `the ${rupees(bill.sumInsured)} sum insured` : `a ${rupees(bill.total)} bill`}, for someone aged ${bill.age}`,
    };
  }
  if (topic === "room") {
    const a = roomLimit(oldClause, bill.sumInsured);
    const b = roomLimit(newClause, bill.sumInsured);
    if (a === null || b === null) return null;
    const extra = (limit: number) => Math.max(0, bill.roomPerDay - limit) * bill.days;
    const show = (n: number) => (n === Infinity ? "no daily limit" : `${rupees(n)} a day`);
    return {
      before: extra(a), after: extra(b),
      working: `${bill.days} days in a ${rupees(bill.roomPerDay)} room: ${show(a)}, then ${show(b)}. Other charges may also be cut in proportion.`,
    };
  }
  return null;
}

/**
 * All priced changes on one bill. The parts cannot simply be added up: money refused
 * under the room limit is not co-paid as well. A term that did not change, or that we
 * could not read, is left out of both sides, so only the difference means anything.
 */
export function extraCost(changes: Array<{ topic: string; old: string; new: string }>, bill: Bill): number | null {
  const cost = (side: "old" | "new") => {
    let percent = 0;
    let excess = 0;
    for (const c of changes) {
      if (c.topic === "copay") percent = copayPercent(c[side], bill.age) ?? 0;
      if (c.topic === "room") excess = Math.min(bill.total, Math.max(0, bill.roomPerDay - (roomLimit(c[side], bill.sumInsured) ?? Infinity)) * bill.days);
    }
    const ok = accepted(bill, excess);
    return bill.total - ok + (ok * percent) / 100;
  };
  return changes.length ? cost("new") - cost("old") : null;
}
