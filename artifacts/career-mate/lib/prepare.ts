import { api, currentLoginGeneration, getDocumentUrl } from './api';
import type { CvNotes } from './api';

export type PrepareStep = 'cv' | 'letter';
export type Prepared = { warnings: string[]; notes?: CvNotes | null; letterError?: unknown };
type Run = { step: PrepareStep; onStep: (step: PrepareStep) => void; done: Promise<Prepared> };

// One run per job at a time: leaving the screen and coming back joins the run
// already going instead of paying for a second one.
const runs = new Map<string, Run>();

/**
 * Makes whatever is missing for a job, the CV and then the letter, without
 * stopping to ask. Reads the job first, so a retry after a dropped connection
 * keeps a document the server had already saved. Rejects if the CV can't be
 * made; a letter that fails is reported beside the finished CV.
 */
export function prepareApplication(jobId: string, onStep: (step: PrepareStep) => void): Promise<Prepared> {
  const key = `${currentLoginGeneration()}:${jobId}`;
  const current = runs.get(key);
  if (current) {
    current.onStep = onStep;
    onStep(current.step);
    return current.done;
  }
  const run = { step: 'cv', onStep } as Run;
  const go = (step: PrepareStep) => { run.step = step; run.onStep(step); };
  run.done = (async () => {
    const job = await api.getJob(jobId);
    const out: Prepared = { warnings: [] };
    if (!getDocumentUrl(job, 'cv')) {
      go('cv');
      const cv = await api.generateCv(jobId);
      out.warnings.push(...(cv.warnings ?? []));
      out.notes = cv.notes;
    }
    if (!getDocumentUrl(job, 'cover')) {
      go('letter');
      try {
        out.warnings.push(...((await api.generateCoverLetter(jobId)).warnings ?? []));
      } catch (error) {
        out.letterError = error;
      }
    }
    return out;
  })().finally(() => runs.delete(key));
  runs.set(key, run);
  return run.done;
}
