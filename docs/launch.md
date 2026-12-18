# Security Skill Picker launch kit

## GitHub profile

**About** — Find security skills for your stack and see the evidence, audit warnings and coverage gaps before a review.

**Topics** — `agent-skills`, `security-review`, `skills-sh`, `codex`, `claude-code`, `opencode`, `appsec`

## Community post

Which security skills fit your repo? I built Security Skill Picker to answer that question before running a review.

In the [offline walkthrough](https://github.com/adityaarakeri/security-skill-picker/blob/main/docs/walkthrough.svg), a Node API uses PostgreSQL. The picker blocks the more popular SQL candidate because it failed a partner audit. It flags a warning on the other pick. The demo uses simulated marketplace data.

Try it in your project with Node 22.20+ and Git.

```bash
npx skills add adityaarakeri/security-skill-picker
```

Ask “Which security skills fit this repository? Stop at the plan.” Live discovery sends catalog queries and skill IDs to external services. Keep your plan private.

Which framework did it miss? [Share a minimal synthetic example](https://github.com/adityaarakeri/security-skill-picker/issues) without source code, private paths or credentials.

## Maintainer outreach draft

I maintain [Security Skill Picker](https://github.com/adityaarakeri/security-skill-picker). It matches repositories to review skills using local evidence and marketplace metadata. Would you be open to sharing a small public example of when your reviewer is useful and one case where it’s a poor fit? I’d like to test both cases and share the results with you.

## 30-second walkthrough script

[Download the silent demo](demo.mp4) or record a live walkthrough with these cues.

- **0–7 seconds** — Show the fixture API and highlight the pg dependency. Explain that the marketplace responses are simulated.
- **7–17 seconds** — Run `npm run demo` from the project checkout. Highlight the SQL evidence and commit pin.
- **17–25 seconds** — Show the failed audit in the blocked list and the warning on db-guard.
- **25–30 seconds** — Show the install command and plan-only prompt. Explain that no reviewer ran.

## First month

1. Publish the tested changes and confirm the public install command retrieves the new version. Record the starting skills.sh count.
2. Share the walkthrough and reproducible benchmark with a developer community that permits project posts.
3. Collect missed-stack examples from agent users and add regression cases. Keep reports and sensitive project data private.
4. Contact relevant maintainers individually. Compare weekly install changes and reported mismatches. Record missing data as unknown.
