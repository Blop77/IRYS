import { addDocument, addEntry, addSignal, type Blackboard, type BoardDocument, type Entry } from "./board.ts";
import { downstream } from "./depend.ts";
import { EXAMPLE_BILL, copayPercent, copayShare, extraCost, impactOf, rupees, type Bill, type Impact } from "./impact.ts";
import { Matcher, type MatchResult } from "./match.ts";
import { parseDoc } from "./text.ts";
import { TOPICS, findAll, findClause, type Topic } from "./topics.ts";

const topicOf = (e: Entry): Topic | undefined => TOPICS.find((t) => e.tags.includes(`topic:${t.id}`));

/** Year one: read the policy and save an answer, with its clause, for each question we can find. */
export function savePolicy(bb: Blackboard, name: string, text: string, bill: Bill = EXAMPLE_BILL): BoardDocument {
  const doc = addDocument(bb, name, text, "fully_read");
  const parsed = parseDoc(text);
  for (const f of findAll(parsed)) {
    addEntry(bb, {
      type: "observation", label: f.topic.label, content: f.clause, confidence: 0.9, tags: [`topic:${f.topic.id}`],
      source: { document: doc.id, section: f.page ? `page ${f.page}` : "", evidence: f.clause },
    });
  }
  const copay = bb.entries.find((e) => e.source?.document === doc.id && e.tags.includes("topic:copay"));
  const pct = copay ? copayPercent(copay.content, bill.age) : null;
  if (copay && pct !== null) {
    const share = copayShare(bill, pct);
    const calc = addEntry(bb, {
      type: "calculation", label: "Our share of a big bill", confidence: 0.8, tags: ["example"],
      content: `On a ${rupees(bill.total)} hospital bill we would pay ${share ? `about ${rupees(share)}` : "nothing"} as co-payment.`,
    });
    const plan = addEntry(bb, {
      type: "strategy", label: "Money to keep aside", confidence: 0.8, tags: ["example"],
      content: share ? `Keep at least ${rupees(share)} aside for a hospital stay.` : "We do not need savings set aside for co-payment.",
    });
    copay.supports_entries.push(calc.id);
    calc.supports_entries.push(plan.id);
  }
  return doc;
}

export interface CheckedFinding extends MatchResult {
  entry: Entry;
  topic: Topic | null;
  replacement: Entry | null;
  /** The clause sends the reader to a table, and tables are not compared. */
  seeTable: boolean;
  impact: Impact | null;
}

export interface StaleConclusion { entry: Entry; because: string }
export interface NewClause { topic: Topic; clause: string; page: number | null; entry: Entry }

export interface RenewalReport {
  oldDoc: BoardDocument;
  newDoc: BoardDocument;
  findings: CheckedFinding[];
  conclusions: StaleConclusion[];
  /** Topics the new policy covers that the old one did not */
  additions: NewClause[];
  /** Subjects neither policy gave a clear answer on. Silence must not look like good news. */
  missing: Topic[];
  questions: string[];
  /** Extra out-of-pocket cost of every priced change together, null when none has a price */
  extraCost: number | null;
}

/**
 * Load a new version of a document already on the board and re-check every active
 * finding that quoted the old one.
 *  - changed: the finding is superseded by a new one quoting the new clause
 *  - review:  the finding is disputed, which stops bb_convergence from passing
 *  - holds / reworded: left alone
 * Every conclusion that rests on a changed or disputed finding is disputed as well.
 */
