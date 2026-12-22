// npm run bench:answers
// Does the clause saved for each subject answer the question? Two rounds of policies the
// finder had never seen. The old and new finder's picks were mixed together and judged
// without showing which finder made them.
//   Round 1 showed what the first rewrite got wrong, and its misses were then fixed.
//   Round 2 was run once, with the rules already locked. That is the fair number.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { TOPICS, findClause, parseDoc } from "../packages/core/src/index.ts";
import { loadText, type Source } from "./docs.ts";

type Answer = "yes" | "partly" | "no";
interface Judged { doc: string; topic: string; clause: string; page: number | null; answers: Answer; picked_by: Array<"before" | "after"> }
const data: { documents: Array<Source & { round: 1 | 2 }>; judged: Judged[] } = JSON.parse(readFileSync(new URL("answers.json", import.meta.url), "utf8"));
const roundOf = new Map(data.documents.map((d) => [d.id, d.round]));

const row = (name: string, answers: Array<Answer | undefined>, asked: number) => {
  const n = (a: Answer) => answers.filter((x) => x === a).length;
  return `| ${name} | ${n("yes")} | ${n("partly")} | ${n("no")} | ${asked - answers.length} |\n`;
};
let md = "### Does the saved clause answer the question?\n";
for (const round of [2, 1] as const) {
  const asked = data.documents.filter((d) => d.round === round).length * TOPICS.length;
  md += `\n${round === 2 ? "Round 2: six unseen policies, rules locked beforehand" : "Round 1: five unseen policies, first attempt at the new rules"}\n\n| Finder | Answers it | Partly | Wrong clause | Said nothing |\n|---|---|---|---|---|\n`;
  for (const who of ["before", "after"] as const)
    md += row(who === "before" ? "Before" : "After", data.judged.filter((j) => roundOf.get(j.doc) === round && j.picked_by.includes(who)).map((j) => j.answers), asked);
}

const now: Array<{ answers: Answer | undefined; where: string }> = [];
await Promise.all(data.documents.map(async (d) => {
  const doc = parseDoc(await loadText(d));
  for (const t of TOPICS) {
    const f = findClause(doc, t);
    if (!f) continue;
    const id = createHash("sha256").update(f.clause).digest("hex").slice(0, 12);
    now.push({ answers: data.judged.find((j) => j.doc === d.id && j.topic === t.id && j.clause === id)?.answers, where: `${d.id} ${t.id}` });
  }
}));
now.sort((a, b) => a.where.localeCompare(b.where));
const open = now.filter((x) => !x.answers);
md += `\nToday's code on all ${data.documents.length} policies, which it has now been tuned on, so this is not a fair test:\n\n| Finder | Answers it | Partly | Wrong clause | Said nothing |\n|---|---|---|---|---|\n`;
md += row("Now", now.map((x) => x.answers), data.documents.length * TOPICS.length);
if (open.length) md += `\n${open.length} of these picks are newer than the judging and are not counted: ${open.map((x) => x.where).join(", ")}.\n`;
console.log(md);
writeFileSync(new URL("answers.md", import.meta.url), md);
