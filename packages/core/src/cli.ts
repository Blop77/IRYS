#!/usr/bin/env node
// stillcovered <last-year.pdf|txt> <this-year.pdf|txt> [--age 63] [--bill 300000] [--save <folder>]
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { EXAMPLE_BILL, applyNewVersion, convergence, createBoard, detectVersionOf, pdfToText, rupees, savePolicy, type PdfDocument } from "./index.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { age: { type: "string" }, bill: { type: "string" }, save: { type: "string" } },
});
const [oldFile, newFile] = positionals;
if (!oldFile || !newFile) {
  console.error("Usage: stillcovered <last-year.pdf|txt> <this-year.pdf|txt> [--age 63] [--bill 300000] [--save <folder>]");
  process.exit(2);
}

async function load(file: string): Promise<string> {
  if (!/\.pdf$/i.test(file)) return readFileSync(file, "utf8");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfToText((await getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise) as unknown as PdfDocument);
}

const bill = { ...EXAMPLE_BILL, age: Number(values.age ?? EXAMPLE_BILL.age), total: Number(values.bill ?? EXAMPLE_BILL.total) };
const [oldText, newText] = await Promise.all([load(oldFile), load(newFile)]);
const bb = createBoard("Is last year's understanding of this policy still right?", randomUUID().slice(0, 8));
const oldDoc = savePolicy(bb, basename(oldFile), oldText, bill);
const link = detectVersionOf(bb, basename(newFile), newText);
console.log(link ? `Same policy, new version: ${link.reason}.` : "Warning: these do not look like two versions of the same policy.");
const report = applyNewVersion(bb, oldDoc.id, basename(newFile), newText, bill);

const at = (c: { page: number | null }) => (c.page ? ` (page ${c.page})` : "");
const mark = { changed: "NO LONGER TRUE", review: "CHECK THIS", reworded: "still true, reworded", holds: "still true" };
for (const v of ["changed", "review"] as const) {
  for (const f of report.findings.filter((x) => x.verdict === v)) {
    console.log(`\n${mark[v]}: ${f.entry.label}\n  ${f.reason}\n  Last year${at(f.old)}: ${f.old.text}`);
    console.log(f.new ? `  This year${at(f.new)}: ${f.new.text}` : "  This year: nothing found");
    if (f.impact) console.log(`  You pay: ${rupees(f.impact.before)} -> ${rupees(f.impact.after)} (${f.impact.working}; example only)`);
  }
}
for (const c of report.conclusions) console.log(`\nWORK THIS OUT AGAIN: ${c.entry.content}\n  It relied on ${c.because}.`);
for (const a of report.additions) console.log(`\nONLY FOUND THIS YEAR: ${a.topic.label}${at(a)}: ${a.clause}`);
if (report.extraCost) console.log(`\nTogether, on this example: ${rupees(Math.abs(report.extraCost))} ${report.extraCost > 0 ? "more" : "less"} out of your pocket.`);
console.log();
for (const f of report.findings) if (f.verdict === "holds" || f.verdict === "reworded") console.log(`${mark[f.verdict]}: ${f.entry.label}${f.seeTable ? " (the amounts are in a table, which is not compared)" : ""}`);
if (report.missing.length) console.log(`\nNo clear answer found, so check these yourself: ${report.missing.map((t) => t.label).join(", ")}`);
if (report.questions.length) console.log(`\nAsk the insurer:\n${report.questions.map((q) => `  - ${q}`).join("\n")}`);
const c = convergence(bb);
console.log(`\nBoard ${bb.id}: ${c.converged ? "converged" : `not converged (${c.blockers.join(", ")})`}`);
console.log("This is not legal or insurance advice. Confirm with the insurer before you renew.");
if (values.save) {
  const dir = join(values.save, ".blackboard", bb.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "state.json"), JSON.stringify(bb, null, 2));
  console.log(`Saved ${join(dir, "state.json")}`);
}
