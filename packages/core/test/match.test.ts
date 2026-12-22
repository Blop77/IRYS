import assert from "node:assert/strict";
import { test } from "node:test";
import { Matcher, TOPICS, addDocument, createBoard, detectVersionOf, downstream, findClause, parseDoc } from "../src/index.ts";

const pad = "This Agreement is governed by the laws of England and Wales.\n\nThe Borrower keeps proper books and records at its registered office.\n\n";
const flagged = (a: string, b: string) => {
  const { verdict } = new Matcher(parseDoc(pad + a), parseDoc(pad + b)).check(a.replace(/\.$/, ""));
  return verdict === "changed" || verdict === "review";
};

test("changes of currency, scale, unit, permission and frequency are noticed", () => {
  const fee = (x: string) => `The Supplier's total liability under this contract is capped at ${x} in aggregate.`;
  assert.equal(flagged(fee("$50,000"), fee("€50,000")), true);
  assert.equal(flagged(fee("$1.2 million"), fee("$1.2 billion")), true);
  const idle = (x: string) => `The gateway closes idle connections after ${x} of silence.`;
  assert.equal(flagged(idle("30 seconds"), idle("30 minutes")), true);
  const paint = (x: string) => `The Tenant ${x} repaint the premises before the lease ends.`;
  assert.equal(flagged(paint("may"), paint("shall")), true);
  const report = (x: string) => `The Supplier sends usage reports to the Customer on a ${x} basis.`;
  assert.equal(flagged(report("monthly"), report("yearly")), true);
});

test("the same terms written differently are not flagged", () => {
  const fee = (x: string) => `The Supplier's total liability under this contract is capped at ${x} in aggregate.`;
  assert.equal(flagged(fee("$50M"), fee("$50 million")), false);
  assert.equal(flagged(fee("Rs. 5,00,000"), fee("5 lakh")), false);
  const notice = (x: string) => `Either party gives ${x} notice before ending the services.`;
  assert.equal(flagged(notice("two weeks"), notice("14 days")), false);
});

test("a limit printed without a currency sign is still found", () => {
  const doc = parseDoc("Cataract surgery per eye: limited to 15,000 for each insured person in a policy period.\n");
  assert.ok(findClause(doc, TOPICS.find((t) => t.id === "cataract")!));
});

test("Markdown headings separate clauses", () => {
  const md = "# Fees\nThe Borrower pays the Agent a fee of $50,000 each year.\n# Notice\nEither party may leave by giving 30 days written notice.\n";
  assert.equal(new Matcher(parseDoc(md), parseDoc(md.replace("$50,000", "$75,000"))).check("giving 30 days written notice").verdict, "holds");
});

test("conclusions are followed through other conclusions, whichever way they are linked", () => {
  const e = (id: string, type: string, supports_entries: string[] = []) => ({ id, type, supports_entries });
  const back = [e("fact", "observation"), e("sum", "calculation", ["fact"]), e("plan", "strategy", ["sum"]), e("other", "analysis")];
  assert.deepEqual([...downstream(back, ["fact"])], [["sum", "fact"], ["plan", "sum"]]);
  const forward = [e("fact", "observation", ["sum"]), e("sum", "calculation", ["plan"]), e("plan", "strategy")];
  assert.deepEqual([...downstream(forward, ["fact"])], [["sum", "fact"], ["plan", "sum"]]);
  assert.deepEqual([...downstream(back, ["plan"])], []);
});

test("the product name beside the UIN decides which policies are versions of one another", () => {
  const shared = Array.from({ length: 8 }, (_, i) => `The Company shall pay the standard benefit number ${i + 20} to every insured person named here.\n`).join("");
  const policy = (name: string, uin: string) => `${shared}UIN: ${name} - ${uin}\nPremium received by the office 2 of 11 Unique Identification No.: ${uin}\n`;
  const link = (a: string, b: string) => {
    const bb = createBoard("t", "x");
    addDocument(bb, "a", a);
    return detectVersionOf(bb, "b", b) !== null;
  };
  const restore = policy("Optima Restore", "HDFHLIP25012V082425");
  assert.equal(link(restore, policy("Optima Restore", "HDFHLIP26055V102526")), true);
  assert.equal(link(restore, policy("Optima Secure", "HDFHLIP26058V082526")), false);
  // The insurer code changed when Max Bupa became Niva Bupa.
  assert.equal(link(policy("Senior First", "MAXHLIP21575V012021"), policy("Senior First", "NBHHLIP27053V022627")), true);
});
