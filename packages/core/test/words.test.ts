import assert from "node:assert/strict";
import { test } from "node:test";
import { diffWords } from "../src/index.ts";

const changed = (p: Array<{ text: string; same: boolean }>) => p.filter((x) => !x.same).map((x) => x.text.trim());
const whole = (p: Array<{ text: string }>) => p.map((x) => x.text).join("");

test("only the words that differ are marked", () => {
  const a = "The insured person shall be notified three months before the changes are effected.";
  const b = "The Insured Person shall be notified thirty days before the changes are effected.";
  const d = diffWords(a, b);
  assert.deepEqual(changed(d.before), ["three months"]);
  assert.deepEqual(changed(d.after), ["thirty days"]);
  assert.ok(d.alike > 0.8);
});

test("no text is lost or added when a clause is split up", () => {
  const a = "No co-payment applies\nto any claim under  this policy.", b = "A co-payment of 20% applies to every claim, for those aged 61 and above.";
  const d = diffWords(a, b);
  assert.equal(whole(d.before), a);
  assert.equal(whole(d.after), b);
  assert.deepEqual(diffWords("", "").alike, 1);
});

test("unrelated clauses score low, so they are shown without marks", () => {
  assert.ok(diffWords("Cost of health check-up up to the limits in the table below.", "All tests must be done on the same date.").alike < 0.4);
});
