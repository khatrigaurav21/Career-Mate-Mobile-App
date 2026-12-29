// The duplicate and location checks. Real lib/api.ts, components/RoleChecks.tsx
// and components/EmployerLink.tsx; fake fetch; fictional roles only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { failNetwork, flush, loadApi, reply, run } from './harness.mjs';
import { anyColors, anyType, makeRenderer } from './render.mjs';

const sent = (call) => JSON.parse(call.body);

/** lib/api.ts where form uploads can be inspected. */
function formApi() {
  const env = loadApi();
  env.mod.setTokenGetter(() => 'tok-A');
  return env;
}

describe('api', () => {
  test('resolveDuplicate posts the answer to the new endpoint', async () => {
    const { api, fetch } = formApi();
    const pending = api.resolveDuplicate('job/1', 'job-2', 'same');
    await flush();
    assert.equal(fetch.calls[0].url, 'http://api.test/jobs/job%2F1/duplicate');
    assert.equal(fetch.calls[0].method, 'POST');
    assert.equal(fetch.calls[0].auth, 'Bearer tok-A');
    assert.deepEqual(sent(fetch.calls[0]), { other_job_id: 'job-2', answer: 'same' });
    reply(fetch.calls[0], 200, { answer: 'same', job_id: 'job-2' });
    assert.equal((await pending).job_id, 'job-2');
  });

  test('links and captured ads send the employer page when given, and nothing extra when not', async () => {
    const { api, fetch } = formApi();
    void api.evaluateUrl('https://jobs.test/1', undefined, 'https://employer.test/role');
    void api.evaluateUrl('https://jobs.test/1');
    void api.evaluateCaptured('ad text', 'https://seek.test/1', 'https://employer.test/role');
    void api.evaluateCaptured('ad text', 'https://seek.test/1');
    await flush();
    assert.deepEqual(sent(fetch.calls[0]), { job_url: 'https://jobs.test/1', employer_url: 'https://employer.test/role' });
    assert.deepEqual(sent(fetch.calls[1]), { job_url: 'https://jobs.test/1' });
    assert.deepEqual(sent(fetch.calls[2]), { job_description: 'ad text', job_url: 'https://seek.test/1', employer_url: 'https://employer.test/role' });
    assert.deepEqual(sent(fetch.calls[3]), { job_description: 'ad text', job_url: 'https://seek.test/1' });
  });

  test('an uploaded file sends the employer page as a form field only when given', async () => {
    const { api, fetch } = formApi();
    const appended = [];
    const Real = globalThis.FormData;
    globalThis.FormData = class { constructor() { this.fields = []; appended.push(this.fields); } append(name, value) { this.fields.push([name, value]); } };
    try {
      void api.evaluateFile('file://ad.pdf', 'ad.pdf', 'application/pdf', 'https://employer.test/role');
      void api.evaluateFile('file://ad.pdf', 'ad.pdf', 'application/pdf');
      await flush();
    } finally {
      globalThis.FormData = Real;
    }
    assert.equal(fetch.calls.length, 2);
    assert.deepEqual(appended[0].map(([name]) => name), ['job_file', 'employer_url']);
    assert.equal(appended[0][1][1], 'https://employer.test/role');
    assert.deepEqual(appended[1].map(([name]) => name), ['job_file']);
  });
});

