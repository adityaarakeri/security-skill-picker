/** Render a plan as Markdown for a person to approve. */
export function renderPlanMarkdown(plan) {
  const lines = [];
  lines.push(`# Security skill plan for \`${plan.repo}\``);
  lines.push('');
  lines.push(`Rule: ${plan.rule}.`);
  if (plan.api?.length) lines.push(`skills.sh access: ${plan.api.join(', ')}.`);
  if (plan.policy?.trustedOwners?.length) lines.push(`Trusted publishers: ${plan.policy.trustedOwners.join(', ')}.`);
  if (!plan.policy?.fitChecked) lines.push('Fit check: not run before ranking. Check each pick\'s description before installing.');
  lines.push('');
  lines.push('Install with `install.mjs`, not by pasting commands: it stages each skill, checks its files match what skills.sh audited, and only then installs it.');
  lines.push('');

  if (plan.lockIssues?.length) {
    lines.push('## Problems with skills from an earlier run');
    lines.push('');
    for (const l of plan.lockIssues) lines.push(`- **${l.name}** (${l.capability}): ${l.issue}`);
    lines.push('');
  }

  lines.push(`## Skills (${plan.picks.length})`);
  lines.push('');
  if (plan.picks.length === 0) {
    lines.push('No skills selected.');
  } else {
    const showScope = plan.monorepo;
    lines.push(`| # | Capability | Skill | Installs | Audit |${showScope ? ' Where |' : ''} Why it applies |`);
    lines.push(`|---|---|---|---|---|${showScope ? '---|' : ''}---|`);
    plan.picks.forEach((p, i) => {
      const why = p.detection.evidence.slice(0, 2).map((e) => `${e.type}: \`${e.detail}\``).join('<br>') || p.detection.strength;
      const audit = p.audit.highestRisk ? `${p.audit.status} (${p.audit.highestRisk})` : p.audit.status;
      const role = p.role === 'runner-up' ? ' (runner-up)' : p.role === 'locked' ? ' (reused)' : '';
      const pin = p.pin ? `<br>pinned \`${p.pin.commit.slice(0, 12)}\`` : '<br>**not pinned**';
      const trusted = p.skill.trustedPublisher ? ' (trusted publisher)' : '';
      const installs = p.skill.installs === null ? 'n/a' : fmt(p.skill.installs);
      const where = showScope ? ` ${(p.scope?.length ? p.scope : ['whole repo']).map((s) => `\`${s}\``).join(', ')} |` : '';
      lines.push(`| ${i + 1} | ${p.label}${role} | [${p.skill.name}](${p.skill.url})${trusted}<br>\`${p.skill.source}\`${pin} | ${installs} | ${audit} |${where} ${why} |`);
    });
    const noted = plan.picks.filter((p) => p.notes.length);
    if (noted.length) {
      lines.push('');
      lines.push('Notes:');
      for (const p of noted) lines.push(`- **${p.skill.name}**: ${p.notes.join('; ')}`);
    }
  }
  lines.push('');

  if (plan.fitRejected?.length) {
    lines.push('## Judged off topic before ranking');
    lines.push('');
    for (const r of plan.fitRejected) lines.push(`- \`${r.id}\` (${r.capability}, ${fmt(r.installs)} installs): ${r.reason}`);
    lines.push('');
  }

  if (plan.blockedByAudit.length) {
    lines.push('## Blocked by the trust gate');
    lines.push('');
    for (const b of plan.blockedByAudit) {
      const detail = b.summaries?.length ? ` (${b.summaries.join(' / ')})` : '';
      lines.push(`- \`${b.id}\` (${b.capability}, ${fmt(b.installs)} installs): ${b.reason ?? 'blocked'}${detail}`);
    }
    lines.push('');
  }

  const skippedAll = [...plan.skipped, ...plan.overCap];
  if (skippedAll.length) {
    lines.push('## Detected but not covered');
    lines.push('');
    for (const s of skippedAll) lines.push(`- ${s.label}: ${s.reason}`);
    lines.push('');
  }

  if (plan.notDetected.length) {
    lines.push('## Not in this repo, so skipped');
    lines.push('');
    for (const s of plan.notDetected) lines.push(`- ${s.label}: ${s.reason}`);
    lines.push('');
  }

  if (plan.searchErrors.length) {
    lines.push('## Search errors');
    lines.push('');
    for (const e of plan.searchErrors) lines.push(`- ${e.capability} / "${e.query}": ${e.error}`);
    lines.push('');
  }
  return lines.join('\n');
}

function fmt(n) {
  if (n === null || n === undefined) return 'n/a';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}
