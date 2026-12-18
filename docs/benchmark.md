# Offline benchmark

Run `npm run benchmark` at the repository root with Node 20.11 or later. The benchmark uses local fixtures and creates temporary files for the duration of the run. No credentials or package installation are needed.

## Sample run

The corpus contains six existing repository fixtures and sixteen small synthetic projects. Together they exercise all 27 catalog capabilities. The labels include the default secrets review for every project and count weak signals as review leads.

| Metric | Result |
| --- | ---: |
| Detection precision | 70 of 71 detections (98.59%) |
| Detection recall | 70 of 70 expected signals (100%) |
| False positive rate | 1 of 524 absent signals (0.19%) |
| Recommended picks matching the expected area | 70 of 71 (98.59%) |
| Expected areas without a matching pick | 0 |
| Candidates blocked by the trust gate | 33 |

One run on macOS arm64 with Node 26.15.1 took 0.27 ms at the median and 1.66 ms at the 95th percentile per project. Timing covers fingerprinting and planning with a preloaded fixture client. It excludes setup, network latency, agent decisions and review execution. Expect variation on repeated runs.

## What changed

The initial run missed Python standard-library calls to `sqlite3.connect` and `HTTPServer`. The catalog now recognizes both. The table reports the rerun on the same fixtures after tuning, so it is an in-sample result.

- A JavaScript comment mentioned `child_process`. The picker suggested a command execution review.

## Interpreting the scores

[The benchmark source](../tools/benchmark.mjs) lists expected capabilities for every project. Each project contributes one positive or negative observation per catalog capability. The counts above pool observations across projects. The per-project output lists uncovered expected areas and unexpected detections.

The planner uses [invented marketplace records](../test/fixtures/skills-sh.json), the default ranking without agent fit decisions and a fixed audit clock of 2026-12-09 UTC. A pick earns credit when its assigned capability is expected and its fixture ID belongs to that area. The benchmark maps generalist and exceptional IDs separately. Blocked IDs count once per project and can repeat across projects.

Use this as a regression check. The small projects, repeated secrets baseline and synthetic IDs limit what the percentages mean. They cannot predict real-world reviewer quality, live search relevance, or vulnerability detection rates.