export function applyNewVersion(bb: Blackboard, oldDocId: string, name: string, text: string, bill: Bill = EXAMPLE_BILL): RenewalReport {
  const oldDoc = bb.documents.find((d) => d.id === oldDocId);
  if (!oldDoc) throw new Error(`No document ${oldDocId} on this board`);
  const before = bb.entries.filter((e) => e.source?.document === oldDocId && (e.status === "active" || e.status === "disputed"));

  bb.iteration++;
  const newDoc = addDocument(bb, name, text, "partially_read");
  const oldParsed = parseDoc(oldDoc.text);
  const newParsed = parseDoc(text);
  const matcher = new Matcher(oldParsed, newParsed);
  const stale: string[] = [];
  const questions: string[] = [];

  const findings = before.map((entry): CheckedFinding => {
    const r = matcher.check(entry.source!.evidence || entry.content);
    const topic = topicOf(entry) ?? null;
    if (r.verdict === "review" && r.similarity < 0.6 && topic) {
      // The old clause has no real counterpart. Show what the new policy says on the subject instead.
      const now = findClause(newParsed, topic);
      // Two independent searches, by wording and by subject, landed on the same clause and its terms differ.
      if (now && r.new && r.termsDiffer && now.clause === r.new.text) {
        r.verdict = "changed";
        r.reason = "The clause on this subject was rewritten and its terms are different.";
      } else {
        r.new = now && { text: now.clause, page: now.page };
        r.removed = r.added = [];
        r.reason = now ? "The old clause is gone. The new policy covers this subject in different words, so read both." : "The old clause is gone, and we found nothing on this subject in the new policy.";
      }
    }
    const seeTable = /\btable\b/i.test(r.old.text);
    let replacement: Entry | null = null;
    if (r.verdict === "changed" && r.new) {
      stale.push(entry.id);
      replacement = addEntry(bb, {
        type: "observation", label: entry.label, content: r.new.text, confidence: 0.8, tags: [...entry.tags],
        source: { document: newDoc.id, section: r.new.page ? `page ${r.new.page}` : "", evidence: r.new.text },
        supersedes_entries: [entry.id],
      });
    } else if (r.verdict === "review") {
      stale.push(entry.id);
      entry.status = "disputed";
      addSignal(bb, { type: "source_gap", priority: "high", origin_entry: entry.id, content: `Re-check ${entry.id} (${entry.label || "finding"}) against ${name}: ${r.reason}` });
    }
    if (topic && (r.verdict === "changed" || r.verdict === "review")) questions.push(topic.ask);
    const impact = topic && r.new && r.verdict === "changed" ? impactOf(topic.id, r.old.text, r.new.text, bill) : null;
    return { ...r, entry, topic, replacement, seeTable, impact };
  });

  const byId = new Map(bb.entries.map((e) => [e.id, e]));
  const conclusions = [...downstream(bb.entries, stale)].flatMap(([id, via]): StaleConclusion[] => {
    const entry = byId.get(id)!;
    if (entry.status !== "active") return [];
    entry.status = "disputed";
    addSignal(bb, { type: "convergence_gap", priority: "critical", origin_entry: id, content: `${id} (${entry.label || "conclusion"}) relied on ${via}, which ${name} no longer supports. Work it out again.` });
    return [{ entry, because: via }];
  });

  // Silence can go stale too: a limit that was not there last year.
  const known = new Set(findAll(oldParsed).map((f) => f.topic.id));
  for (const f of findings) if (f.topic) known.add(f.topic.id);
  const additions = findAll(newParsed).filter((f) => !known.has(f.topic.id)).map((f): NewClause => {
    questions.push(f.topic.ask);
    const entry = addEntry(bb, {
      type: "observation", label: f.topic.label, content: f.clause, confidence: 0.7, tags: [`topic:${f.topic.id}`, "new-in-this-version"],
      source: { document: newDoc.id, section: f.page ? `page ${f.page}` : "", evidence: f.clause },
    });
    return { topic: f.topic, clause: f.clause, page: f.page, entry };
  });

  for (const a of additions) known.add(a.topic.id);
  const missing = TOPICS.filter((t) => !known.has(t.id));

  const extra = extraCost(findings.filter((f) => f.impact).map((f) => ({ topic: f.topic!.id, old: f.old.text, new: f.new!.text })), bill);
  const versions = (bb.metadata.document_versions ??= {}) as Record<string, unknown>;
  versions[newDoc.id] = { version_of: oldDocId, checks: findings.map((f) => ({ entry_id: f.entry.id, verdict: f.verdict, reason: f.reason, old: f.old.text, new: f.new?.text ?? null })) };
  return { oldDoc, newDoc, findings, conclusions, additions, missing, questions: [...new Set(questions)], extraCost: extra };
}
