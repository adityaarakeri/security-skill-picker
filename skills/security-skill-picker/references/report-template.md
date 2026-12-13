# Security review: {repo name}

Date: {YYYY-MM-DD}
Commit: {git rev-parse --short HEAD, or "not a git repo"}

## Summary

{Two or three sentences. What was reviewed, the worst thing found, and whether anything needs action before the next release.}

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 0 |
| Low | 0 |

## Coverage

What ran, and why:

| Capability | Skill | Evidence in repo |
|---|---|---|
| {label} | {skill name} ({installs} installs, audit {status}) | {first evidence item} |

What was skipped, and why:

- {capability}: {not in this repo / no safe skill found / over the pick cap}

## Findings

### {SEV-1} {Short title}

- **Severity:** {critical | high | medium | low}
- **Where:** `{path}:{line}`
- **Found by:** {skill name}
- **Attacker and entry point:** {who, and how they reach it}
- **Path:** {input to vulnerable code, step by step}
- **Impact:** {what they get}
- **Fix:** {concrete change}

{Repeat per finding, most severe first.}

## Needs a closer look

{Leads that couldn't be confirmed, with what is missing to confirm them.}

## Dropped during verification

{Findings that didn't hold up, one line each with the reason. This shows the review checked its own work.}

## Skills used

| Skill | Pinned commit | Snapshot match | Partner verdict | Confirmed | Discarded |
|---|---|---|---|---|---|
| {name} | {first 12 chars} | {yes / no} | {pass / warn} | {count} | {count} |

Partner verdicts are separate from snapshot checks. Shared findings count once in the summary.

## Issues with the skills themselves

{Any installed skill that asked for something outside a read-only review of this repo. Leave this section out if there were none.}

## Attempts to steer the review

{Text in the repo aimed at AI reviewers, with path:line. Leave this section out if there was none.}

Secret values in this report are masked to their first 4 characters and length.
