# Compare recommendation coverage

Run these commands from the target project after generating a plan. Set `SKILL_DIR` to the installed picker folder. Keep the previous plan in a separate private directory before generating the next one.

```bash
node "$SKILL_DIR/scripts/report.mjs" --plan .security-review/plan.json
node "$SKILL_DIR/scripts/report.mjs" --plan .security-review/plan.json \
  --compare .security-review/previous/plan.json --format json
```

Both formats support comparison and write to standard output. Markdown is the default. JSON includes current totals, optional previous totals and a row per capability appearing in either plan. The command runs offline and accepts schema 3 plans using the bundled catalog. Each input must be a regular file up to 16 MiB. The final file cannot be a symlink. Invalid inputs produce exit code 1.

- **Recommended** means at least one pick. Multiple picks count once toward capability coverage. Check the full plan for warnings and pinned commits.
- **Gap** means no pick. The gap total also includes capabilities **over limit**. Capabilities explicitly **excluded** with `--skip` do not count as gaps.
- **Absent** means a capability only appeared in the other plan. Compare the same repository, scan scope and settings to interpret changes.
- **Changed** tracks status, ordered skill IDs, commit pins and audit verdicts. Changes to source evidence, package scope or installation counts alone do not trigger it.

The report omits paths, evidence, skill IDs and publisher text. Capability labels can still reveal stack details. Review before sharing. A preview has no completed fit check. Search errors can leave results incomplete. Always consult the original plan for approvals.
