# StillCovered?

**Your parent's health policy was renewed. Which of last year's answers are now wrong?**

Give it last year's policy wording and this year's. It shows each answer that no longer holds, with the old clause, the new clause and what the change could cost, then lists what to ask the insurer.

It runs in the browser. Policy files are never uploaded, and the page's security policy blocks requests to any other site.

> This is not legal or insurance advice. It compares wording and can be wrong. Confirm every point with the insurer.

## Try it

**[Open StillCovered?](https://blop77.github.io/IRYS/)**. It starts with a labelled sample, and you can choose your own two PDFs.

To run it yourself you need Node 22.18 or later.

```sh
npm install
npm run dev        # the web page, opens on a labelled sample
node packages/core/src/cli.ts data/synthetic/parivar-care-2025.txt data/synthetic/parivar-care-2026.txt
```

The CLI also reads PDFs. `--save <folder>` writes an Irys blackboard you can open with `@iqidis/blackboard-mcp`.

## The gap in Irys

[Irys](https://github.com/dl1683/irys-stateful-swarms) gives AI agents a shared blackboard of findings. Add a policy and the finding "No co-payment", then add the new version of that policy with a 20% co-payment. In `@iqidis/blackboard-mcp` 0.2.4, `bb_convergence` still reports that the board has converged, and `bb_synthesis` still returns "No co-payment". `packages/core/test/irys.test.ts` reproduces this against the published server.

Irys already has a `superseded` status, but an agent has to name the outdated entries itself. StillCovered? does that step:

1. **Links versions.** The IRDAI product number (UIN) changes at every revision, so it also compares how many clauses the two documents share, in both directions.
2. **Re-checks every saved answer.** It finds each quoted clause in the new document, then compares amounts, durations, negations and conditions.
3. **Follows the consequences.** Changed answers are superseded, unclear ones are disputed, and every conclusion that relied on either is disputed too. Irys then stops reporting that it has converged.

There are no model calls. The same two files always give the same result.

### The same check inside Irys

[`upstream/`](upstream) adds this to Irys itself as two tools, `bb_add_document_version` and `bb_stale_findings`, so any agent can use it on contracts, filings or policies. It is written as a pull request and has not been submitted yet.

## Results

`npm run bench` takes real clauses from five published policy wordings and edits them in ways whose right answer is known. Three of the policies were never used for tuning:

| Held-out policies | Outdated answers caught | False alarms |
|---|---|---|
| **StillCovered?** | **1,062 of 1,066 (99.6%)** | 38 of 989 (3.8%) |
| Searching for the exact quote | 940 of 1,066 (88.2%) | 404 of 989 (40.8%) |
| Irys 0.2.4 on its own | 0 of 1,066 | 0 of 989 |

"Caught" means marked as changed or sent to a person to check. Full tables are in [bench/results.md](bench/results.md).

Read these numbers with care:

- The clauses are real, but **the edits are simulated**, and the same author wrote the edits and the matcher. Real revisions are messier.
- The first run on the held-out policies scored 98.5% caught and 4.1% false alarms. One fix followed, based only on misses in the tuning policies. Support for other currencies and units came later and added one false alarm.
- Clauses that appear twice in a policy are left out, because the right answer would be unclear.

### One real revision

On two published versions of Star Health's Senior Citizens Red Carpet policy (V.19 of 2024 and V.21 of 2025), it kept 9 of 13 saved answers, marked 1 as changed and sent 3 for checking:

- **Changed:** notice before the terms change went from three months to thirty days.
- **To check:** the health check-up benefit was rewritten; the line "No loading shall apply on renewals based on individual claims experience" is not in the new wording; the cataract limits are in a table that was laid out differently.

## Limits

- Tables are not compared. When a clause points to one, the result says so.
- It looks for 15 common subjects, so it can miss an answer you care about.
- Only co-payment and room rent get a rupee figure. When a clause has several rates or an unclear condition, it gives none.
- Scanned PDFs have no text to read and are refused.

## Layout

| Path | What it is |
|---|---|
| `packages/core` | Matching, version links, blackboard updates and the CLI |
| `apps/web` | The web page |
| `bench` | Benchmark, sources and results |
| `upstream` | The patch that adds document versions to Irys |
| `data/synthetic` | The made-up sample policies |

Insurers' PDFs are not in this repository. The benchmark downloads them and checks each file's hash.

## Credits

MIT licensed. Built on the state format of [irys-stateful-swarms](https://github.com/dl1683/irys-stateful-swarms) (MIT). Uses [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0) and the [Anek Latin](https://github.com/EkType/Anek) typeface (OFL). [blackboard-guard](https://github.com/LikhithReddy8/blackboard-guard) explored flagging entries that depend on tampered evidence; this project deals with documents that were legitimately replaced.
