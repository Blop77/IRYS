// npm run bench
// How many outdated answers are caught when a policy changes, and how many good
// answers are wrongly flagged? Compared with the published Irys server.
// Each policy runs in its own process; the seeds and cases do not depend on the order.
import { execFile } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { Matcher, isTableText, parseDoc, factsOf, sliceText, tokenize } from "../packages/core/src/index.ts";
import { withIrys } from "../packages/core/src/irys.ts";
import { loadText, sources, type Source } from "./docs.ts";
import { EDITS } from "./edits.ts";

const SEEDS = [1, 2, 3, 4, 5];
const SYSTEMS = ["StillCovered", "Exact quote search", "Plain Irys 0.2.4"] as const;
type System = (typeof SYSTEMS)[number];

function random(seed: number) { // mulberry32
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Row { split: string; doc: string; edit: string; changesTerms: boolean; quote: string; edited: string; flagged: Record<System, boolean>; verdict: string }

async function runPolicy(src: Source): Promise<Row[]> {
  const rows: Row[] = [];
  const text = await loadText(src);
  const doc = parseDoc(text);
  const key = (s: string) => tokenize(s).map((t) => t.t).join(" ");
  const whole = key(text);
  const clauses = doc.segments.filter((s) => {
    const n = s.to - s.from;
    const clause = sliceText(doc, s);
    const facts = factsOf(doc.tokens.slice(s.from, s.to));
    const raw = text.slice(doc.tokens[s.from]!.s, doc.tokens[s.to - 1]!.e);
    const k = key(clause);
    return n >= 10 && n <= 110 && !raw.includes("\f") && !isTableText(clause) && facts.values.size > 0 && facts.values.size <= 5
      && !/@|www|http|\btel\b|phone|ombudsman|\bUIN\b/i.test(clause)
      && whole.indexOf(k) === whole.lastIndexOf(k); // a second copy would make the right answer unclear
  });

  for (const seed of SEEDS) {
    const rand = random(seed * 1000 + src.id.length);
    let out = "";
    let pos = 0;
    const planned: Array<{ quote: string; edited: string; edit: (typeof EDITS)[number] }> = [];
    for (const s of clauses) {
      const from = doc.tokens[s.from]!.s;
      const to = doc.tokens[s.to - 1]!.e;
      const raw = text.slice(from, to);
      // Half of the edits change the terms, half do not.
      const kind = rand() < 0.5;
      const options = EDITS.filter((e) => e.changesTerms === kind).flatMap((e) => { const v = e.apply(raw, rand); return v === null ? [] : [{ edit: e, v }]; });
      const { edit, v } = options[Math.floor(rand() * options.length)]!;
      out += text.slice(pos, from) + v;
      pos = to;
      planned.push({ quote: sliceText(doc, s), edited: v, edit });
    }
    out += text.slice(pos);

    const next = parseDoc(out);
    const matcher = new Matcher(doc, next);
    const flat = out.replace(/\s+/g, " ").toLowerCase();
    const kept = await withIrys(async (irys) => {
      const { blackboard_id: id } = await irys.call("bb_create", { task: "benchmark" });
      const add = async (t: string) => {
        const { doc_id } = await irys.call("bb_add_document", { blackboard_id: id, name: src.title, text: t });
        await irys.call("bb_mark_read", { blackboard_id: id, doc_id });
        return doc_id as string;
      };
      const first = await add(text);
      await irys.call("bb_add_entries", { blackboard_id: id, entries: planned.map((p) => ({ content: p.quote, confidence: 0.9, source: { document: first, evidence: p.quote } })) });
      await add(out);
      const { must_include_entries } = await irys.call("bb_synthesis", { blackboard_id: id });
      return new Set(must_include_entries.map((e: { content: string }) => e.content));
    });

    for (const p of planned) {
      const { verdict } = matcher.check(p.quote);
      rows.push({
        split: src.split, doc: src.id, edit: p.edit.name, changesTerms: p.edit.changesTerms, quote: p.quote, edited: p.edited.replace(/\s+/g, " ").trim(), verdict,
        flagged: {
          StillCovered: verdict === "changed" || verdict === "review",
          "Exact quote search": !flat.includes(p.quote.replace(/\s+/g, " ").toLowerCase()),
          "Plain Irys 0.2.4": !kept.has(p.quote),
        },
      });
    }
  }
  return rows;
}

const only = process.argv[2];
if (only) {
  const out = JSON.stringify(await runPolicy(sources.find((s) => s.id === only)!));
  await new Promise<void>((done) => process.stdout.write(out, () => done())); // exiting early would cut the output short
  process.exit(0);
}

const results = new URL("results.md", import.meta.url);
rmSync(results, { force: true }); // a failed run must not leave old numbers behind
const run = promisify(execFile);
const rows: Row[] = (await Promise.all(sources.map(async (src) => {
  const { stdout } = await run(process.execPath, [import.meta.filename, src.id], { maxBuffer: 1 << 28 });
  return JSON.parse(stdout) as Row[];
}))).flat();

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
let md = "";
const say = (s = "") => { md += `${s}\n`; };
for (const split of ["held-out", "tuning"]) {
  const part = rows.filter((r) => r.split === split);
  const bad = part.filter((r) => r.changesTerms);
  const fine = part.filter((r) => !r.changesTerms);
  say(`### ${split === "held-out" ? "Held-out policies (never used for tuning)" : "Tuning policies"}`);
  say();
  say("| System | Outdated answers caught | False alarms |");
  say("|---|---|---|");
  for (const s of SYSTEMS) {
    const hit = bad.filter((r) => r.flagged[s]).length;
    const alarm = fine.filter((r) => r.flagged[s]).length;
    say(`| ${s} | ${hit} of ${bad.length} (${pct(hit, bad.length)}) | ${alarm} of ${fine.length} (${pct(alarm, fine.length)}) |`);
  }
  say();
  say("| Edit | Terms change? | Flagged by StillCovered |");
  say("|---|---|---|");
  for (const e of EDITS) {
    const r = part.filter((x) => x.edit === e.name);
    const f = r.filter((x) => x.flagged.StillCovered).length;
    if (r.length) say(`| ${e.name} | ${e.changesTerms ? "yes" : "no"} | ${f} of ${r.length} (${pct(f, r.length)}) |`);
  }
  say();
}
console.log(`\n${md}`);
writeFileSync(results, md);
writeFileSync(new URL("rows.json", import.meta.url), JSON.stringify(rows, null, 1));
