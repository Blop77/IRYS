# Document versions for Irys

A patch for [`@iqidis/blackboard-mcp`](https://github.com/dl1683/irys-stateful-swarms/tree/main/packages/blackboard-mcp) 0.2.4 (commit `df49048`). It is open as [pull request #51](https://github.com/dl1683/irys-stateful-swarms/pull/51) and **has not been accepted yet**.

```sh
./upstream/build.sh    # fetches Irys, applies the patch, builds it and runs its tests
```

## What it adds

| Tool | What it does |
|---|---|
| `bb_add_document_version` | Registers a new version of a document and re-checks every finding that cites the old one |
| `bb_stale_findings` | Lists the findings a new version affected, with both clauses, and the conclusions resting on them. Read-only |

A changed observation is superseded by one quoting the new clause. An unclear one is disputed, and so is every conclusion resting on either, so `bb_convergence` blocks until someone settles them. The 14 existing tools keep their names and inputs, and saved boards still open.

## Limits

- It is general, so it has none of StillCovered?'s insurance knowledge. A heavily rewritten clause is marked `review` instead of `changed`. Our sample co-payment clause is one example.
- It compares wording. A change of meaning that touches no number, negation or condition word can pass as `reworded`, so both clauses are always shown.
- A finding needs an exact quote in `evidence`. Without one it is sent for review.
- The bundled Claude Code plugin (`claude-plugin/server/index.mjs`) is a build output and is not rebuilt here.
