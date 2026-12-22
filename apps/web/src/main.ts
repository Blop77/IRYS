import "@fontsource-variable/anek-latin";
import "./style.css";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  EXAMPLE_BILL, applyNewVersion, convergence, createBoard, detectVersionOf, mustInclude, pdfToText, rupees, savePolicy,
  type Bill, type Blackboard, type CheckedFinding, type Clause, type PdfDocument, type VersionLink,
} from "@stillcovered/core";
import sampleOld from "../../../data/synthetic/parivar-care-2025.txt?raw";
import sampleNew from "../../../data/synthetic/parivar-care-2026.txt?raw";

GlobalWorkerOptions.workerSrc = workerUrl;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Policy text is untrusted, so everything reaches the page as text nodes. */
function h(tag: string, props: Record<string, string> = {}, ...kids: Array<Node | string | null>): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
  el.append(...kids.filter((k) => k !== null));
  return el;
}

interface Policy { name: string; text: string }
const SAMPLE: { old: Policy; new: Policy } = { old: { name: "Sample 2025", text: sampleOld }, new: { name: "Sample 2026", text: sampleNew } };
let old: Policy = SAMPLE.old;
let next: Policy | null = SAMPLE.new;
let bill: Bill = { ...EXAMPLE_BILL };
let board: Blackboard;

