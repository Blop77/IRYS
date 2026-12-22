// npm run bench:real
// Real revisions of real policies. Every saved answer was judged by reading both wordings,
// before looking at the tool's verdict. "first_run" is what the tool said the first time
// it saw these documents; "now" is what the current code says about the same clauses.
// A second table scores the clauses today's finder picks from the same policies. Labels
// without a "first_run" were added for it.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { Matcher, TOPICS, addDocument, addEntry, applyNewVersion, createBoard, detectVersionOf, parseDoc, savePolicy, sliceText } from "../packages/core/src/index.ts";
import { loadText, sources, type Source } from "./docs.ts";

interface Label { pair: string; topic: string; clause: string; truth: "outdated" | "unchanged" | "arguable"; why?: string; first_run?: string }
const data: { documents: Array<Source & { uin: string }>; pairs: Array<[string, string]>; labels: Label[] } = JSON.parse(readFileSync(new URL("revisions.json", import.meta.url), "utf8"));
const text = new Map(await Promise.all(data.documents.map(async (d) => [d.id, await loadText(d)] as const)));
const flagged = (v: string) => v === "changed" || v === "review";
const flat = (s: string) => s.replace(/\s+/g, " ").toLowerCase();

type Row = Label & { now: string; search: boolean };
const rows: Row[] = [];
const today: Row[] = [];
/** Every judged clause, checked by the matcher alone. This is the code in the Irys patch. */
const alone: Row[] = [];
const unjudged: string[] = [];
for (const [a, b] of data.pairs) {
  const bb = createBoard("renewal", "bench");
  const doc = addDocument(bb, a, text.get(a)!, "fully_read");
  const wanted = data.labels.filter((l) => l.first_run && l.pair === `${a} > ${b}`);
  const parsed = parseDoc(doc.text);
  const clauses = new Map(parsed.segments.map((s) => sliceText(parsed, s)).map((c) => [createHash("sha256").update(c).digest("hex").slice(0, 12), c]));
  for (const l of wanted) {
    const clause = clauses.get(l.clause);
    if (!clause) { unjudged.push(`${l.pair}: ${l.topic}`); continue; }
    addEntry(bb, { type: "observation", label: TOPICS.find((t) => t.id === l.topic)!.label, content: clause, tags: [`topic:${l.topic}`], source: { document: doc.id, section: "", evidence: clause } });
  }
  const next = flat(text.get(b)!);
  const matcher = new Matcher(parsed, parseDoc(text.get(b)!));
  for (const l of data.labels) {
    const clause = l.pair === `${a} > ${b}` && clauses.get(l.clause);
    if (clause) alone.push({ ...l, now: matcher.check(clause).verdict, search: !next.includes(flat(clause)) });
  }
  const picked = createBoard("renewal", "today");
  savePolicy(picked, a, text.get(a)!);
  for (const [board, out] of [[bb, rows], [picked, today]] as const) for (const f of applyNewVersion(board, "doc_1", b, text.get(b)!).findings) {
    if (!f.topic) continue;
    const clause = createHash("sha256").update(f.old.text).digest("hex").slice(0, 12);
    const label = data.labels.find((l) => l.pair === `${a} > ${b}` && l.topic === f.topic?.id && l.clause === clause);
    if (!label) unjudged.push(`${a} > ${b}: ${f.topic.id}`);
    else out.push({ ...label, now: f.verdict, search: !next.includes(flat(f.old.text)) });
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

const count = (truth: string, test: (r: Row) => boolean, from = rows) => {
  const r = from.filter((x) => x.truth === truth);
  const n = r.filter(test).length;
  return `${n} of ${r.length} (${((100 * n) / r.length).toFixed(1)}%)`;
};
let md = "### Real revisions\n\n| System | Outdated answers caught | False alarms |\n|---|---|---|\n";
for (const [name, test] of [["StillCovered, first run", (r) => flagged(r.first_run!)], ["StillCovered, now", (r) => flagged(r.now)], ["Exact quote search", (r) => r.search]] as Array<[string, (r: Row) => boolean]>)
  md += `| ${name} | ${count("outdated", test)} | ${count("unchanged", test)} |\n`;
md += `\n${rows.filter((r) => r.truth === "arguable").length} more answers could be argued either way and are not counted.\n`;
md += `\nVersions of one product linked: ${linked} of ${same}. Different products wrongly linked: ${wrong} of ${different}.${mistakes.length ? ` ${mistakes.join("; ")}.` : ""}\n`;
if (unjudged.length) md += `\nNot judged, or not found again: ${unjudged.join("; ")}.\n`;
md += "\n| Policy | Answer | Judged | First run | Now | What changed |\n|---|---|---|---|---|---|\n";
for (const r of rows.filter((x) => x.truth !== "unchanged" || flagged(x.now) || flagged(x.first_run!))) md += `| ${r.pair} | ${r.topic} | ${r.truth} | ${r.first_run} | ${r.now} | ${r.why ?? ""} |\n`;
md += "\n### With the clauses today's finder picks\n\nThe finder was tuned on these policies, so this is a check for mistakes, not a fair test.\n\n| System | Outdated answers caught | False alarms |\n|---|---|---|\n";
md += `| StillCovered, now | ${count("outdated", (r) => flagged(r.now), today)} | ${count("unchanged", (r) => flagged(r.now), today)} |\n`;
md += `| Exact quote search | ${count("outdated", (r) => r.search, today)} | ${count("unchanged", (r) => r.search, today)} |\n`;
md += `\n${today.filter((r) => r.truth === "arguable").length} more could be argued either way.\n\n| Policy | Answer | Judged | Now | What changed |\n|---|---|---|---|---|\n`;
for (const r of today.filter((x) => (x.truth === "outdated") !== flagged(x.now) && x.truth !== "arguable")) md += `| ${r.pair} | ${r.topic} | ${r.truth} | ${r.now} | ${r.why ?? ""} |\n`;
md += "\n### The matcher alone, as used in the Irys patch\n\nAll judged clauses, with none of the insurance rules. Fixes were made after seeing some of these.\n\n| System | Outdated answers caught | False alarms |\n|---|---|---|\n";
md += `| Matcher | ${count("outdated", (r) => flagged(r.now), alone)} | ${count("unchanged", (r) => flagged(r.now), alone)} |\n`;
md += `| Exact quote search | ${count("outdated", (r) => r.search, alone)} | ${count("unchanged", (r) => r.search, alone)} |\n`;
const replaced = alone.filter((r) => r.now === "changed");
const of = (t: string) => replaced.filter((r) => r.truth === t).length;
md += `\nMarked as changed, which replaces the finding: ${replaced.length}. Outdated: ${of("outdated")}, arguable: ${of("arguable")}, wrong: ${of("unchanged")}.\n`;
console.log(md);
writeFileSync(new URL("revisions.md", import.meta.url), md);
