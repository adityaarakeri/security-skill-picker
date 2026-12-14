# Changelog

All notable changes to this project are written down here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.4.0] - 2026-12-13

### Added

- `prepare-review.mjs`, `scripts/lib/review.mjs`, and `references/reviewer.md` to verify an independently reviewed local Git checkout and emit filtered review packets for an isolated, tool-disabled reviewer.
- `metadata.version` in `SKILL.md` frontmatter.

### Changed

- Candidate selection strips marketplace prose, descriptions, arbitrary URLs, and freeform audit summaries.
- `fingerprint.mjs` classifies sensitive files locally and limits review excerpts to filtered non-sensitive files (secret reviews emit locations only).
- Plan schema bumped to 3; `SKILLS_API_URL` override removed.

### Removed

- Dynamic skill installer (`scripts/install.mjs`, `scripts/lib/install.mjs`), lock verifier (`scripts/verify-lock.mjs`), and persistent Claude Code reviewer agent definition (`agents/security-skill-reviewer.md`).

## [0.3.0] - 2026-12-09

### Added

- Fit check before ranking: `select.mjs --candidates-out` lists the most installed candidates per capability with descriptions from the skills.sh snapshot. Claude writes `fit.json`, and `--fit` removes misfits before the top 10% is computed.
- Trusted publishers: `--trust`, `.security-review/trusted-publishers.json` and skills.sh's curated first-party publishers. Trusted skills make the cut from the top 25% and are ranked first.
- First-audit age: a note under 14 days, and `--min-audit-age` to block.
- Reuse: a capability with a verified, unchanged skill from `skills.lock.json` reuses it, if its audit still passes. Changed skills and skills whose audit now fails are reported. `--refresh` picks again.
- Monorepo scoping: package roots come from manifests, every capability lists the packages it was found in, and the reviewer stays inside them.
- Capabilities: SSRF, GraphQL, Electron and Tauri, XML parsing (XXE), server-side templates and eval, payments and webhooks, logging and personal data. 27 in total.
- Manifest parsers: .NET (`*.csproj`, `Directory.Packages.props`, `packages.config`), Elixir (`mix.exs`), Swift (`Package.swift`) and Dart (`pubspec.yaml`).
- `weakSignals` in the catalog, so a common library alone only marks a capability as weak.

### Changed

- Capability strength now considers every evidence type seen, not just the first few kept for display.
- `verify-lock.mjs` results carry the full lock entry.

## [0.2.0] - 2026-12-09

### Added

- Trust gate: skills must be audited with no failures and pinnable to a GitHub commit. `--allow-unaudited` and `--allow-unpinned` turn the checks off.
- Every pick is pinned to the commit its repo's default branch points at, and the install command uses it.
- `install.mjs`: stages each skill in a temp folder at the pinned commit, compares its files with the skills.sh snapshot that was audited, installs into the repo only on a match, and writes `.security-review/skills.lock.json`.
- `verify-lock.mjs`: detects installed skills that changed after they were verified.
- Read-only reviewer subagent (`agents/security-skill-reviewer.md`, Read/Grep/Glob only) that applies each skill. The build fails if it gains other tools.
- `redact.mjs`: masks secret values in the report.
- Capabilities: agent configuration (Claude Code settings and hooks, MCP, editor tasks) and memory-unsafe code (C, C++, unsafe Rust, cgo).
- Report sections for skill provenance and for text in the repo that tries to steer AI reviewers.

### Changed

- Agent folders (`.claude`, `.cursor`, `.vscode` and others) are now scanned for config paths. Installed skills inside them are still skipped.
- SKILL.md: treat repo text as data, never write full secrets, check `.gitignore` before writing the report, reuse locked skills on later runs.
- The `skills` CLI is pinned to 1.10.1 for installs.

## [0.1.0] - 2026-12-09

### Added

- `security-skill-picker` skill: fingerprint, plan, fit check, approval, install, review, verify, report.
- Repo fingerprint for 18 capabilities from manifests, files, folders and code patterns.
- skills.sh client with v1 API (token) and public search fallback, retry on rate limits, and audit lookups.
- Selection: top 10% by installs per capability, one per capability, 5 to 10 total, failing audits blocked, duplicates ignored.
- Offline fixtures, tests, lint, CI and `.skill` packaging.
