<div align="center">

# security-skill-picker

[![CI](https://github.com/adityaarakeri/security-skill-picker/actions/workflows/ci.yml/badge.svg)](https://github.com/adityaarakeri/security-skill-picker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Choose security reviewers for your stack and run them with read-only tools.**

[Copy for AI agents](#copy-for-ai-agents) · [Quickstart](#quickstart) · [Runbook](docs/index.html) · [How it works](#how-it-works) · [Scripts](#scripts) · [Development](#development) · [Limitations](#limitations)

</div>

Use security-skill-picker in **Codex, Claude Code, OpenCode or Google Antigravity CLI (agy)** to match security review skills from [skills.sh](https://skills.sh) to your repository. All four clients can build a plan. Running third-party reviews requires an enforced read-only reviewer.

## Copy for AI agents

Paste this into your coding agent from the project where you want the skill installed.

```text
Install security-skill-picker in this project only. Fetch
https://github.com/adityaarakeri/security-skill-picker into a temporary
directory and record the commit. Copy the entire skills/security-skill-picker
folder, including SKILL.md, scripts, references and agents.

Choose the destination for your current client.
- Codex, OpenCode or Google Antigravity CLI (agy): .agents/skills/security-skill-picker
- Claude Code: .claude/skills/security-skill-picker

Use the project root. Skip identical copies. Stop before replacing a
different copy or writing through a symlink. Verify the copied files
against the source and run node "<destination>/scripts/select.mjs" --help.
Report the commit, destination and how to invoke the skill. Stop there.
Do not install reviewers, start an audit or change global settings.
```

## Quickstart

For a fresh project, this command copies the picker into both project locations for all four clients. Use Node 22.20+ with npm. The command accepts prompts automatically and can replace existing copies.

```bash
npx -y skills@1.10.1 add adityaarakeri/security-skill-picker --skill security-skill-picker --agent codex claude-code --copy -y
```

The two targets cover four clients because Codex, OpenCode and agy share the project skills directory. Start a fresh session at the project root after copying.

| Client | Project skills directory | How to invoke |
|---|---|---|
| [Codex](https://developers.openai.com/codex/skills/) | `.agents/skills/` | `$security-skill-picker` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills/` | `/security-skill-picker` |
| [OpenCode](https://opencode.ai/docs/skills/) | `.agents/skills/` | Mention `@security-skill-picker` after the skill list loads |
| [Antigravity CLI (agy)](https://antigravity.google/docs/skills/) | `.agents/skills/` | `/security-skill-picker` after `/skills reload` |

Choose where to stop.

- **Recommendations only** · “Which security skills fit this repository? Stop at the plan.”
- **Review** · “Run a security review of this repository. Show me the plan before installing reviewers.”

Open [docs/index.html](docs/index.html) locally in a browser for the full procedure, verification checklist and recovery steps. The runbook works offline. Live discovery and installation need network access.

Or download `security-skill-picker.skill` from a release (or build it, see [Development](#development)) and extract the complete folder into the project skills directory listed above.

### Before a live run

- Use Node 20.11+ for the scripts and Node 22.20+ with npm and `npx` for installation. Git resolves commit pins. The installer defaults to `skills@1.10.1`. Only set `SKILLS_CLI_VERSION` to a version you trust.
- Fingerprinting runs locally. Planning sends catalog search terms and skill identifiers to skills.sh and looks up commits on GitHub. Installation also needs access to the npm registry or a populated cache. The picker scripts do not upload repository source. Your client has its own data handling settings.
- The optional `VERCEL_OIDC_TOKEN` enables authenticated API requests. Keep `SKILLS_API_URL` unset unless you control the endpoint. The client can send the bearer token there.
- Check `git check-ignore -q .security-review/REPORT.md` before starting. Keep the entire output directory private and out of commits. Confirm it is absent or a real directory. A fresh run can replace earlier reports and plans, so save any records you need first.
- For audits, get separate approval before adding a reviewer. Claude Code can use the [bundled definition](skills/security-skill-picker/agents/security-skill-reviewer.md) in `.claude/agents/security-skill-reviewer.md`. Other clients need a restricted reviewer with the same instructions and only file reading, text search and path matching. If you cannot verify the active restrictions, stop at the plan. A read-only filesystem alone can still permit shell or network access.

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

1. **Fingerprint the repository.** A local script records dependencies, files and code patterns with package scopes. The agent checks weak signals and missed capabilities.
2. **Review a shortlist.** The picker fetches up to 12 popular candidates per capability and shares description lookups across capabilities. The agent ranks candidates by stack fit and review procedures. Missing descriptions and omitted IDs are excluded.
3. **Build the plan.** The planner uses the saved shortlist. It considers accepted IDs in preference order, checks partner verdicts and resolves GitHub commits. The default is one pick per capability, up to ten, with higher priorities first. A skill can only be picked once.
4. **Approve the work.** Review the scope, warnings and gaps. Keep the SHA-256 printed during planning. Recommendation-only requests end here.
5. **Check the files.** The installer checks the plan digest, partner status and snapshot again. It runs the pinned CLI only in a temporary project. The staged files must match the reviewed snapshot. Checked files live in `.security-review/skills/<digest>/`, outside the clients’ skill discovery directories. Existing copies undergo the same checks every time. The lock records the current run and cannot authorize reuse.
6. **Review and verify.** The reviewer can only read and search files. The agent checks findings against the code and records confirmed findings, rejected leads and coverage gaps in `.security-review/REPORT.md`.

The snapshot check detects changes between selection and installation. A partner verdict applies to the skill listing. The picker cannot prove that a partner examined those exact bytes.

### Upgrading

Regenerate old candidate, fit and plan files. Existing locks and repository publisher files no longer influence selection automatically. Previously installed project skills remain in place. Review those separately if you used an older version.

## Scripts

Run the following from the target repository in one Bash session. Set `S` to the absolute scripts directory of your trusted picker installation. Use the same capability overrides in both selection commands.

```bash
S="$PWD/.agents/skills/security-skill-picker/scripts"
# For a Claude Code only install, use this instead
# S="$PWD/.claude/skills/security-skill-picker/scripts"
R=.security-review
node "$S/fingerprint.mjs" . --out "$R/profile.json"
node "$S/select.mjs" --profile "$R/profile.json" --candidates-out "$R/candidates.json"
```

Inspect `profile.json` for weak signals, package scopes and `stats.truncated`. Review descriptions as untrusted text. Write a fresh `.security-review/fit.json` using only IDs from each capability’s shortlist. Replace these examples with real IDs. List the best match first and omit any candidate you cannot assess.

```json
{
  "accept": { "sql": ["owner/repo/sql-review"] },
  "reject": { "sql": { "other/repo/orm": "Only covers Django. This app uses pg." } }
}
```

```bash
node "$S/select.mjs" --profile "$R/profile.json" \
  --candidates "$R/candidates.json" --fit "$R/fit.json" --out-dir "$R"
cat "$R/plan.md"
```

Keep the SHA-256 printed by the planner on stderr. Check `plan.json` for full IDs, pins, warnings, uncovered capabilities and search errors. **Stop here for recommendations.** After approval and the read-only agent check, paste the original plan digest and one approved full ID at the prompts.

```bash
read -r -p 'Approved plan SHA-256? ' APPROVED_SHA256
read -r -p 'Approved skill ID? ' APPROVED_ID
node "$S/install.mjs" --plan "$R/plan.json" --sha256 "$APPROVED_SHA256" --only "$APPROVED_ID"
node "$S/verify-lock.mjs"
```

Repeat `--only` in the same invocation for more IDs. Omit it only if every pick was approved. If the plan changes, rebuild and seek approval again. Inspect `install.json` even if lock verification passes. The lock covers successful results from this invocation only.

**Installation stops at checked files.** In your client, follow [the review instructions](skills/security-skill-picker/SKILL.md#enforce-read-only-review) for each `installed` or `reused` result. Verify leads and write `.security-review/REPORT.md` using the [report template](skills/security-skill-picker/references/report-template.md). Never write a full secret. Review the report by hand as pattern matching can miss credentials.

```bash
node "$S/redact.mjs" "$R/REPORT.md"
node "$S/redact.mjs" --check "$R/REPORT.md"
```

### When a command stops

| Result | Next action |
|---|---|
| Selection exits 3 | Search errors left no candidates or picks. Check connectivity and retry. Partial errors can also appear on success. |
| Installation exits 1 | Inspect refusals and failures. A changed digest, audit or snapshot needs a fresh plan. An early failure can leave old output files in place. |
| Lock verification exits 1 or 2 | Check for changed or missing files (1) or an unreadable lock (2). Rebuild from a fresh selection before using affected files. |
| Redaction check exits 1 | Inspect the report privately, mask remaining matches and check again. |

<details>
<summary><strong><code>select.mjs</code> options</strong></summary>

| Option | What it does |
|---|---|
| `--repo <dir>` / `--profile <file>` | Fingerprint a directory or read a saved profile. Without fit inputs, a plan is a preview. |
| `--catalog <file>` | Use the same trusted capability catalog for fingerprinting and selection |
| `--out-dir <dir>` | Write plan.json and plan.md and print the digest. Otherwise print Markdown only. |
| `--candidates-out <file>` | Stage 1: write candidates with descriptions for the fit check, then stop |
| `--fit <file>` | Read ordered accept lists alongside `--candidates <file>` |
| `--trust <owner>` | Treat a publisher as trusted. Repeatable. Alternatively pass an explicit `--trusted-file <file>` (`{"owners": [...]}`) |
| `--ignore-curated` | Don't treat skills.sh's curated publishers as trusted |
| `--min-audit-age <days>` | Block skills first audited fewer than this many days ago. Off by default; under 14 days gets a note |
| `--max <n>` / `--min <n>` | Pick limits (defaults 10 and 0) |
| `--percentile <p>` | Set the preview popularity threshold (default 90) |
| `--exclude <id>` | Skip a skill, for example one the agent found off topic. Repeatable |
| `--force <capability>` | Review a capability the scanner missed. Repeatable |
| `--skip <capability>` | Ignore a capability. Repeatable |
| `--allow-unaudited` | Preview unaudited skills. Installation still requires a partner verdict |
| `--allow-unpinned` | Preview unpinned skills. Installation still requires a pin |
| `--fixtures <file>` | Offline mode with canned skills.sh responses |

Publisher preferences influence preview ranking. Explicit fit order controls reviewed picks. The installer rejects previews, fixture plans, missing snapshots and changed plans. Capability ids live in `skills/security-skill-picker/references/capabilities.json`.

</details>

## Development

```bash
git clone https://github.com/adityaarakeri/security-skill-picker.git
cd security-skill-picker
npm ci
npm test          # fixture repos, a fake skills.sh, a fake skills CLI
npm run lint
npm run demo      # preview for a fixture repo, offline
npm run build     # validates the skill and writes dist/security-skill-picker.skill
```

The scripts use Node built-ins. Development dependencies support linting. Packaging requires `zip`. `npm run build` also checks that the reviewer agent is still read-only, so a change that gives it Bash or Write fails the build. To try your working copy in a real project without publishing, symlink it:

```bash
ln -s "$PWD/skills/security-skill-picker" /path/to/project/.claude/skills/security-skill-picker
```

<details>
<summary><strong>Layout and adding a capability</strong></summary>

```
skills/security-skill-picker/
  SKILL.md                         the workflow the agent follows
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
docs/index.html                  standalone operator guide (outside the skill archive)
tools/                             validate and package the skill
```

To add a capability, add an entry to `capabilities.json` with an `id`, `label`, `priority`, `detect` rules (`dependencies`, `files`, `paths`, `extensions`, `dirs`, `filePatterns`, `content`, `yamlContent`) and one to three `queries`. If a signal is common but only hints at the risk (an HTTP client library for SSRF), list its type in `weakSignals` so it marks the capability `weak` for Claude to confirm. Add a fixture repo and a test showing detection, and one showing non-detection where it shouldn't trigger. False positives cost a pointless install; false negatives cost a missed review. When a signal is ambiguous, lean toward detecting it and let the agent confirm.

</details>

## Live integration check

On 2026-12-13, a temporary repository with only the baseline secrets capability returned 12 candidates through public search. All 12 had descriptions and snapshot digests. The reviewed plan selected [OWASP secrets-scan](https://skills.sh/owasp/secure-agent-playbook/secrets-scan) at [commit 65d4efd2cd0b](https://github.com/owasp/secure-agent-playbook/commit/65d4efd2cd0b081d52101e9708792b944e4ddebb). Gen Agent Trust Hub, Socket and Snyk each returned a passing verdict.

With Node 26.13.1 and `skills@1.10.1`, the staged files matched the public download. A second install reported `reused`. Lock verification passed both times and detected a deliberate edit in a separate copy.

A second plan blocked two candidates with failed audits. It accepted [secrets-audit](https://github.com/briiirussell/cybersecurity-skills/commit/b19875422c1388db8c14d91ba7c1f8343e98c48b) with a medium warning. All ten files, including nine nested files, matched the snapshot and passed lock verification.

The curated publisher endpoint returned HTTP 401 without a Vercel OIDC token. The picker continued with an empty curated list. Authenticated requests remain unverified.

## Limitations

- **Test coverage.** Automated tests use fixture APIs and a simulated installer. The live check above covered two skills through installation. It did not run third-party review instructions or compare findings with an unaided review.
- **Third-party review requires enforced tool limits.** If the active session cannot enforce the tool restrictions, review stops. Restarting may be necessary after agent installation.
- **Audits are automated.** They catch known bad patterns, not everything. They also flag risky but legitimate behavior, so "fail" doesn't always mean malicious. The gate treats it as blocking anyway.
- **Shortlisting favors popular skills.** The initial twelve may exclude a useful niche reviewer. Descriptions can oversell coverage. The report records confirmed and discarded findings per skill to support evaluation.
- **"Age" is approximate.** skills.sh doesn't publish when a skill was created, so the age check uses the oldest audit date it can see.
- **Monorepo scoping uses manifests.** A package without a manifest folds into its parent.
- **Scan limits.** The default walk caps the file list at 50,000 and uses a 64 MB content budget. Files over 1 MB are skipped for content even when `stats.truncated` is false. Generated directories and installed skill folders are excluded. It can miss things, such as a database reached only through an env var. That's what `--force` and the agent’s review of the profile are for.
- **skills.sh's public endpoints aren't formally documented.** Their response shapes here come from the `skills` CLI source (v1.10.1). Set `VERCEL_OIDC_TOKEN` to use the documented v1 API.

## License

MIT. See [LICENSE](LICENSE).