const isSample = () => old === SAMPLE.old && next === SAMPLE.new;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, s.lastIndexOf(" ", n))}…` : s);

async function read(file: File): Promise<Policy> {
  if (!/\.pdf$/i.test(file.name)) return { name: file.name, text: await file.text() };
  const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const text = await pdfToText(pdf as unknown as PdfDocument);
  if (text.replace(/\s/g, "").length < pdf.numPages * 100) throw new Error(`${file.name} looks like a scan with no readable text. Ask the insurer for the original PDF.`);
  return { name: file.name, text };
}

function clause(title: string, c: Clause | null, empty: string): HTMLElement {
  return h("div", { class: "clause" }, h("b", {}, title + (c?.page ? `, page ${c.page}` : "")), h("p", {}, c ? short(c.text, 420) : empty));
}

function item(f: CheckedFinding): HTMLElement {
  const extra = f.impact && f.impact.after - f.impact.before;
  const cost = f.impact && extra
    ? h("div", { class: "cost" }, h("strong", {}, `${rupees(f.impact.before)} → ${rupees(f.impact.after)}`), h("span", {}, "you pay, on this example"))
    : null;
  return h("article", { class: "item" },
    h("header", {}, h("div", {}, h("h3", {}, f.topic?.question ?? f.entry.label), h("p", {}, f.entry.label)), cost),
    clause("Last year", f.old, ""), clause("This year", f.new, "We found nothing on this subject."),
    h("p", { class: "why" }, f.impact && extra ? f.impact.working : f.reason));
}

function sheet(year: string, text: string, gone: boolean): HTMLElement {
  return h("div", { class: "sheet" }, h("b", {}, year), h("i"), h("i", { style: "width:70%" }),
    h("p", {}, h(gone ? "span" : "mark", gone ? { class: "gone" } : {}, short(text, 170))), h("i"), h("i", { style: "width:85%" }));
}

function show(link: VersionLink | null) {
  const report = applyNewVersion(board, "doc_1", next!.name, next!.text, bill);
  const by = (...v: string[]) => report.findings.filter((f) => v.includes(f.verdict));
  const changed = by("changed").sort((a, b) => (b.impact?.after ?? 0) - (a.impact?.after ?? 0));
  const review = by("review");
  const holds = by("holds", "reworded");
  const extra = report.extraCost ?? 0;

  if (!report.findings.length) {
    $("headline").textContent = "We could not find any answers in last year's policy";
    $("summary").textContent = "This works on full policy wordings. A schedule, brochure or scan will not have the clauses it needs.";
    $("main").hidden = true;
    $("sheets").replaceChildren();
    return;
  }
  $("main").hidden = false;
  $("headline").textContent = changed.length
    ? `${count(changed.length, "answer", "answers")} from last year ${changed.length === 1 ? "is" : "are"} now wrong`
    : review.length ? `Nothing clearly changed, but ${count(review.length, "point needs", "points need")} a look` : "Everything we checked still holds";
  $("summary").textContent = [
    extra > 0 ? `On the example bill, your family would pay ${rupees(extra)} more.` : extra < 0 ? `On the example bill, your family would pay ${rupees(-extra)} less.` : "",
    `${count(holds.length, "other answer still holds", "other answers still hold")}${changed.length && review.length ? `, and ${count(review.length, "needs", "need")} checking` : ""}.`,
  ].join(" ").trim();
  const top = changed[0] ?? review[0] ?? holds[0]!;
  $("sheets").replaceChildren(
    sheet("Last year", top.old.text, top.verdict === "changed"), sheet("This year", top.new?.text ?? "Nothing on this subject", false));
  $("note").textContent = isSample()
    ? "These are sample policies written for this demo. No insurer sells this product. Choose your own two PDFs to compare them."
    : `Compared as two versions of one policy. ${link ? `${link.reason}.` : "You chose to compare them anyway."}`;

  const priced = report.extraCost !== null;
  $("bill").hidden = $("bill-note").hidden = !priced;
  $("changed").replaceChildren(...(changed.length ? changed.map(item) : [h("p", {}, "No answer we could read has changed.")]));
  $("redo-band").hidden = !report.conclusions.length;
  $("redo").replaceChildren(...report.conclusions.map((c) => {
    const because = board.entries.find((e) => e.id === c.because);
    return h("div", { class: "row" }, c.entry.content, h("small", {}, `Relied on: ${because?.label.toLowerCase() ?? c.because}`));
  }));
  $("review-band").hidden = !review.length;
  $("review").replaceChildren(...review.map(item));
  const line = (label: string, note: string, c: string) => h("li", {}, h("details", {}, h("summary", {}, label, note ? h("small", {}, ` ${note}`) : null), h("p", {}, short(c, 500))));
  $("holds").replaceChildren(
    ...holds.map((f) => line(f.entry.label, f.seeTable ? "amounts are in a table we did not compare" : f.verdict === "reworded" ? "reworded, same terms" : "", (f.new ?? f.old).text)));
  $("added-box").hidden = !report.additions.length;
  $("added").replaceChildren(...report.additions.map((a) => line(a.topic.label, "", a.clause)));
  $("missing-box").hidden = !report.missing.length;
  $("missing").textContent = report.missing.map((t) => t.label).join(", ");
  $("questions").replaceChildren(...report.questions.map((q) => h("li", {}, q)));
  $("questions").parentElement!.hidden = !report.questions.length;

  // What the board would look like if the second policy were simply added, as the Irys blackboard does today.
  const plain = createBoard("", "plain");
  savePolicy(plain, old.name, old.text, bill);
  const was = convergence(plain);
  const now = convergence(board);
  const first = changed[0] ?? review[0];
  const current = first && mustInclude(board).find((e) => e.id === first.replacement?.id);
  const rows: Array<[string, string, string]> = [
    ["Ready to answer?", was.converged ? "Yes, converged" : "No", now.converged ? "Yes, converged" : `No: ${now.blockers.join(", ")}`],
    ["Last year's answers it would still give", `${changed.length} wrong${review.length ? `, ${review.length} unconfirmed` : ""}`, "None of these"],
  ];
  if (first) rows.push([`Its answer on ${first.entry.label.toLowerCase()}`, short(first.old.text, 140), current ? short(current.content, 160) : "Held back until someone checks it"]);
  $("irys").replaceChildren(...rows.map((r) => h("tr", {}, ...r.map((c) => h("td", {}, c)))));
}

function compare(force = false) {
  $("old-name").textContent = old.name;
  $("new-name").textContent = next?.name ?? "Not chosen yet";
  $("sample").hidden = isSample();
  if (!next) {
    $("headline").textContent = "Now add this year's policy";
    $("summary").textContent = "Use the full policy wording the insurer sent with the renewal notice.";
    $("sheets").replaceChildren();
    $("note").textContent = "";
    $("main").hidden = true;
    return;
  }
  board = createBoard("Which of last year's answers about this health policy are still right?", crypto.randomUUID().slice(0, 8));
  savePolicy(board, old.name, old.text, bill);
  const link = detectVersionOf(board, next.name, next.text);
  if (!link && !force) {
    $("headline").textContent = "These look like two different policies";
    $("summary").textContent = "Comparing different products gives misleading results. Check that both files are for the same policy.";
    const go = h("button", { type: "button" }, "Compare anyway");
    go.addEventListener("click", () => compare(true));
    $("sheets").replaceChildren(go);
    $("note").textContent = "";
    $("main").hidden = true;
    return;
  }
  show(link);
}

async function choose(which: "old" | "new", file: File | undefined) {
  if (!file) return;
  try {
    $("headline").textContent = `Reading ${file.name}`;
    const policy = await read(file);
    // A person's own file is never compared with a sample one.
    if (which === "old") { if (next === SAMPLE.new) next = null; old = policy; compare(); }
    else if (old === SAMPLE.old) { next = policy; $("new-name").textContent = policy.name; askForOld(); }
    else { next = policy; compare(); }
  } catch (e) {
    $("headline").textContent = "We could not read that file";
    $("summary").textContent = e instanceof Error ? e.message : String(e);
    $("sheets").replaceChildren();
    $("main").hidden = true;
    $("sample").hidden = false;
  }
}

function askForOld() {
  $("old-name").textContent = "Not chosen yet";
  $("headline").textContent = "Now add last year's policy";
  $("summary").textContent = "It may be in your email from when the policy was bought or last renewed.";
  $("sheets").replaceChildren();
  $("note").textContent = "";
  $("main").hidden = true;
  $("sample").hidden = false;
}

for (const which of ["old", "new"] as const) {
  const input = $<HTMLInputElement>(`${which}-file`);
  const box = input.parentElement!;
  input.addEventListener("change", () => { void choose(which, input.files?.[0]); input.value = ""; });
  box.addEventListener("dragover", () => box.classList.add("over"));
  for (const e of ["dragleave", "drop"]) box.addEventListener(e, () => box.classList.remove("over"));
}
$("sample").addEventListener("click", () => { old = SAMPLE.old; next = SAMPLE.new; compare(); });

const form = $<HTMLFormElement>("bill");
for (const [k, v] of Object.entries(bill)) $<HTMLInputElement>(k).value = String(v);
form.addEventListener("submit", (e) => e.preventDefault());
form.addEventListener("input", () => {
  const read = (k: keyof Bill) => Math.max(0, Number($<HTMLInputElement>(k).value) || 0);
  bill = { age: read("age"), total: read("total"), sumInsured: read("sumInsured"), roomPerDay: read("roomPerDay"), days: read("days") };
  compare(true);
});

$("copy").addEventListener("click", async () => {
  const text = [...$("questions").children].map((li, i) => `${i + 1}. ${li.textContent}`).join("\n");
  try { await navigator.clipboard.writeText(text); $("copy").textContent = "Copied"; } catch { $("copy").textContent = "Select the text to copy it"; }
  setTimeout(() => { $("copy").textContent = "Copy questions"; }, 2000);
});
$("download").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(board, null, 2)], { type: "application/json" }));
  h("a", { href: url, download: "state.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

compare();
