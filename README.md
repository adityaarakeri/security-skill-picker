<div align="center">

# security-skill-picker

[![CI](https://github.com/adityaarakeri/security-skill-picker/actions/workflows/ci.yml/badge.svg)](https://github.com/adityaarakeri/security-skill-picker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[![skills.sh installs](https://skills.sh/b/adityaarakeri/security-skill-picker)](https://skills.sh/adityaarakeri/security-skill-picker)

**Find security skills that match your codebase.**

[Quickstart](#quickstart) · [30-second demo](docs/demo.mp4) · [How it works](#how-it-works) · [Runbook](docs/index.html) · [Scripts](#scripts) · [Development](#development) · [Limitations](#limitations)

</div>

The picker checks for 27 security capabilities locally, searches [skills.sh](https://skills.sh) and explains each recommendation. You can see which candidates failed audit or commit checks before deciding whether to use any reviewer.

In the [offline demo](#development), the Node API uses PostgreSQL. Here’s how the picker handles two SQL candidates from the simulated catalog.

| Candidate | Installs | Decision |
|---|---:|---|
| `sqli-scanner` | 80K | Blocked because it failed a partner audit |
| `db-guard` | 60K | Shortlisted with a medium-risk warning. Evidence includes `pg` and `src/db.js:4` |

## Quickstart

From your project root, use Node 22.20+ with npm to install the picker. Select your agent and project scope when prompted. Check the destination before confirming.

```bash
npx skills add adityaarakeri/security-skill-picker
```

Start a fresh session in the same project and ask your agent the following.

> Which security skills fit this repository? Show the evidence and coverage gaps. Stop at the plan.

Planning needs Node 20.11+ and Git. Live discovery sends catalog queries and skill IDs to external services. The picker keeps repository source local during discovery. [Check output privacy before running](#before-a-live-run).

<details>
<summary>Alternative installation methods</summary>

## Copy for AI agents

Paste this into your coding agent from the project where you want the skill installed.

```text
Install security-skill-picker in this project only. Fetch
https://github.com/adityaarakeri/security-skill-picker into a temporary
directory and record the commit. Copy the entire skills/security-skill-picker
folder, including SKILL.md, scripts and references.

Choose the destination for your current client.
- Codex, OpenCode or Google Antigravity CLI (agy): .agents/skills/security-skill-picker
- Claude Code: .claude/skills/security-skill-picker

Use the project root. Skip identical copies. Stop before replacing a
different copy or writing through a symlink. Verify the copied files
against the source and run node "<destination>/scripts/select.mjs" --help.
Report the commit, destination and how to invoke the skill. Stop there.
Do not install reviewers, start an audit or change global settings.
```

### Install for all four clients

For a fresh project, this command copies the picker into both project locations for all four clients. Use Node 22.20+ with npm. The command accepts prompts automatically and can replace existing copies.

```bash
npx -y skills@1.10.1 add adityaarakeri/security-skill-picker --skill security-skill-picker --agent codex claude-code --copy -y
```

The two targets cover four clients because Codex, OpenCode and agy share the project skills directory. Start a fresh session at the project root after copying.

</details>

### Invoke the picker

| Client | Project skills directory | How to invoke |
|---|---|---|
| [Codex](https://developers.openai.com/codex/skills/) | `.agents/skills/` | `$security-skill-picker` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills/` | `/security-skill-picker` |
| [OpenCode](https://opencode.ai/docs/skills/) | `.agents/skills/` | Mention `@security-skill-picker` after the skill list loads |
| [Antigravity CLI (agy)](https://antigravity.google/docs/skills/) | `.agents/skills/` | `/security-skill-picker` after `/skills reload` |

All four clients can build a plan. For a limited review, ask “Show me the plan before preparing any review input.” You’ll need an independently approved checkout and a separate reviewer with all tools disabled.

Open [docs/index.html](docs/index.html) locally in a browser for the full procedure, verification checklist and recovery steps. The runbook works offline. Live discovery and verification need network access.

Or download `security-skill-picker.skill` from a release (or build it, see [Development](#development)) and extract the complete folder into the project skills directory listed above.

### Before a live run

- Use Node 20.11+ and Git. The picker uses Node built-ins and Git for review preparation. The optional installation command above uses npm only to get the picker itself.
- The local scanner records locations and capability signals. The marketplace receives catalog queries and skill identifiers. GitHub resolves repository heads. The picker never sends target source to either service. Review your client’s own data handling separately.
- `VERCEL_OIDC_TOKEN` is optional. The CLI sends it only to skills.sh and refuses redirects. The old `SKILLS_API_URL` override has been removed.
- Check `git check-ignore -q .security-review/REPORT.md`. Keep outputs private, avoid linked destinations and preserve earlier records before generating new ones.
- Plan-only use requires no local reviewer. To go further, the operator must independently approve the publisher, exact commit and skill directory in a separate trusted Git checkout. Never use a marketplace result alone to establish trust.

## How it works

![Offline demo showing how a PostgreSQL dependency leads to two SQL candidates and one recommendation with an audit warning.](docs/walkthrough.svg)

1. **Fingerprint locally.** The profile includes package scopes, signal strength and evidence locations. Treat a weak signal as tentative. The agent does not need to open source files.
2. **Shortlist by metadata.** Each capability gets up to 12 candidates. The picker discards publisher prose, arbitrary links and partner summaries. It never retrieves skill bodies during selection.
3. **Rank and approve.** Explicitly accepted IDs are considered in preference order. The planner checks partner verdicts and commit pins. Defaults allow one pick per capability and up to ten overall. Record the printed plan SHA-256 and stop here for recommendations.
4. **Verify one local reviewer.** Supply the approved ID and commit independently. The verifier compares the local Git origin, HEAD, committed files, working copy and registry snapshot. It rechecks the audit, scopes and evidence. A match establishes consistency. Only the operator can establish trust in the publisher and commit.
5. **Review filtered evidence.** The verifier can emit a JSON packet with local Markdown and limited evidence. A separate reviewer with no tools or workspace context evaluates that packet. Secret reviews contain locations only. Other reviews can include up to eight short excerpts from files that passed local filtering. Mark checks without enough context as leads.

### Upgrading

Replace the complete picker directory in each client after reviewing any local changes. Copying over an existing directory can leave obsolete scripts behind. Rebuild candidate and plan files. The former installer, lock verifier and persistent agent definition have been retired. This release leaves any older agents, skills and locks in place. Review those separately.

## Scripts

### Repeat checks and compare coverage

From the target repository root, set `S` to the installed scripts directory. Use a partial scan for quick triage and a fresh full plan for coverage comparisons.

```bash
S=".agents/skills/security-skill-picker/scripts"
node "$S/fingerprint.mjs" . --changed-since HEAD
node "$S/report.mjs" --plan .security-review/plan.json
node "$S/report.mjs" --plan .security-review/plan.json --compare previous-plan.json --format json
```

Replace `HEAD` with a base commit to include committed changes since that point. The scanner checks current files changed against that commit, including staged, unstaged and untracked non-ignored files. It skips deleted files and links. Unchanged manifests and their package scopes may be missing. Partial profiles cannot be used to plan a review.

See [coverage reports](docs/reports.md) for export options. The [GitHub Actions workflow](.github/workflows/ci.yml) uses the base branch scanner to summarize pull requests without posting source, paths or excerpts. To reuse the job in another repository, set the second checkout’s `repository` to `adityaarakeri/security-skill-picker` and its `ref` to a reviewed picker commit.

### Full review workflow

Run the following from the target repository in one Bash session. Set `S` to the absolute scripts directory of your trusted picker installation. Use the same capability overrides in both selection commands.

```bash
S="$PWD/.agents/skills/security-skill-picker/scripts"
# For a Claude Code only install, use this instead
# S="$PWD/.claude/skills/security-skill-picker/scripts"
R=.security-review
node "$S/fingerprint.mjs" . --out "$R/profile.json"
node "$S/select.mjs" --profile "$R/profile.json" --candidates-out "$R/candidates.json"
```

Inspect `profile.json` for weak signals, package scopes and `stats.truncated`. Use IDs as tentative hints and consider the owner’s independent knowledge of the stack. Write a fresh `.security-review/fit.json` using only IDs from each capability’s shortlist. Replace these examples with real IDs. List the best match first and omit any candidate you cannot assess.

```json
{
  "accept": { "sql": ["owner/repo/sql-review"] },
  "reject": { "sql": { "other/repo/orm": "No Django signal for this app." } }
}
```

```bash
node "$S/select.mjs" --profile "$R/profile.json" \
  --candidates "$R/candidates.json" --fit "$R/fit.json" --out-dir "$R"
cat "$R/plan.md"
```

Keep the SHA-256 printed by the planner on stderr. Check `plan.json` for full IDs, pins, warnings, uncovered capabilities and search errors. **Stop here for recommendations.** For a review, use an external checkout the owner has already inspected. The approved reference has the form `owner/repo/slug@<40 lowercase hexadecimal characters>`. The directory must contain the skill’s SKILL.md. The origin must match the approved GitHub repository. Verify each reviewer separately.

```bash
read -r -p 'Approved plan SHA-256? ' APPROVED_SHA256
read -r -p 'Independently approved ID@commit? ' APPROVED_REF
read -r -p 'Absolute path to reviewed skill? ' REVIEWED_DIR
node "$S/prepare-review.mjs" --plan "$R/plan.json" --sha256 "$APPROVED_SHA256" \
  --approved "$APPROVED_REF" --directory "$REVIEWED_DIR"
```

This prints a verification receipt only. **No reviewer has run yet.** For a review, the host must connect the same command with `--packet` directly to an isolated reviewer using [these instructions](skills/security-skill-picker/references/reviewer.md). The host must disable tools and workspace access. Avoid logs, terminal output and project files for the packet. If the host lacks this capability, stop at the plan or receipt. No new agents or skills are installed.

Verify the returned conclusions against the available evidence and write `.security-review/REPORT.md` using the [report template](skills/security-skill-picker/references/report-template.md). Omit secret values, fragments and source lines. Run the final pattern check.

```bash
node "$S/redact.mjs" "$R/REPORT.md"
node "$S/redact.mjs" --check "$R/REPORT.md"
```

### When a command stops

| Result | Next action |
|---|---|
| Selection exits 3 | Search errors left no candidates or picks. Check connectivity and retry. Partial errors can also appear on success. |
| Preparation exits 1 | Check the independent approval, checkout, pin, digest and partner verdicts. Rebuild a changed plan and request fresh approval. Never edit a checkout to make it match. |
| Redaction check exits 1 | Inspect the report privately, mask remaining matches and check again. |

<details>
<summary><strong><code>select.mjs</code> options</strong></summary>

| Option | What it does |
|---|---|
| `--repo <dir>` / `--profile <file>` | Fingerprint a directory or read a saved profile. Without fit inputs, a plan is a preview. |
| `--catalog <file>` | Use the same trusted capability catalog for fingerprinting and selection |
| `--out-dir <dir>` | Write plan.json and plan.md and print the digest. Otherwise print Markdown only. |
| `--candidates-out <file>` | Write validated candidate IDs and counts for the fit check |
| `--fit <file>` | Read ordered accept lists alongside `--candidates <file>` |
| `--trust <owner>` | Treat a publisher as trusted. Repeatable. Alternatively pass an explicit `--trusted-file <file>` (`{"owners": [...]}`) |
| `--ignore-curated` | Don't treat skills.sh's curated publishers as trusted |
| `--min-audit-age <days>` | Block skills first audited fewer than this many days ago. Off by default; under 14 days gets a note |
| `--max <n>` / `--min <n>` | Pick limits (defaults 10 and 0) |
| `--percentile <p>` | Set the preview popularity threshold (default 90) |
| `--exclude <id>` | Skip a skill, for example one the agent found off topic. Repeatable |
| `--force <capability>` | Review a capability the scanner missed. Repeatable |
| `--skip <capability>` | Ignore a capability. Repeatable |
| `--allow-unaudited` | Preview unaudited skills. Review preparation requires the strict policy |
| `--allow-unpinned` | Preview unpinned skills. Review preparation requires the strict policy |
| `--fixtures <file>` | Offline mode with canned skills.sh responses |

Publisher preferences influence preview ranking. Explicit fit order controls reviewed picks. Review preparation rejects previews, fixture plans, missing snapshots and changed plans. Capability ids live in `skills/security-skill-picker/references/capabilities.json`.

</details>

## Development

Run `npm run benchmark` to measure detection and recommendation quality on 22 offline fixtures. See [results and limitations](docs/benchmark.md).

```bash
git clone https://github.com/adityaarakeri/security-skill-picker.git
cd security-skill-picker
npm ci
npm test          # fixture repos, simulated APIs and temporary Git repositories
npm run lint
npm run demo      # preview for a fixture repo, offline
npm run build     # validates the skill and writes dist/security-skill-picker.skill
```

The scripts use Node built-ins. Development dependencies support linting. Packaging requires `zip`. The build checks that the retired installer and agent definition are absent. To try your working copy in a real project without publishing, symlink it:

```bash
ln -s "$PWD/skills/security-skill-picker" /path/to/project/.claude/skills/security-skill-picker
```

<details>
<summary><strong>Layout and adding a capability</strong></summary>

```
skills/security-skill-picker/
  SKILL.md                         the workflow the agent follows
  references/reviewer.md            instructions for an isolated reviewer
  references/capabilities.json     what to detect and what to search for
  references/report-template.md
  scripts/fingerprint.mjs          repo scan
  scripts/select.mjs               ranking, trust gate, pinning
  scripts/prepare-review.mjs       verify local Git contents and filter evidence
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

To add a capability, add an entry to `capabilities.json` with an `id`, `label`, `priority`, `detect` rules (`dependencies`, `files`, `paths`, `extensions`, `dirs`, `filePatterns`, `content`, `yamlContent`) and one to three `queries`. If a signal is common but only hints at the risk (an HTTP client library for SSRF), list its type in `weakSignals` so it marks the capability `weak` for the owner to confirm. Add a fixture repo and a test showing detection, and one showing non-detection where it shouldn't trigger. False positives waste review time. False negatives can leave gaps. When a signal is ambiguous, lean toward detecting it and let the agent confirm.

</details>

## Live integration check

On 2026-12-13, public search returned 12 candidates for the baseline secrets capability. None contained a description. The verifier compared an external [OWASP checkout](https://github.com/owasp/secure-agent-playbook/commit/65d4efd2cd0b081d52101e9708792b944e4ddebb) with the live [secrets-scan snapshot](https://skills.sh/owasp/secure-agent-playbook/secrets-scan) and returned a matching receipt. This check covered verification only. No third-party instructions ran.

## Limitations

- **Review scope.** Filtering intentionally limits context. A location alone cannot establish credential exposure. Patterns can miss unfamiliar secret formats. Keep sensitive projects out of any model environment the owner has not approved.
- **Host capabilities.** The picker supplies a packet format and reviewer instructions. It cannot enforce isolation in another client. Recommendations and verification work independently of that handoff.
- **Checkout constraints.** The verifier accepts regular files only, up to 200 files, 2 MB per Git command output and 4 MB of total content. Extra files, links, submodules and line-ending changes can prevent a match. Only SKILL.md and Markdown under references/ are eligible for the packet.
- **Audits are automated.** They catch known bad patterns, not everything. They also flag risky but legitimate behavior, so "fail" doesn't always mean malicious. The gate treats it as blocking anyway.
- **Shortlisting favors popular skills.** The initial twelve may exclude a useful niche reviewer. Identifiers alone provide limited fit evidence. The report records confirmed and discarded findings per skill to support evaluation.
- **"Age" is approximate.** skills.sh doesn't publish when a skill was created, so the age check uses the oldest audit date it can see.
- **Monorepo scoping uses manifests.** A package without a manifest folds into its parent.
- **Scan limits.** The default walk caps the file list at 50,000 and uses a 64 MB content budget. Files over 1 MB are skipped for content even when `stats.truncated` is false. Generated directories and installed skill folders are excluded. It can miss things, such as a database reached only through an env var. That's what `--force` and the agent’s review of the profile are for.
- **skills.sh's public endpoints aren't formally documented.** Their response shapes here come from the `skills` CLI source (v1.10.1). Set `VERCEL_OIDC_TOKEN` to use the documented v1 API.

## License

MIT. See [LICENSE](LICENSE).