describe('the employer link the person types', () => {
  const { readEmployerLink } = run('lib/jobEntry.ts', {});
  test('is optional', () => {
    assert.deepEqual(readEmployerLink(null), {});
    assert.deepEqual(readEmployerLink('   '), {});
  });
  test('is tidied to a secure link', () => {
    assert.deepEqual(readEmployerLink(' https://employer.test/role '), { url: 'https://employer.test/role' });
    assert.deepEqual(readEmployerLink('careers.employer.test/role'), { url: 'https://careers.employer.test/role' });
  });
  test('is refused with plain words when it cannot be used', () => {
    for (const bad of ['http://employer.test/role', 'Territory Freight', 'https://', 'mailto:a@employer.test']) {
      const result = readEmployerLink(bad);
      assert.equal(result.url, undefined, bad);
      assert.match(result.error, /https:\/\//, bad);
    }
  });
});

const duplicate = {
  job_id: 'job-2', company: 'Territory Freight Co', title: 'Fleet Coordinator', status: 'applied',
  source_url: 'https://jobs.test/fleet', content_url: null, score: 4.2, reason: 'Same job title and employer.',
};
const checks = (extra = {}) => ({ listing: [], company: [], deadlines: [], risks: [], rows: [], expired: false, soon: false, ...extra });
const job = (extra) => ({ job_id: 'job-1', title: 'Fleet Coordinator', score: 3.4, report: {}, checks: checks(extra) });

/** components/RoleChecks.tsx mounted on a fake API. */
function panel(detail, { on = 'job-1', props = {} } = {}) {
  const { mod, api, fetch } = loadApi();
  mod.setTokenGetter(() => 'tok-A');
  const { React, mount } = makeRenderer();
  const seen = { pushed: [], opened: [], invalidated: [] };
  const { RoleChecks } = run('components/RoleChecks.tsx', {
    react: React,
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', Linking: { openURL: async (url) => { seen.opened.push(url); } } },
    'expo-router': { router: { push: (to) => seen.pushed.push(to) }, usePathname: () => `/job/${on}` },
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: async ({ queryKey }) => { seen.invalidated.push(queryKey.join(':')); } }) },
    '@/lib/api': mod,
    '@/components/ui': { Button: 'Button' },
    '@/hooks/useColors': { useColors: anyColors },
    '@/constants/typography': { type: anyType },
  });
  const screen = mount(RoleChecks, { job: detail, ...props });
  return { screen, fetch, seen, mod, api };
}

const SAME = 'Same job as Fleet Coordinator at Territory Freight Co';
const DIFFERENT = 'Different job from Fleet Coordinator at Territory Freight Co';

describe('an app talking to today’s server (no new fields)', () => {
  test('shows exactly the old lines and no new buttons', () => {
    const { screen } = panel(job({ possibleDuplicate: true }));
    assert.equal(screen.text().replace(/\n+/g, '\n'),
      'Closing date not found. Check the original ad.\nSimilar saved role found. Compare requisitions before applying.');
    assert.equal(screen.all((n) => n.props.onPress).length, 0);
  });

  test('renders nothing without checks', () => {
    const { screen } = panel({ job_id: 'job-1', report: {} });
    assert.equal(screen.tree().length, 0);
  });
});

describe('a possible duplicate', () => {
  test('shows the other entry with its reason, score, link and two 44px buttons', async () => {
    const { screen, seen } = panel(job({ possibleDuplicate: true, duplicates: [duplicate] }));
    const text = screen.text();
    for (const part of ['Fleet Coordinator', 'Territory Freight Co', 'Same job title and employer.', '4.2/5']) assert.ok(text.includes(part), part);
    assert.ok(!text.includes('Similar saved role found'));
    for (const name of [SAME, DIFFERENT]) assert.ok(screen.control(name).props.style.minHeight >= 44, name);
    const link = screen.control('View the saved ad on jobs.test');
    assert.equal(link.props.accessibilityRole, 'link');
    assert.ok(link.props.style.minHeight >= 44);
    await screen.press('View the saved ad on jobs.test');
    assert.deepEqual(seen.opened, ['https://jobs.test/fleet']);
  });

  test('"Same job" sends one answer however often it is tapped, refreshes, and opens the kept entry', async () => {
    const { screen, fetch, seen } = panel(job({ duplicates: [duplicate] }));
    const button = screen.control(SAME);
    button.props.onPress();
    button.props.onPress();
    await flush();
    assert.equal(fetch.calls.length, 1);
    assert.equal(screen.control(SAME).props.disabled, true);
    assert.equal(screen.control(DIFFERENT).props.disabled, true);
    reply(fetch.calls[0], 200, { answer: 'same', job_id: 'job-2' });
    await flush();
    assert.deepEqual(seen.pushed, ['/job/job-2']);
    for (const key of ['pipeline', 'job:job-1', 'job:job-2']) assert.ok(seen.invalidated.includes(key), key);
    assert.equal(screen.control(SAME), null);
  });

  test('tells the caller when this entry was folded into another one', async () => {
    const moved = [];
    const { screen, fetch } = panel(job({ duplicates: [duplicate] }), { on: 'chat', props: { onMoved: (id) => moved.push(id) } });
    await screen.press(SAME);
    reply(fetch.calls[0], 200, { answer: 'same', job_id: 'job-2' });
    await flush();
    assert.deepEqual(moved, ['job-2']);
  });

  test('"Different job" clears the question and stays put', async () => {
    const { screen, fetch, seen } = panel(job({ duplicates: [duplicate] }));
    await screen.press(DIFFERENT);
    assert.deepEqual(sent(fetch.calls[0]), { other_job_id: 'job-2', answer: 'different' });
    reply(fetch.calls[0], 200, { answer: 'different', job_id: 'job-1' });
    await flush();
    assert.deepEqual(seen.pushed, []);
    assert.equal(screen.control(DIFFERENT), null);
    assert.ok(screen.text().includes('Saved as a different job.'));
  });

  test('a failure is shown in plain words and can be tried again', async () => {
    const { screen, fetch } = panel(job({ duplicates: [duplicate] }));
    await screen.press(SAME);
    failNetwork(fetch.calls[0]);
    await flush();
    assert.ok(screen.text().includes('We couldn’t save your answer. Check your connection and try again.'));
    await screen.press(SAME);
    reply(fetch.calls[1], 409, { error: 'Refresh your saved jobs before answering.' });
    await flush();
    assert.ok(screen.text().includes('Refresh your saved jobs before answering.'));
    assert.ok(screen.control(SAME));
  });

  test('an account switch mid-request shows nothing, refreshes nothing and opens nothing', async () => {
    const { screen, fetch, seen, mod } = panel(job({ duplicates: [duplicate] }));
    const before = screen.text();
    await screen.press(SAME);
    mod.advanceLoginGeneration();
    reply(fetch.calls[0], 200, { answer: 'same', job_id: 'job-2' });
    await flush();
    assert.deepEqual(seen.pushed, []);
    assert.deepEqual(seen.invalidated, []);
    assert.equal(screen.text(), before);
  });
});

