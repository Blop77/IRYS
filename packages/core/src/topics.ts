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
  /** The clause is about this subject. */
  find: RegExp;
  /** The clause says something that answers the question. Mentioning the subject is not enough. */
  answer: RegExp;
  /** The clause answers it head on. */
  best?: RegExp;
  /** On the subject, but an exception or a side case. Used only when there is nothing better. */
  weak?: RegExp;
  /** Not an answer at all, whatever else it says. */
  not?: RegExp;
}

export const TOPICS: Topic[] = [
  { id: "copay", label: "Co-payment", question: "What share of every bill do we pay ourselves?",
    find: /co-?\s?pay(ment)?/i,
    answer: /\d\s*%|per\s?cent\b|bear the percentage|(specified|mentioned) in the policy schedule|no co-?\s?pay|(shall|will) not apply/i,
    best: /bear the percentage|no co-?\s?pay(ment)? .{0,25}\b(any|all|every)\b|co-?\s?payment.{0,40}as (specified|mentioned) in the policy schedule.{0,60}(apply|applicable|claims)|(subject to|bear|apply|applicable|default).{0,60}\d\s*%|\d\s*%.{0,60}(each|every|all|admissible|claim)/i,
    weak: /(will|shall) not apply|not applicable|without (any )?co-?\s?pay|additional \d|\bzone\b|\btier\b|higher room|network|preferred provider/i,
    ask: "Does the new co-payment apply to every claim, and is there an option to remove it for an extra premium?" },
  { id: "room", label: "Room rent limit", question: "Is there a cap on the hospital room?",
    find: /\broom\s*(rent|charges|category|type)|\broom,\s*boarding|(private|sharing|shared) room|any room/i,
    answer: /limits?\s+(of|as|for|shall|given|specified|is|per|\()|below limits|up\s?to|maximum|per day|\d\s*%|at actuals|any room|single private|eligib|as per the/i,
    best: /room.{0,140}(as per the|below limits|limit|up\s?to|maximum|at actuals|\d\s*%|covered)|(limit|up\s?to).{0,40}room/i,
    not: /proportion|pro-?rat|associated medical|subsumed|not covered|shared accommodation|daily cash|cash benefit|irrespective of/i,
    ask: "What is the room rent limit per day for our sum insured, and are other charges cut in proportion if we go above it?" },
  { id: "ped", label: "Existing illness wait", question: "When are illnesses they already have covered?",
    find: /pre-?\s?existing\s+(disease|condition|illness|ailment)|\bPED\b/i,
    answer: /\b(\d+|twelve|twenty|thirty|forty|one|two|three|four)\b.{0,20}\b(months?|years?)\b|(number of|specified) (months|years)/i,
    best: /(excluded|not (be )?covered|not payable|waiting period).{0,60}(until|till|expiry|after|of)|till expiry/i,
    not: /listed conditions|specific (disease|illness)|moratorium/i,
    ask: "Does the time already served under the old policy count towards this waiting period?" },
  { id: "specific", label: "Listed treatments wait", question: "How long before listed surgeries are covered?",
    find: /listed\s+(conditions|below|surger|illness|disease)|specified\s+(disease|illness)|specific(ed)?\s+(disease|illness|waiting)/i,
    answer: /\b(\d+|twelve|twenty|one|two|three|four)\b.{0,20}\b(months?|years?)\b|subject to (a )?waiting period/i,
    best: /(excluded|not (be )?covered|not payable|waiting period).{0,60}(until|till|expiry|after|of)/i,
    not: /longer of the two|moratorium/i,
    ask: "Which treatments are on this list now, and does our earlier cover count towards the wait?" },
  { id: "cataract", label: "Cataract limit", question: "How much is paid for cataract surgery?",
    find: /cataract/i,
    answer: /limit|up\s?to|maximum|per eye|each eye|\d\s*%|we will pay|sub-?limit/i,
    best: /(per|each) eye|cataract.{0,80}(limit|up\s?to|maximum)|(limit|up\s?to|maximum).{0,60}cataract/i,
    not: /glaucoma|hernia|waiting period/i,
    ask: "What is the most you will pay for cataract surgery, per eye and per year?" },
  { id: "prehosp", label: "Before hospital", question: "Are tests before admission covered?",
    find: /pre-?\s?hospitali[sz]ation|\bdays?\b.{0,90}\b(before|prior|preceding)\b.{0,50}(admission|admitted|hospitali)/i,
    answer: /\b(\d+|thirty|forty|sixty|ninety)\b\)?[\s-]*(\([a-z ]+\)\s*)?days?\b|number of days/i,
    best: /days?\b.{0,200}\b(before|prior|preceding)\b/i,
    weak: /domiciliary treatment|\bdonor|\bmodif|under this benefit|this benefit shall also|ayush/i,
    not: /notif|intimat|inform|submit|documents/i,
    ask: "How many days of tests and medicines before admission do you pay for?" },
  { id: "posthosp", label: "After hospital", question: "Are medicines after discharge covered?",
    find: /post-?\s?hospitali[sz]ation|\bdays?\b.{0,90}\b(after|post|following|from)\b.{0,50}discharge/i,
    answer: /\b(\d+|thirty|forty|sixty|ninety)\b\)?[\s-]*(\([a-z ]+\)\s*)?days?\b|number of days|up\s?to\s+\d+$|\d\s*%/i,
    best: /days?\b.{0,200}\b(after|post|following|from)\b|up\s?to\s+\d+$|\d\s*%\s+of/i,
    weak: /domiciliary treatment|\bdonor|\bmodif|under this benefit|this benefit shall also|ayush|physiotherapy|major illness/i,
    not: /notif|intimat|(must|shall|should) be (filed|submitted)|within \d+ days (of|from)/i,
    ask: "How many days after discharge do you pay for, and up to what amount?" },
  { id: "ambulance", label: "Ambulance", question: "Is an ambulance covered?",
    find: /ambulance/i,
    answer: /up\s?to|\brs\b|₹|\binr\b|limit|maximum|payable|covered|indemnif|reimburse|we will pay|expenses incurred/i,
    best: /road ambulance.{0,120}(payable|covered|indemnif)|expenses incurred (on|towards) (road )?ambulance|ambulance.{0,120}(up\s?to|\brs\b|₹|\binr\b|maximum|limit)|(up\s?to|maximum|limit).{0,60}ambulance/i,
    weak: /air (ambulance|lift)|airplane|helicopter/i,
    not: /ambulance (collar|equipment)|return transport|invoice|receipt/i,
    ask: "What is the ambulance limit per admission?" },
  { id: "ayush", label: "AYUSH treatment", question: "Is Ayurveda or homeopathy treatment covered?",
    find: /ayush|ayurved/i,
    answer: /covers?\b|covered|payable|indemnif|reimburse|we (will|shall) (pay|cover)|up\s?to/i,
    best: /(payable|covers|covered|indemnif|we (will|shall) (pay|cover)|up\s?to).{0,200}(ayush|ayurved)|(ayush|ayurved).{0,200}(payable|covered|indemnif|up\s?to)/i,
    not: /other than|in charge|therapy sections|certificate|\bcollege/i,
    ask: "Is AYUSH treatment still covered up to the full sum insured?" },
  { id: "checkup", label: "Health check-up", question: "Do we get a health check-up?",
    find: /health\s+check-?\s?up/i,
    answer: /\b(every|each|once|annual)\b|up\s?to|per policy year|claim[- ]free|block of|we will (pay|arrange|cover)|cost of|expenses/i,
    best: /(once|every|each|end of).{0,60}(year|claim|renewal)|up\s?to.{0,60}(limit|amount|rs|₹|\d)/i,
    not: /not applicable|not be available|co-?\s?payment|medical tests covered|(not|n't) apply|wellness points|reports?\b.{0,40}submit|general assessment/i,
    ask: "Which tests are in the check-up, how do we book it, and is there a waiting period?" },
  { id: "restore", label: "Refill of cover", question: "Does the cover refill if it is used up?",
    find: /restor(e|ed|ation)\b|recharge|re-?instat|refill|reload|replenish|\breset\b|triggers|unlimited.{0,20}sum insured/i,
    answer: /(sum insured|\bSI\b|cover).{0,160}(\d\s*%|times|once|unlimited|exhaust|utili[sz]|instant|available|full)|(\d\s*%|times|once|unlimited|exhaust|utili[sz]|instant).{0,160}(sum insured|\bSI\b|cover|policy (year|period))/i,
    best: /(shall|will|agrees?|provides?|instant|there shall be|is available|be) .{0,80}(restor|re-?instat|recharge|refill|add|100\s*%|unlimited)|instant addition|unlimited sum insured/i,
    not: /dental|state of health|normal appearance|cannot be carried|rs\.?\s?\d.{0,40}rs\.?\s?\d|kick in|multiplying|lapsed|reinstatement of (the )?policy/i,
    ask: "Does the cover refill for the same illness, and how many times a year?" },
  { id: "bonus", label: "No-claim bonus", question: "Does the cover grow if we do not claim?",
    find: /(cumulative|no[- ]claims?|loyalty|renewal)\s+(bonus|addition)|multiplier benefit|unutili[sz]ed base sum insured/i,
    answer: /\d\s*%|per\s?cent\b|carr(y|ies) forward|rates?,? as (specified|mentioned)/i,
    best: /\d\s*%.{0,120}(sum insured|\bSI\b)|(increased?|enhanced?)\b.{0,30} by \d|carries forward|rates?,? as (specified|mentioned)/i,
    weak: /\b(reduc|decreas)|bonus shall not exceed/i,
    not: /migrat|portab|credits|accrued continuity|instant addition|\breimburse/i,
    ask: "What happens to the bonus we have already earned?" },
  { id: "loading", label: "Price after a claim", question: "Can one claim raise our own premium?",
    find: /\bloadings?\b|premium.{0,60}(claims? experience|based on.{0,20}claims?)/i,
    answer: /claims?\b/i,
    best: /individual claims? experience|renewals?.{0,60}claims?/i,
    ask: "Can our premium go up at renewal because of our own claims?" },
  { id: "notice", label: "Warning before changes", question: "How early must they tell us about changes?",
    find: /(notif|intimat|inform)\w*.{0,60}\b(before|prior|advance)\b.{0,40}(change|revis|modif)|(change|revis|modif)\w*.{0,80}(notif|intimat|inform)\w*.{0,60}\b(before|prior|advance)\b/i,
    answer: /notif|intimat|inform/i,
    best: /(notified|intimated|informed).{0,50}\b(before|prior to)\b.{0,12}changes/i,
    not: /withdraw|address|nominee|occupation/i,
    ask: "How and when will you tell us about changes to the terms or premium?" },
  { id: "grace", label: "Grace period", question: "What if we pay the renewal late?",
    find: /grace\s+period/i,
    answer: /\b(\d+|fifteen|thirty)\b\)?[\s-]*(\([a-z ]+\)\s*)?days?\b/i,
    best: /(shall be|renew|expiry|break in|all types|other cases).{0,120}|days?.{0,60}(renew|all)/i,
    weak: /^\W*(for )?(monthly|quarterly|half)/i,
    ask: "Is she covered during the grace period, or only once we pay?" },
];

