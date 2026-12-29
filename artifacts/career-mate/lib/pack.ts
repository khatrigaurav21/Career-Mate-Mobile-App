import type { JobDetail, JobSummary } from './api';

export function canPrepare(job: JobSummary) {
  return job.status === 'evaluated' && (job.recommendation === 'Apply' || job.recommendation === 'Stretch');
}

/** "Check first" is a reason to look, not a reason to make the person do the work. */
export function canMake(job: JobSummary) {
  return job.status === 'evaluated' && job.recommendation !== 'Skip';
}

export function reasons(job: JobDetail) {
  if (job.profile_changed) return ['Your profile has changed since this check. Review the saved report before relying on it.'];
  const rows = job.checks?.rows ?? [];
  const gap = rows.find(r => r.kind !== 'strong');
  const support = rows.filter(r => r.kind === 'strong').slice(0,2);
  return [
    job.report?.T, job.report?.P,
    ...support.map(r => r.requirement + ' · “' + r.detail + '”'),
    gap && 'Review · ' + gap.requirement + ' — ' + gap.detail,
    job.status === 'evaluated' && !rows.length && 'No verified requirement rows. Check the original ad and saved report.',
    job.recommendation === 'Skip' && !job.checks?.expired && (job.score ?? 5) < 3.5 && 'This falls below your application threshold.',
  ].filter((line): line is string => !!line);
}
