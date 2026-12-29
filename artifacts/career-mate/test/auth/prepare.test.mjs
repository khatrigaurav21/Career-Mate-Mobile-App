// One tap makes the whole application. Real lib/prepare.ts and the real screen;
// fake API; fictional job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flush, run } from './harness.mjs';
import { anyColors, anyType, makeRenderer } from './render.mjs';

function world({ cv, letter, job = {} } = {}) {
  const calls = [];
  const saved = { job_id: 'j', title: 'Fleet Coordinator', company: 'Example Co', ...job };
  const api = {
    getJob: async () => { calls.push('job'); return { ...saved }; },
    generateCv: async () => { calls.push('cv'); const out = await (cv?.() ?? { warnings: ['Check "30%" against your profile.'], notes: { ad_terms: { used: ['rostering'], unused: [], missing: ['SAP'] } } }); saved.cv = 'x'; return out; },
    generateCoverLetter: async () => { calls.push('letter'); const out = await (letter?.() ?? { warnings: [] }); saved.cover = 'x'; return out; },
  };
  const lib = { api, currentLoginGeneration: () => 1, getDocumentUrl: (j, k) => j[k] ?? null, isApiError: () => false, isStaleLogin: () => false };
  const prepare = run('lib/prepare.ts', { './api': lib });
  const { React, mount } = makeRenderer();
  const pushed = [];
  const { Prepare } = run('app/job/[id]/prepare.tsx', {
    react: React, 'react-native': { View: 'View', Text: 'Text' },
    'expo-router': { router: { push: (to) => pushed.push(to), replace: (to) => pushed.push(to) } },
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: async () => {} }) },
    '@expo/vector-icons': { Feather: 'Feather' },
    '@/components/JobGate': { JobGate: 'JobGate' }, '@/components/StepScreen': { StepScreen: 'StepScreen' },
    '@/components/CvReview': { CvReview: 'CvReview', draftFrom: (e) => e?.draft },
    '@/components/CvNotes': { AdTerms: 'AdTerms' }, '@/components/DocumentAction': { documentErrorMessage: () => 'Try again soon.' },
    '@/components/ui': { Button: 'Button', ErrorNotice: 'ErrorNotice', SegmentedProgress: 'SegmentedProgress', WarningList: 'WarningList' },
    '@/lib/api': lib, '@/lib/prepare': prepare, '@/lib/savePdf': { savePdf: async () => {} },
    '@/hooks/useColors': { useColors: anyColors }, '@/constants/typography': { type: anyType },
  });
  const open = () => mount(Prepare, { job: saved, id: 'j' });
  const title = (s) => s.all((n) => n.type === 'StepScreen')[0].props.title;
  const settle = async () => { for (let i = 0; i < 10; i++) await flush(); };
  return { calls, prepare, open, title, settle, pushed };
}
const fail = () => { throw new Error('offline'); };

test('opening the screen makes both documents with no further taps', async () => {
  const w = world();
  const screen = w.open();
  await w.settle();
  assert.deepEqual(w.calls, ['job', 'cv', 'letter']);
  assert.equal(w.title(screen), 'Your application is ready');
  assert.equal(screen.all((n) => n.type === 'WarningList')[0].props.warnings.length, 1);
  assert.deepEqual([...screen.all((n) => n.type === 'AdTerms')[0].props.terms.used], ['rostering']);
  screen.all((n) => n.type === 'StepScreen')[0].props.primary.onPress();
  assert.deepEqual(w.pushed, ['/job/j/apply']);
});

test('leaving and coming back joins the same run', async () => {
  const w = world();
  w.open();
  const again = w.open();
  await w.settle();
  assert.deepEqual(w.calls, ['job', 'cv', 'letter']);
  assert.equal(w.title(again), 'Your application is ready');
});

test('a failed letter keeps the CV and its notes, and retries only the letter', async () => {
  let down = true;
  const w = world({ letter: () => (down ? fail() : { warnings: [] }) });
  const screen = w.open();
  await w.settle();
  assert.equal(w.title(screen), 'Your CV is ready');
  down = false;
  await screen.press('Try the letter again');
  await w.settle();
  assert.deepEqual(w.calls, ['job', 'cv', 'letter', 'job', 'letter']);
  assert.equal(w.title(screen), 'Your application is ready');
  assert.equal(screen.all((n) => n.type === 'WarningList')[0].props.warnings.length, 1);
});

test('a failed CV can be tried again; a CV that needs a decision opens the review, then carries on', async () => {
  let error = new Error('offline');
  const w = world({ cv: () => { throw error; } });
  const screen = w.open();
  await w.settle();
  assert.equal(w.title(screen), 'That didn’t finish');
  error = Object.assign(new Error('x'), { draft: { signature: 's' } });
  await screen.press('Try again');
  await w.settle();
  const [review] = screen.all((n) => n.type === 'CvReview');
  assert.ok(review);
  assert.ok(!w.calls.includes('letter'));
});