describe('combined entries', () => {
  const merged = { merged_jobs: [{ job_id: 'job-3', source_url: 'https://boards.test/ad/9' }] };

  test('names the other source, opens it, and can separate them', async () => {
    const { screen, fetch, seen } = panel(job(merged));
    assert.ok(screen.text().includes('Also saved from boards.test'));
    await screen.press('View the ad on boards.test');
    assert.deepEqual(seen.opened, ['https://boards.test/ad/9']);
    await screen.press('Open the other saved entry from boards.test');
    assert.deepEqual(seen.pushed, ['/job/job-3']);
    await screen.press('These are different jobs: separate the entry from boards.test');
    assert.deepEqual(sent(fetch.calls[0]), { other_job_id: 'job-3', answer: 'different' });
    reply(fetch.calls[0], 200, { answer: 'different', job_id: 'job-1' });
    await flush();
    assert.ok(!screen.text().includes('Also saved from'));
  });

  test('a combined-away entry says so and links to the kept one', async () => {
    const { screen, seen } = panel(job({ merged_into: 'job-9' }));
    assert.ok(screen.text().includes('This entry was combined with another saved job.'));
    await screen.press('Open the kept entry');
    assert.deepEqual(seen.pushed, ['/job/job-9']);
    assert.ok(screen.control('Open the kept entry').props.style.minHeight >= 44);
  });
});

describe('the "Add the employer’s page" option', () => {
  function option(value) {
    const { React, mount } = makeRenderer();
    const changes = [];
    const { EmployerLink } = run('components/EmployerLink.tsx', {
      react: React,
      'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable' },
      '@expo/vector-icons': { Feather: 'Feather' },
      '@/components/ui': { Field: 'Field' },
      '@/hooks/useColors': { useColors: anyColors },
      '@/constants/typography': { type: anyType },
    });
    const screen = mount(EmployerLink, { value, onChange: (next) => changes.push(next) });
    return { screen, changes };
  }

  test('is one small closed option until tapped', async () => {
    const { screen, changes } = option(null);
    assert.equal(screen.all((n) => n.type === 'Field').length, 0);
    assert.ok(screen.control('Add the employer’s page').props.style.minHeight >= 44);
    await screen.press('Add the employer’s page');
    assert.deepEqual(changes, ['']);
  });

  test('when open has a labelled optional box that can be removed', async () => {
    const { screen, changes } = option('');
    const [field] = screen.all((n) => n.type === 'Field');
    assert.match(field.props.accessibilityLabel, /employer.*optional/i);
    await screen.press('Remove the employer’s page');
    assert.deepEqual(changes, [null]);
  });
});
