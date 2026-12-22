import { factsOf } from "./facts.ts";
import { pageOf, sliceText, type ParsedDoc, type Segment } from "./text.ts";

// The questions a family usually asks about a parent's policy, and how to spot the
// clause that answers each one. Fixed rules, no model: the same file always gives
// the same findings.

export interface Topic {
  id: string;
  label: string;
  question: string;
  ask: string;
  find: RegExp;
  not?: RegExp;
  /** The clause must state an amount, a duration or a negation to count as an answer. */
  needsFact?: boolean;
}

export const TOPICS: Topic[] = [
  { id: "copay", label: "Co-payment", question: "What share of every bill do we pay ourselves?", find: /co-?\s?pay(ment)?/i, needsFact: true,
    ask: "Does the new co-payment apply to every claim, and is there an option to remove it for an extra premium?" },
  { id: "room", label: "Room rent limit", question: "Is there a cap on the hospital room?", find: /room\s*(rent|,|charges)|boarding/i, not: /proportion|associated medical/i,
    ask: "What is the room rent limit per day for our sum insured, and are other charges cut in proportion if we go above it?" },
  { id: "ped", label: "Existing illness wait", question: "When are illnesses they already have covered?", find: /pre-?\s?existing\s+(disease|condition)/i, not: /specific/i, needsFact: true,
    ask: "Does the time already served under the old policy count towards this waiting period?" },
  { id: "specific", label: "Listed treatments wait", question: "How long before listed surgeries are covered?", find: /listed\s+conditions|specified\s+disease|specific(ed)?\s+(disease|illness)/i, needsFact: true,
    ask: "Which treatments are on this list now, and does our earlier cover count towards the wait?" },
  { id: "cataract", label: "Cataract limit", question: "How much is paid for cataract surgery?", find: /cataract/i, needsFact: true,
    ask: "What is the most you will pay for cataract surgery, per eye and per year?" },
  { id: "prehosp", label: "Before hospital", question: "Are tests before admission covered?", find: /pre-?\s?hospitali[sz]ation/i, needsFact: true,
    ask: "How many days of tests and medicines before admission do you pay for?" },
  { id: "posthosp", label: "After hospital", question: "Are medicines after discharge covered?", find: /post-?\s?hospitali[sz]ation/i, needsFact: true,
    ask: "How many days after discharge do you pay for, and up to what amount?" },
  { id: "ambulance", label: "Ambulance", question: "Is an ambulance covered?", find: /ambulance/i,
    ask: "What is the ambulance limit per admission?" },
  { id: "ayush", label: "AYUSH treatment", question: "Is Ayurveda or homeopathy treatment covered?", find: /expenses.{0,140}(ayurveda|ayush)|(ayurveda|ayush).{0,80}(covered|payable)/i,
    ask: "Is AYUSH treatment still covered up to the full sum insured?" },
  { id: "checkup", label: "Health check-up", question: "Do we get a health check-up?", find: /health\s+check-?\s?up/i,
    ask: "Which tests are in the check-up, how do we book it, and is there a waiting period?" },
  { id: "restore", label: "Refill of cover", question: "Does the cover refill if it is used up?", find: /restor(e|ation)|recharge|reinstate/i, needsFact: false,
    ask: "Does the cover refill for the same illness, and how many times a year?" },
  { id: "bonus", label: "No-claim bonus", question: "Does the cover grow if we do not claim?", find: /(cumulative|no[- ]claim)\s+bonus/i, needsFact: true,
    ask: "What happens to the bonus we have already earned?" },
  { id: "loading", label: "Price after a claim", question: "Can one claim raise our own premium?", find: /loading/i,
    ask: "Can our premium go up at renewal because of our own claims?" },
  { id: "notice", label: "Warning before changes", question: "How early must they tell us about changes?", find: /notified.{0,60}(before|prior).{0,30}changes/i, needsFact: true,
    ask: "How and when will you tell us about changes to the terms or premium?" },
  { id: "grace", label: "Grace period", question: "What if we pay the renewal late?", find: /grace\s+period\s+of/i, needsFact: true,
    ask: "Is she covered during the grace period, or only once we pay?" },
];

export interface Finding { topic: Topic; clause: string; page: number | null; seg: Segment }

/** The best single clause for a topic, or null when the policy does not seem to have one. */
export function findClause(doc: ParsedDoc, topic: Topic): Finding | null {
  let best: { f: Finding; score: number } | null = null;
  for (const seg of doc.segments) {
    const n = seg.to - seg.from;
    if (n < 5 || n > 130) continue;
    const text = sliceText(doc, seg);
    const at = text.search(topic.find);
    if (at < 0 || topic.not?.test(text)) continue;
    // Definitions explain a term; they do not grant or limit anything.
    if (/\b(means|refers to|shall mean|is defined as|is a healthcare facility)\b/i.test(text) || /^\s*definition/i.test(text)) continue;
    const facts = factsOf(doc.tokens.slice(seg.from, seg.to));
    // A bare "#15000" is an amount whose currency is in a column heading. A bare "#3" could be anything.
    const hard = [...facts.values].filter((v) => !/^#[\d.]{1,3}$/.test(v)).length;
    if (hard > 5) continue; // a flattened table, not a clause anyone can read back
    if (topic.needsFact && !hard && !facts.negations) continue;
    let score = 0;
    if (at < 25) score += 3;
    else if (at < 80) score += 1;
    score += 2 * Math.min(hard, 2);
    if (/\b(payable|excluded|covered|subject to|limited|reimburse|will pay|shall apply|not apply|up to|be notified)\b/i.test(text)) score += 2;
    if (/^[^a-z]*$/.test(text)) score -= 3; // a heading in capitals
    if (!best || score > best.score) best = { f: { topic, clause: text, page: pageOf(doc, seg), seg }, score };
  }
  return best && best.score >= 3 ? best.f : null;
}

export const findAll = (doc: ParsedDoc): Finding[] => TOPICS.map((t) => findClause(doc, t)).filter((f) => f !== null);
