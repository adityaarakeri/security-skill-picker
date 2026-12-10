<div align="center">

# security-skill-picker

[![CI](https://github.com/adityaarakeri/security-skill-picker/actions/workflows/ci.yml/badge.svg)](https://github.com/adityaarakeri/security-skill-picker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Fingerprint a repo, install only fitting audited security skills, review read-only.**

[Quickstart](#quickstart) · [How it works](#how-it-works) · [Scripts](#scripts) · [Development](#development) · [Limitations](#limitations)

</div>

Search [skills.sh](https://skills.sh) for "security" and you get hundreds of results, most irrelevant to your stack, and every one is someone else's instructions running with your agent's permissions. This Claude Code skill scans the repo first, installs only audited skills that fit what is actually there, verifies them against the audited copy, and reviews read-only. A repo with no SQL never gets a SQL injection skill.

## Quickstart

```bash
npx skills add adityaarakeri/security-skill-picker --skill security-skill-picker --agent claude-code
```

Then ask Claude: *"run a security review of this repo."*

Or download `security-skill-picker.skill` from a release (or build it, see [Development](#development)) and unzip it into `.claude/skills/` (this project) or `~/.claude/skills/` (every project).

> [!NOTE]
> Node 20.11+ for the scripts; the `skills` CLI they call (pinned to 1.10.1, override with `SKILLS_CLI_VERSION`) needs Node 22.20+. Also needs `git` and network access to skills.sh and GitHub. Optional: `VERCEL_OIDC_TOKEN` selects the documented skills.sh v1 search and detail APIs; without it the skill uses the public endpoints the `skills` CLI itself uses.

Output of the offline demo (fixture repo and canned skills.sh data, abridged):

```console
$ npm run demo
## Skills (7)
  Secrets and credentials  ...  pinned d65adc65fe56  5K  pass (LOW)  baseline
  Authentication and authorization  owasp-review  90K  pass (NONE)
    dependency: jsonwebtoken (package.json)
  SQL databases  db-guard  60K  warn (MEDIUM), pinned 111111111111
    dependency: pg (package.json) · content: src/db.js:4
## Blocked by the trust gate
  failed a partner security audit · no partner audit yet · cannot be pinned to a commit
```

## How it works

Think triage nurse: check the patient first, send them only to the specialists that apply, and check each specialist's credentials at the door.

1. **Fingerprint.** A plain Node script walks the repo and records what is there: dependencies from manifests (npm, Python, Go, Rust, Ruby, PHP, Java, .NET, Elixir, Swift, Dart), telling files and paths (`Dockerfile`, `*.tf`, `*.c`, `.github/workflows`, `.claude/settings.json`), and a few code patterns (raw SQL strings, `child_process`, `unsafe` blocks, webhook signature checks). No model is involved, so results are identical every run, and every finding carries evidence such as `pg (package.json)` or `src/db.js:4`. In a monorepo each finding is tied to its package.
2. **Search.** For each capability the repo has (27 in the catalog: SQL, auth, APIs, SSRF, GraphQL, payments and webhooks, LLM agents and MCP, agent config, memory-unsafe code, Electron, IaC, CI/CD, containers, and more), search skills.sh with a few targeted queries. A capability with a verified skill from an earlier run reuses it and skips the search.
3. **Judge fit, then rank.** Claude reads the most installed candidates' descriptions and rejects those that do not fit this stack. Among the survivors, keep the top 10% by install count. Skills from your trusted publishers (and skills.sh's curated first-party publishers) also make the cut from the top 25% and go first.
4. **Trust gate.** skills.sh's three partners (Gen, Socket, Snyk) audit published skills. A pick passes only if no partner failed it, at least one audited it, and it lives in a GitHub repo that can be pinned to an exact commit.
5. **Spot-check.** Any pick with a missing or vague description gets its full listing read before you are asked.
6. **You approve.** You see the plan with evidence, pinned commits, blocked skills and reasons, before anything is installed.
7. **Verified install.** Each skill is installed into a throwaway folder at the pinned commit and compared, file by file, with the skills.sh snapshot that was audited. Only a match goes into your repo, recorded in a lock file so later runs can detect changes.
8. **Read-only review.** Each skill is applied by a subagent that can only read and search files: no shell, no network, no writes. If a skill wants a scanner run, the subagent lists the command and you decide.
9. **Verify and report.** Claude tries to disprove every finding, writes `.security-review/REPORT.md`, and masks secret values in it.

<details>
<summary><strong>Why fit before ranking, and why pin and compare files?</strong></summary>

Ranking first and checking fit second is hiring by follower count: one hugely popular off-topic skill sets the cut line so high that qualified niche skills fall below it. So the top 10% (90th percentile, nearest-rank, computed per capability after fit rejection; with fewer than 10 results that is the single most installed skill) is computed only among skills that fit. Trusted publishers enter from the top 25% and sort first, because an install count can be gamed but a publisher identity is harder to fake. Picks take one skill per capability, most important first (secrets, dependencies, auth, LLM/agents, SQL, APIs, native code, agent config rank highest), aiming for 5 to 10 skills total: past 10, lower priorities are listed as not covered; under 5, runner-ups top up the most important capabilities; a skill that would win two capabilities goes to the higher priority one. Forks skills.sh marks as duplicates are ignored.

Pinning fixes the exact version an audit describes, where a plain `npx skills add owner/repo` installs whatever the repo holds today. Comparing files against the skills.sh snapshot proves that version is the one the partners looked at, like checking the batch number on sealed medicine. The comparison is file by file (independent of how skills.sh hashes), and the lock-file digest uses the same algorithm as the `skills` CLI's own hash, checked against a real install.

</details>

## Scripts

You don't need Claude to see what it would pick:

```bash
S=skills/security-skill-picker/scripts

node $S/fingerprint.mjs /path/to/repo --out .security-review/profile.json
node $S/select.mjs --profile .security-review/profile.json --candidates-out .security-review/candidates.json
# read candidates.json, write {"reject": {"<skill id>": "reason"}} to .security-review/fit.json
node $S/select.mjs --profile .security-review/profile.json --fit .security-review/fit.json --out-dir .security-review
cat .security-review/plan.md

node $S/install.mjs --plan .security-review/plan.json
node $S/verify-lock.mjs
node $S/redact.mjs .security-review/REPORT.md
```

<details>
<summary><strong><code>select.mjs</code> options</strong></summary>

| Option | What it does |
|---|---|
| `--repo <dir>` | Fingerprint and plan in one step |
| `--candidates-out <file>` | Stage 1: write candidates with descriptions for the fit check, then stop |
| `--fit <file>` | Stage 2: drop the skills listed in `{"reject": {...}}` before ranking |
| `--trust <owner>` | Treat a publisher as trusted. Repeatable. Also read from `.security-review/trusted-publishers.json` (`{"owners": [...]}`) |
| `--ignore-curated` | Don't treat skills.sh's curated publishers as trusted |
| `--min-audit-age <days>` | Block skills first audited fewer than this many days ago. Off by default; under 14 days gets a note |
| `--refresh` | Ignore `skills.lock.json` and pick everything again |
| `--max <n>` / `--min <n>` | Pick limits (defaults 10 and 5) |
| `--percentile <p>` | Change the cut (default 90) |
| `--exclude <id>` | Skip a skill, for example one Claude found off topic. Repeatable |
| `--force <capability>` | Review a capability the scanner missed. Repeatable |
| `--skip <capability>` | Ignore a capability. Repeatable |
| `--allow-unaudited` | Let unaudited skills through. Off by default |
| `--allow-unpinned` | Don't require a commit pin. Off by default |
| `--fixtures <file>` | Offline mode with canned skills.sh responses |

`install.mjs` takes `--only <id>` (repeatable) to install a subset, plus `--allow-unverified` and `--allow-unpinned`, both off by default. Capability ids live in `skills/security-skill-picker/references/capabilities.json`.

</details>

## Development

```bash
git clone https://github.com/adityaarakeri/security-skill-picker.git
cd security-skill-picker
npm install
npm test          # fixture repos, a fake skills.sh, a fake skills CLI
npm run lint
npm run demo      # full plan for a fixture repo, offline
npm run build     # validates the skill and writes dist/security-skill-picker.skill
```

The scripts have no runtime dependencies; ESLint is the only dev dependency. `npm run build` also checks that the reviewer agent is still read-only, so a change that gives it Bash or Write fails the build. To try your working copy in a real project without publishing, symlink it:

```bash
ln -s "$PWD/skills/security-skill-picker" /path/to/project/.claude/skills/security-skill-picker
```

<details>
<summary><strong>Layout and adding a capability</strong></summary>

```
skills/security-skill-picker/
  SKILL.md                         the workflow Claude follows
  agents/security-skill-reviewer.md  read-only subagent that applies each skill
  references/capabilities.json     what to detect and what to search for
  references/report-template.md
  scripts/fingerprint.mjs          repo scan
  scripts/select.mjs               ranking, trust gate, pinning
  scripts/install.mjs              staged, verified install and lock file
  scripts/verify-lock.mjs          detect changed skills
  scripts/redact.mjs               mask secrets in output
  scripts/lib/                     the code behind those scripts
test/
  fixtures/repos/                  small fake repos (Node + Postgres, Python without SQL,
                                   Terraform only, LLM agent with hooks, C + unsafe Rust,
                                   a .NET + Next.js + Electron monorepo)
  fixtures/skills-sh.json          invented search, audit and snapshot data
tools/                             validate and package the skill
```

To add a capability, add an entry to `capabilities.json` with an `id`, `label`, `priority`, `detect` rules (`dependencies`, `files`, `paths`, `extensions`, `dirs`, `filePatterns`, `content`, `yamlContent`) and one to three `queries`. If a signal is common but only hints at the risk (an HTTP client library for SSRF), list its type in `weakSignals` so it marks the capability `weak` for Claude to confirm. Add a fixture repo and a test showing detection, and one showing non-detection where it shouldn't trigger. False positives cost a pointless install; false negatives cost a missed review. When a signal is ambiguous, lean toward detecting it and let Claude confirm.

</details>

## Limitations

- **The snapshot comparison hasn't run against the live site yet.** It was built and tested against the `skills` CLI's source and offline fixtures, and the pinned install was tested end to end with the real CLI. Network limits blocked the skills.sh API itself. If the snapshot can't be fetched, the install is refused, so a failure here makes the tool stricter, not looser.
- **The read-only limit needs a fresh session.** Claude Code usually loads new agent files when a session starts. In the first session, the skill says so and falls back to a general subagent told to use only read tools, which is an instruction, not an enforced limit.
- **Audits are automated.** They catch known bad patterns, not everything. They also flag risky but legitimate behavior, so "fail" doesn't always mean malicious. The gate treats it as blocking anyway.
- **Install count measures popularity, not quality**, and it can be gamed. The fit check, trusted publishers and the trust gate help. Tracking which skills actually find real issues would be a better ranking signal.
- **The fit check reads short descriptions.** Some skills have none, and a description can oversell. Claude spot-checks unclear picks before approval, and reads each skill in full at review time.
- **"Age" is approximate.** skills.sh doesn't publish when a skill was created, so the age check uses the oldest audit date it can see.
- **Monorepo scoping uses manifests.** A package without a manifest folds into its parent.
- **The scanner reads manifests and a handful of patterns.** It can miss things, such as a database reached only through an env var. That's what `--force` and Claude's review of the profile are for.
- **skills.sh's public endpoints aren't formally documented.** Their response shapes here come from the `skills` CLI source (v1.10.1). Set `VERCEL_OIDC_TOKEN` to use the documented v1 API.

## License

MIT — see [LICENSE](LICENSE).
