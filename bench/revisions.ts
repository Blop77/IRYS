// npm run bench:real
// Real revisions of real policies. Every saved answer was judged by reading both wordings,
// before looking at the tool's verdict. "first_run" is what the tool said the first time
// it saw these documents; "now" is what the current code says about the same clauses.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { TOPICS, addDocument, addEntry, applyNewVersion, createBoard, detectVersionOf, parseDoc, sliceText } from "../packages/core/src/index.ts";
import { loadText, sources, type Source } from "./docs.ts";

interface Label { pair: string; topic: string; clause: string; truth: "outdated" | "unchanged" | "arguable"; why?: string; first_run: string }
const data: { documents: Array<Source & { uin: string }>; pairs: Array<[string, string]>; labels: Label[] } = JSON.parse(readFileSync(new URL("revisions.json", import.meta.url), "utf8"));
const text = new Map(await Promise.all(data.documents.map(async (d) => [d.id, await loadText(d)] as const)));
const flagged = (v: string) => v === "changed" || v === "review";
const flat = (s: string) => s.replace(/\s+/g, " ").toLowerCase();

const rows: Array<Label & { now: string; search: boolean }> = [];
const unjudged: string[] = [];
for (const [a, b] of data.pairs) {
  const bb = createBoard("renewal", "bench");
  const doc = addDocument(bb, a, text.get(a)!, "fully_read");
  const wanted = data.labels.filter((l) => l.pair === `${a} > ${b}`);
  const parsed = parseDoc(doc.text);
  const clauses = new Map(parsed.segments.map((s) => sliceText(parsed, s)).map((c) => [createHash("sha256").update(c).digest("hex").slice(0, 12), c]));
  for (const l of wanted) {
    const clause = clauses.get(l.clause);
    if (!clause) { unjudged.push(`${l.pair}: ${l.topic}`); continue; }
    addEntry(bb, { type: "observation", label: TOPICS.find((t) => t.id === l.topic)!.label, content: clause, tags: [`topic:${l.topic}`], source: { document: doc.id, section: "", evidence: clause } });
  }
  const next = flat(text.get(b)!);
  for (const f of applyNewVersion(bb, "doc_1", b, text.get(b)!).findings) {
    const clause = createHash("sha256").update(f.old.text).digest("hex").slice(0, 12);
    const label = data.labels.find((l) => l.pair === `${a} > ${b}` && l.topic === f.topic?.id && l.clause === clause);
    if (label) rows.push({ ...label, now: f.verdict, search: !next.includes(flat(f.old.text)) });
  }
}

// The policies of the simulated benchmark join in here, so more products can be confused.
const product = new Map([...data.documents.map((d) => [d.id, d.title] as const), ...sources.map((d) => [d.id, d.title.replace(/,[^,]*$/, "").replace("Optima Secure", "my: Optima Secure")] as const)]);
for (const [id, t] of await Promise.all(sources.map(async (d) => [d.id, await loadText(d)] as const))) text.set(id, t);
let linked = 0, same = 0, wrong = 0, different = 0;
const mistakes: string[] = [];
for (const [a, ta] of text) for (const [b, tb] of text) {
  if (a === b) continue;
  const bb = createBoard("link", "bench");
  addDocument(bb, a, ta);
  const link = detectVersionOf(bb, b, tb) !== null;
  if (product.get(a) === product.get(b)) { same++; link ? linked++ : mistakes.push(`${a} > ${b} not linked`); } else { different++; if (link) { wrong++; mistakes.push(`${a} > ${b} linked`); } }
}

const count = (truth: string, test: (r: (typeof rows)[number]) => boolean) => {
  const r = rows.filter((x) => x.truth === truth);
  const n = r.filter(test).length;
  return `${n} of ${r.length} (${((100 * n) / r.length).toFixed(1)}%)`;
};
let md = "### Real revisions\n\n| System | Outdated answers caught | False alarms |\n|---|---|---|\n";
for (const [name, test] of [["StillCovered, first run", (r) => flagged(r.first_run)], ["StillCovered, now", (r) => flagged(r.now)], ["Exact quote search", (r) => r.search]] as Array<[string, (r: (typeof rows)[number]) => boolean]>)
  md += `| ${name} | ${count("outdated", test)} | ${count("unchanged", test)} |\n`;
md += `\n${rows.filter((r) => r.truth === "arguable").length} more answers could be argued either way and are not counted.\n`;
md += `\nVersions of one product linked: ${linked} of ${same}. Different products wrongly linked: ${wrong} of ${different}.${mistakes.length ? ` ${mistakes.join("; ")}.` : ""}\n`;
if (unjudged.length) md += `\nJudged clauses that could not be found again: ${unjudged.join("; ")}.\n`;
md += "\n| Policy | Answer | Judged | First run | Now | What changed |\n|---|---|---|---|---|---|\n";
for (const r of rows.filter((x) => x.truth !== "unchanged" || flagged(x.now) || flagged(x.first_run))) md += `| ${r.pair} | ${r.topic} | ${r.truth} | ${r.first_run} | ${r.now} | ${r.why ?? ""} |\n`;
console.log(md);
writeFileSync(new URL("revisions.md", import.meta.url), md);
