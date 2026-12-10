# security-skill-picker

A Claude Code skill that figures out which security review skills your repo actually needs, installs them from [skills.sh](https://skills.sh) safely, and runs a read-only review with them.

Search skills.sh for "security" and you get hundreds of results. Most won't apply to your repo. If there's no database, a SQL injection skill is wasted context and wasted time. And every skill you install is someone else's instructions running with your agent's permissions. This skill looks at the repo first, brings in only what fits, and treats every skill it brings in as untrusted.

## How it works

Think of a hospital. You don't see every specialist in the building. A nurse checks you over first, then sends you to cardiology because your heart rate is off and skips dermatology because your skin is fine. This skill is that nurse. It also checks each specialist's credentials at the door, and only lets them read your chart, not touch you.

1. **Fingerprint.** A plain Node script walks the repo and records what's there: dependencies from manifests (npm, Python, Go, Rust, Ruby, PHP, Java, .NET, Elixir, Swift and Dart), telling files and paths (`Dockerfile`, `*.tf`, `*.c`, `.github/workflows`, `.claude/settings.json`), and a few code patterns (raw SQL strings, `child_process`, `unsafe` blocks, webhook signature checks). No model is involved, so the result is the same every run, and every finding has evidence such as `pg (package.json)` or `src/db.js:4`. In a monorepo, each finding is tied to the package it lives in.
2. **Search.** For each capability the repo has (27 in the catalog, including SQL, auth, APIs, SSRF, GraphQL, payments and webhooks, LLM agents and MCP, agent config, memory-unsafe code, Electron, IaC, CI/CD and containers), it searches skills.sh with a few targeted queries. A capability that already has a verified skill from an earlier run reuses it and skips the search.
3. **Judge fit, then rank.** Claude reads the most installed candidates' descriptions and rejects the ones that don't fit this stack. Then, among the skills that fit, it keeps the top 10% by install count. Skills from publishers you trust (and skills.sh's curated first-party publishers) also make the cut from the top 25%, and go first.
4. **Trust gate.** skills.sh has three partners (Gen, Socket and Snyk) audit published skills. A skill is only picked if none of them failed it, at least one has audited it, and it lives in a GitHub repo that can be pinned to an exact commit.
5. **Spot-check.** For any pick whose description was missing or vague, Claude reads its full listing before asking you.
6. **You approve.** You see the plan, with evidence, pinned commits, blocked skills and the reasons, before anything is installed.
7. **Verified install.** Each skill is first installed into a throwaway folder at the pinned commit. Its files are compared, one by one, with the copy skills.sh holds, which is the copy that was audited. Only if they match does it go into your repo. The result is written to a lock file, so later runs can tell if an installed skill was changed.
8. **Read-only review.** Each skill is applied by a subagent that can only read and search files: no shell, no network, no writes. If a skill wants a scanner run, the subagent lists the command and you decide.
9. **Verify and report.** Claude tries to disprove every finding, writes `.security-review/REPORT.md`, and masks any secret values in it.

### Why judge fit before ranking?

Imagine hiring by follower count. If you shortlist the ten most followed people first and only then check who has the right skills, you may end up with nobody qualified, because the qualified ones never made the shortlist. Checking qualifications first and then ranking by popularity gets you the best of the qualified. The same goes for skills: one hugely popular but off-topic skill would otherwise set the cut line so high that the relevant ones fall below it.

### The "top 10%" rule

A percentile is a cut line. The 90th percentile of install counts is the number that 90% of the results fall at or below, so keeping everything at or above it keeps roughly the top tenth.

It's computed per capability, not across all security skills. Otherwise one hugely popular general skill would push every niche but relevant one off the list. Concretely:

- It's computed after off-topic skills are removed.
- It uses the nearest-rank method. With fewer than 10 results, that means the single most installed skill.
- Trusted publishers are let in from the top 25% and sorted first, since an install count can be gamed but a publisher's identity is harder to fake.
- It picks one skill per capability, most important capability first. Secrets, dependencies, auth, LLM/agents, SQL, APIs, native code and agent config rank highest.
- It aims for 5 to 10 skills total. Past 10, lower priority capabilities are listed as not covered. Under 5, it adds runner-ups from the top 10% of the most important capabilities.
- If one skill would win two capabilities, the higher priority capability gets it and the other takes its next best.
- Forks that skills.sh marks as duplicates are ignored.

### Why pin and compare files?

An audit describes one version of a skill. A plain `npx skills add owner/repo` installs whatever the repo holds right now, which might have changed since the audit. Pinning to a commit fixes the version, and comparing files with the skills.sh snapshot proves that version is the one the partners looked at. It's like checking that the sealed medicine in your hand has the same batch number as the one that passed inspection.

The file comparison is done file by file, so it doesn't depend on how skills.sh computes its own hash. The digest in the lock file uses the same algorithm as the `skills` CLI's own hash (checked against a real install), so the two can be compared.

## Install the skill

From a Claude Code project:

```bash
npx skills add adityaarakeri/security-skill-picker --skill security-skill-picker --agent claude-code
```

Or download `security-skill-picker.skill` from a release (or build it, see below) and unzip it into `.claude/skills/` (this project) or `~/.claude/skills/` (every project).

Then ask Claude something like "run a security review of this repo".

### Requirements

- Node 20.11 or later for the scripts. The `skills` CLI they call (pinned to 1.10.1, override with `SKILLS_CLI_VERSION`) needs Node 22.20 or later.
- `git`, to resolve the commit each skill is pinned to.
- Network access to `skills.sh` and GitHub.
- Optional: `VERCEL_OIDC_TOKEN`. With it, the skill uses the documented skills.sh v1 search and detail APIs. Without it, it uses the same public endpoints the `skills` CLI itself uses.

## Use the scripts directly

You don't need Claude to see what it would pick:

```bash
S=skills/security-skill-picker/scripts

node $S/fingerprint.mjs /path/to/repo --out .security-review/profile.json   # what's in the repo
node $S/select.mjs --profile .security-review/profile.json --candidates-out .security-review/candidates.json
# read candidates.json, write {"reject": {"<skill id>": "reason"}} to .security-review/fit.json
node $S/select.mjs --profile .security-review/profile.json --fit .security-review/fit.json --out-dir .security-review
cat .security-review/plan.md

node $S/install.mjs --plan .security-review/plan.json    # staged, verified install
node $S/verify-lock.mjs                                  # have installed skills changed?
node $S/redact.mjs .security-review/REPORT.md            # mask secrets in a report
```

`select.mjs` options:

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

`install.mjs` takes `--only <id>` (repeatable) to install a subset, plus `--allow-unverified` and `--allow-unpinned`, both off by default.

Capability ids live in `skills/security-skill-picker/references/capabilities.json`.

## Local development

```bash
git clone https://github.com/adityaarakeri/security-skill-picker.git
cd security-skill-picker
npm install
npm test          # fixture repos, a fake skills.sh, a fake skills CLI
npm run lint
npm run demo      # full plan for a fixture repo, offline
npm run build     # validates the skill and writes dist/security-skill-picker.skill
```

The scripts have no runtime dependencies. ESLint is the only dev dependency. `npm run build` also checks that the reviewer agent is still read-only, so a change that gives it Bash or Write fails the build.

To try your working copy in a real project without publishing, symlink it:

```bash
ln -s "$PWD/skills/security-skill-picker" /path/to/project/.claude/skills/security-skill-picker
```

### Layout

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

### Adding a capability

Add an entry to `capabilities.json` with an `id`, `label`, `priority`, `detect` rules (`dependencies`, `files`, `paths`, `extensions`, `dirs`, `filePatterns`, `content`, `yamlContent`) and one to three `queries`. If a signal is common but only hints at the risk (an HTTP client library for SSRF), list its type in `weakSignals` so it marks the capability `weak` for Claude to confirm. Add a fixture repo and a test that shows it's detected, and one that shows it isn't detected where it shouldn't be. False positives cost a pointless install. False negatives cost a missed review. So when a signal is ambiguous, lean toward detecting it and let Claude confirm.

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

MIT
