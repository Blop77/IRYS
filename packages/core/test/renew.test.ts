import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  Matcher, addDocument, addEntry, applyNewVersion, convergence, copayPercent, createBoard, detectVersionOf,
  mustInclude, parseDoc, roomLimit, savePolicy, type Verdict,
} from "../src/index.ts";

const read = (y: number) => readFileSync(new URL(`../../../data/synthetic/parivar-care-${y}.txt`, import.meta.url), "utf8");

function renew() {
  const bb = createBoard("Is Mum still covered?", "demo");
  savePolicy(bb, "2025", read(2025));
  return { bb, report: applyNewVersion(bb, "doc_1", "2026", read(2026)) };
}

test("the sample pair gives the right verdict for every saved answer", () => {
  const { report } = renew();
  const got = Object.fromEntries(report.findings.map((f) => [f.topic!.id, f.verdict]));
  assert.deepEqual(got, {
    copay: "changed", room: "changed", ped: "reworded", specific: "holds", cataract: "holds", prehosp: "reworded",
    posthosp: "reworded", ambulance: "holds", ayush: "holds", loading: "holds", grace: "holds",
  });
  assert.deepEqual(report.additions.map((a) => a.topic.id), ["checkup"]);
});

test("rupee impact comes from the clause and the bill", () => {
  const { report } = renew();
  const impact = Object.fromEntries(report.findings.filter((f) => f.impact).map((f) => [f.topic!.id, [f.impact!.before, f.impact!.after]]));
  assert.deepEqual(impact, { copay: [0, 60_000], room: [0, 5_000] });
  // 5,000 of room rent is refused, then 20% of the remaining 2,95,000. Not 65,000.
  assert.equal(report.extraCost, 64_000);
});

test("co-payment never goes past the sum insured", () => {
  const bb = createBoard("t", "x");
  const bill = { total: 1_000_000, age: 70, sumInsured: 500_000, roomPerDay: 4_000, days: 5 };
  savePolicy(bb, "2025", read(2025), bill);
  const report = applyNewVersion(bb, "doc_1", "2026", read(2026), bill);
  assert.equal(report.findings.find((f) => f.topic!.id === "copay")!.impact!.after, 100_000);
  assert.equal(report.extraCost, 100_000);
});

test("the whole chain of conclusions is flagged and convergence stops passing", () => {
  const bb = createBoard("t", "demo");
  savePolicy(bb, "2025", read(2025));
  assert.equal(convergence(bb).converged, true);
  const report = applyNewVersion(bb, "doc_1", "2026", read(2026));
  assert.deepEqual(report.conclusions.map((c) => c.entry.type), ["calculation", "strategy"]);
  assert.equal(convergence(bb).converged, false);
  assert.ok(!mustInclude(bb).some((e) => /No co-payment/.test(e.content)));
  assert.ok(mustInclude(bb).some((e) => /co-payment of 20%/.test(e.content)));
});

test("a conclusion that lists its evidence backwards is still flagged", () => {
  const bb = createBoard("t", "x");
  addDocument(bb, "a", "Co-payment: No co-payment applies to any claim.", "fully_read");
  const obs = addEntry(bb, { type: "observation", content: "c", source: { document: "doc_1", section: "", evidence: "No co-payment applies to any claim" } });
  const end = addEntry(bb, { type: "analysis", content: "We pay nothing", supports_entries: [obs.id] });
  applyNewVersion(bb, "doc_1", "b", "Co-payment: A co-payment of 20% applies to any claim.");
  assert.equal(obs.status, "superseded");
  assert.equal(end.status, "disputed");
});

test("version linking accepts the revision and rejects another policy", () => {
  const bb = createBoard("t", "x");
  addDocument(bb, "2025", read(2025));
  assert.equal(detectVersionOf(bb, "2026", read(2026))?.doc_id, "doc_1");
  assert.equal(detectVersionOf(bb, "other", "UIN: YYYHLIP25001V012526 Room rent is payable at actuals for every insured person."), null);
});

const cases: Array<[string, string, string, Verdict]> = [
  ["same words, hyphen broken over a line", "Co-payment of 30% applies to all claims.", "Co-pay-\nment of 30%\napplies to all claims.", "holds"],
  ["20% is not found inside 120%", "The benefit is 20% of the sum insured.", "The benefit is 120% of the sum insured.", "changed"],
  ["years and months are the same length", "Excluded until 24 months of continuous cover.", "Excluded until 2 years of continuous cover.", "reworded"],
  ["a condition is added after the quote", "Co-payment of 10% applies to all claims.", "Co-payment of 10% applies to all claims and 30% outside the network.", "review"],
  ["covered becomes not covered", "Expenses for home nursing after discharge are covered.", "Expenses for home nursing after discharge are not covered.", "changed"],
  ["lakh and digits are the same amount", "Transplant cover is limited to Rs. 5 lakh per year.", "Transplant cover is limited to Rs. 5,00,000/- per year.", "holds"],
  ["a second not is added", "Illness in the first 30 days is excluded except accidents, provided the same are covered.", "Illness in the first 30 days is excluded except accidents, provided the same are not covered.", "changed"],
  ["the unit is cut off after the same figure", "Medicines are covered for up to 180 days after discharge from the hospital.", "Medicines are covered after discharge from the hospital for up to 180", "review"],
  ["clause removed", "Expenses for home nursing after discharge are covered.", "Ambulance charges are payable up to Rs. 2,000.", "review"],
];
for (const [name, a, b, want] of cases) {
  test(`matcher: ${name}`, () => assert.equal(new Matcher(parseDoc(a), parseDoc(b)).check(a).verdict, want));
}

test("the calculator refuses to guess", () => {
  assert.equal(copayPercent("No co-payment applies", 63), 0);
  assert.equal(copayPercent("co-payment of 20% for insured persons aged 61 years and above", 63), 20);
  assert.equal(copayPercent("co-payment of 20% for insured persons aged 61 years and above", 60), 0);
  assert.equal(copayPercent("co-payment of 10% in network and 30% elsewhere", 63), null);
  assert.equal(copayPercent("co-payment of 20% for treatment in Zone A", 63), null);
  assert.equal(roomLimit("as per the table given below", 500_000), null);
  assert.equal(roomLimit("1% of the sum insured, at most Rs. 4,000", 500_000), 4_000);
});

test("a deleted clause is not replaced by its near-identical twin", () => {
  const twin = (x: string) => `${x} means a facility to transfer the credits gained for waiting periods within 45 days to another health insurance policy.`;
  const old = parseDoc(`${twin("Migration")}\n\n${twin("Portability")}`);
  assert.equal(new Matcher(old, parseDoc(twin("Portability"))).check(twin("Migration")).verdict, "review");
});