/** Definitions explain a term. They do not grant or limit anything. */
const DEFINITION = /\b(means|refers to|shall mean|is defined as|is a healthcare facility)\b|^\s*definition/i;
/** Worked examples, lists of non-payable items, and rules for moving to another policy. */
const NOT_A_TERM = /\billustrat|\bfor example\b|\be\.g\.|^\W*annexure|\blist [ivx]+\b|\baccrued (continuity|benefits)\b|subject to all limits, sub/i;
/** True only for buyers who chose something. */
const CONDITIONAL = /\b(modification|optional|if opted|this option|on availing|in case of domiciliary|applicable (only )?(for|to) .{0,30}(plan|term|option))\b/i;
/** "Pre – hospitalization" and "pre‑hospitalization" are read as "pre-hospitalization". */
const plain = (text: string): string => text.replace(/\s?[\u2010-\u2014]\s?/g, "-").replace(/\b(pre|post|co) - ?/gi, "$1-");
const TABLE_BELOW = /\b(limited|subject|up\s?to)\b.{0,80}\btable\b.{0,20}\bbelow\W*$/i;
/** PDF text can put a few rows of figures between a table's introduction and its heading. */
const isHeaderFor = (topic: Topic, text: string): boolean => /sum insured/i.test(text) && topic.find.test(text);
/** With no verb, repeated text is a table row. Each value belongs to a different plan, so it cannot be read or compared as a clause. */
const VERB = /\b(is|are|shall|will|may|must|has|have|provides?|applies|to be)\b/i;
/** Likely a row of a benefits table or summary: the same phrases repeated, or references such as "B(12)". */
function repeats(text: string): boolean {
  if (/^[A-Z]\(\d+/.test(text) || (text.match(/\b[A-Z]\(\d+/g)?.length ?? 0) >= 2) return true;
  const words = text.toLowerCase().match(/[\p{L}\d%]+/gu) ?? [];
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
  return pairs.length >= 7 && new Set(pairs).size / pairs.length < 0.8;
}

export interface Finding { topic: Topic; clause: string; page: number | null; seg: Segment }

/** The clause that best answers a topic's question, or null when none does. Finding nothing beats quoting the wrong clause. */
export function findClause(doc: ParsedDoc, topic: Topic): Finding | null {
  let best: { f: Finding; score: number } | null = null;
  for (const [i, seg] of doc.segments.entries()) {
    const n = seg.to - seg.from;
    if (n < 5 || n > 160) continue;
    const clause = sliceText(doc, seg);
    const text = plain(clause);
    let at = text.search(topic.find);
    // "... is limited to the amount in the table below", where the subject is a column of that table
    if (at < 0 && TABLE_BELOW.test(text) && doc.segments.slice(i + 1, i + 9).some((s) => isHeaderFor(topic, plain(sliceText(doc, s))))) at = 0;
    if (at < 0 || !topic.answer.test(text) || topic.not?.test(text)) continue;
    if (DEFINITION.test(text) || NOT_A_TERM.test(text) || (repeats(text) && !VERB.test(text))) continue;
    const facts = factsOf(doc.tokens.slice(seg.from, seg.to));
    // A bare "#15000" is an amount whose currency is in a column heading. A bare "#3" could be anything.
    const hard = [...facts.values].filter((v) => !/^#[\d.]{1,3}$/.test(v)).length;
    if (hard > 5) continue; // a flattened table, not a clause anyone can read back
    let score = at < 25 ? 2 : at < 80 ? 1 : at < 150 ? 0 : -2; // a clause about something names it early
    if (/^[^\p{L}]*$/u.test(text.slice(0, at))) score += 1; // the subject is the clause's title
    if (topic.best?.test(text)) score += 4;
    score += Math.min(hard, 2);
    if (/\b(payable|excluded|covered|subject to|limited|reimburse|indemnify|will (pay|cover|provide|add)|shall|not apply|up\s?to)\b/i.test(text)) score += 2;
    if (topic.weak?.test(text)) score -= 4;
    if (CONDITIONAL.test(text)) score -= 3;
    if (repeats(text)) score -= 4;
    if (/\bUIN\b/.test(text)) score -= 2; // a page header ran into the clause
    if (/^[^a-z]*$/.test(text)) score -= 3; // a heading in capitals
    if (!best || score > best.score) best = { f: { topic, clause, page: pageOf(doc, seg), seg }, score };
  }
  return best && best.score >= 3 ? best.f : null;
}

export const findAll = (doc: ParsedDoc): Finding[] => TOPICS.map((t) => findClause(doc, t)).filter((f) => f !== null);
