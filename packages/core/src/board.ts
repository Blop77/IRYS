// The same state shape as @iqidis/blackboard-mcp 0.2.4 (MIT), so either tool can
// open the other's .blackboard/<id>/state.json. Extra data lives under metadata.

export interface EntrySource { document: string; section: string; evidence: string }
export type EntryType = "observation" | "analysis" | "calculation" | "strategy" | "gap";
export type EntryStatus = "active" | "disputed" | "superseded" | "retracted";

export interface Entry {
  id: string;
  type: EntryType;
  label: string;
  content: string;
  source: EntrySource | null;
  confidence: number;
  status: EntryStatus;
  tags: string[];
  created_by: string;
  iteration: number;
  opens_questions: string[];
  supports_entries: string[];
  contradicts_entries: string[];
  supersedes_entries: string[];
  addresses_signals: string[];
}

export interface Signal {
  id: string;
  type: "question" | "convergence_gap" | "contradiction_resolution" | "source_gap";
  content: string;
  origin_entry: string;
  priority: "low" | "medium" | "high" | "critical";
  status: "open" | "addressed" | "expired";
  addressed_by: string | null;
  iteration_created: number;
}

export interface BoardDocument {
  id: string;
  name: string;
  text: string;
  sections: string[];
  sections_read: string[];
  read_status: "unread" | "partially_read" | "fully_read";
}

export interface Blackboard {
  id: string;
  task: string;
  iteration: number;
  entries: Entry[];
  signals: Signal[];
  documents: BoardDocument[];
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

const nextId = (prefix: string, items: Array<{ id: string }>) =>
  prefix + (1 + Math.max(0, ...items.map((x) => Number.parseInt(x.id.slice(prefix.length), 10) || 0)));

export function createBoard(task: string, id: string, now = new Date().toISOString()): Blackboard {
  return { id, task, iteration: 0, entries: [], signals: [], documents: [], metadata: {}, created_at: now, updated_at: now };
}

export function addDocument(bb: Blackboard, name: string, text: string, read: BoardDocument["read_status"] = "unread"): BoardDocument {
  const doc: BoardDocument = { id: nextId("doc_", bb.documents), name, text, sections: [], sections_read: [], read_status: read };
  bb.documents.push(doc);
  return doc;
}

export function addEntry(bb: Blackboard, e: Pick<Entry, "type" | "content"> & Partial<Entry>): Entry {
  const entry: Entry = {
    label: "", source: null, confidence: 0.7, status: "active", tags: [], created_by: "stillcovered", iteration: bb.iteration,
    opens_questions: [], supports_entries: [], contradicts_entries: [], supersedes_entries: [], addresses_signals: [],
    ...e,
    id: nextId("e", bb.entries),
  };
  bb.entries.push(entry);
  for (const id of entry.supersedes_entries) {
    const target = bb.entries.find((x) => x.id === id);
    if (target) target.status = "superseded";
  }
  return entry;
}

export function addSignal(bb: Blackboard, s: Pick<Signal, "type" | "content" | "origin_entry" | "priority">): Signal {
  const same = bb.signals.find((x) => x.status === "open" && x.content.toLowerCase() === s.content.toLowerCase());
  if (same) return same;
  const signal: Signal = { ...s, id: nextId("s", bb.signals), status: "open", addressed_by: null, iteration_created: bb.iteration };
  bb.signals.push(signal);
  return signal;
}

/** The checks bb_convergence makes in blackboard-mcp 0.2.4. test/irys.test.ts compares this with the real server. */
export function convergence(bb: Blackboard): { converged: boolean; blockers: string[] } {
  const critical = bb.signals.filter((s) => s.status === "open" && s.priority === "critical").length;
  const disputed = bb.entries.filter((e) => e.status === "disputed").length;
  const unread = bb.documents.filter((d) => d.read_status === "unread").length;
  const blockers: string[] = [];
  if (critical) blockers.push(`${critical} critical signal(s) unresolved`);
  if (disputed) blockers.push(`${disputed} disputed entry/entries`);
  if (unread) blockers.push(`${unread} document(s) completely unread`);
  return { converged: blockers.length === 0, blockers };
}

/** What bb_synthesis tells an agent it must include in the final answer. */
export const mustInclude = (bb: Blackboard): Entry[] => bb.entries.filter((e) => e.status === "active" && e.confidence >= 0.6);

/**
 * Entries that rest on `id`, directly.
 *
 * supports_entries means "this entry supports that one", so the target depends on
 * the holder. But an agent records its conclusion last and can only point back at
 * existing ids, so a conclusion often lists the observations it was drawn from. An
 * observation is grounded in a document and never rests on a conclusion, so that
 * link is read the other way round.
 */
export function dependentsOf(bb: Blackboard, id: string): Entry[] {
  const target = bb.entries.find((e) => e.id === id);
  if (!target) return [];
  const derived = (e: Entry) => e.type !== "observation";
  return bb.entries.filter((e) => {
    if (e.id === id || !derived(e)) return false;
    return target.supports_entries.includes(e.id) || (!derived(target) && e.supports_entries.includes(id));
  });
}

/** Everything downstream of `ids`, mapped to the entry that led to it. */
export function downstream(bb: Blackboard, ids: string[]): Map<string, string> {
  const via = new Map<string, string>();
  const queue = [...ids];
  const start = new Set(ids);
  while (queue.length) {
    const id = queue.shift()!;
    for (const d of dependentsOf(bb, id)) {
      if (via.has(d.id) || start.has(d.id)) continue;
      via.set(d.id, id);
      queue.push(d.id);
    }
  }
  return via;
}
