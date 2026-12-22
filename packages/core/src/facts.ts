import type { Token } from "./text.ts";

// The parts of a clause that change what someone is paid: amounts, durations,
// percentages, negations and scope words. Wording can change freely around them.

const NEGATORS = new Set(["no", "not", "without", "excluded", "never", "waived", "neither"]);
const SCOPE = new Set(["all", "any", "only", "except", "unless", "network", "each", "every", "provided"]);
const REFERENCE = new Set(["section", "clause", "excl", "code", "item", "annexure", "note", "page", "table"]);
const TO_MONTHS: Record<string, number> = { year: 12, month: 1 };

export interface Facts {
  values: Set<string>;
  negations: number;
  scope: Set<string>;
}

export function factsOf(tokens: Token[]): Facts {
  const values = new Set<string>();
  const scope = new Set<string>();
  let negations = 0;
  tokens.forEach((tk, i) => {
    const next = tokens[i + 1]?.t ?? "";
    const prev = tokens[i - 1]?.t ?? "";
    if (/^\d/.test(tk.t)) {
      if (REFERENCE.has(prev)) return;
      const n = Number(tk.t);
      // "thirty (30) days": the unit may follow a repeated number
      const unit = next === tk.t ? (tokens[i + 2]?.t ?? "") : next;
      if (unit === "pct") values.add(`${n}%`);
      else if (unit in TO_MONTHS) {
        // An age ("61 years of age", "aged 61 years") is not a duration.
        const near = tokens.slice(Math.max(0, i - 4), i + 5).map((x) => x.t);
        const isAge = near.some((x) => x === "age" || x === "aged" || x === "old");
        values.add(isAge ? `age ${n}` : `${n * TO_MONTHS[unit]!} months`);
      } else if (unit === "day" || unit === "hour") values.add(`${n} ${unit}s`);
      else if (prev === "rs" || n >= 1000) values.add(`₹${n}`);
      else if (prev === "age" || prev === "aged") values.add(`age ${n}`);
      else if (i > 0) values.add(`#${n}`); // a leading bare number is a list marker
      return;
    }
    if (NEGATORS.has(tk.t)) {
      // "not exceeding / not more than" states a limit, it does not negate the cover
      if (tk.t === "not" && /^(exceed|exceeding|more|less|later)$/.test(next)) return;
      // "No Claim Bonus" is the name of a benefit.
      if (tk.t === "no" && next === "claim") return;
      negations++;
    }
    if (SCOPE.has(tk.t)) scope.add(tk.t);
  });
  return { values, negations, scope };
}

export const minus = (a: Set<string>, b: Set<string>): string[] => [...a].filter((x) => !b.has(x));
