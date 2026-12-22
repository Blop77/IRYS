// Runs the published @iqidis/blackboard-mcp server on boards we write.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { applyNewVersion, convergence, createBoard, mustInclude, savePolicy } from "../src/index.ts";
import { withIrys } from "../src/irys.ts";

const read = (y: number) => readFileSync(new URL(`../../../data/synthetic/parivar-care-${y}.txt`, import.meta.url), "utf8");

test("plain Irys keeps the outdated answer and says it has converged", async () => {
  await withIrys(async (irys) => {
    const { blackboard_id: id } = await irys.call("bb_create", { task: "Is Mum still covered?" });
    const add = async (name: string, y: number) => {
      const { doc_id } = await irys.call("bb_add_document", { blackboard_id: id, name, text: read(y) });
      await irys.call("bb_mark_read", { blackboard_id: id, doc_id });
      return doc_id;
    };
    const doc = await add("Parivar Care", 2025);
    await irys.call("bb_add_entries", { blackboard_id: id, entries: [{ content: "No co-payment", confidence: 0.9, source: { document: doc, evidence: "No co-payment applies to any claim under this policy" } }] });
    await add("Parivar Care", 2026);
    assert.equal((await irys.call("bb_convergence", { blackboard_id: id })).converged, true);
    const { must_include_entries } = await irys.call("bb_synthesis", { blackboard_id: id });
    assert.deepEqual(must_include_entries.map((e: { content: string }) => e.content), ["No co-payment"]);
  });
});

test("Irys opens our board and agrees with our convergence and synthesis", async () => {
  await withIrys(async (irys) => {
    const bb = createBoard("t", "ours");
    savePolicy(bb, "2025", read(2025));
    applyNewVersion(bb, "doc_1", "2026", read(2026));
    irys.write(bb);
    const c = await irys.call("bb_convergence", { blackboard_id: "ours" });
    const mine = convergence(bb);
    assert.deepEqual({ converged: c.converged, blockers: c.blockers }, mine);
    const s = await irys.call("bb_synthesis", { blackboard_id: "ours" });
    assert.deepEqual(s.must_include_entries.map((e: { id: string }) => e.id), mustInclude(bb).map((e) => e.id));
  });
});
