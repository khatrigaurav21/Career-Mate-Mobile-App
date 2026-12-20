// Regression tests for "a late answer from an old login must never act under a new one".
// They drive the real lib/api.ts (api.pasteProfile, api.getProfile) with a fake fetch.
// Run: node --test test/auth/   (from artifacts/career-mate)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { failNetwork, flush, gate, loadApi, reply } from './harness.mjs';

const CV = '# Fictional CV for login A';

/** What the provider does on sign-in/out: move the login on, then point the client at the new token. */
function switchLogin(mod, state, token, { expiresAt = null } = {}) {
  mod.advanceLoginGeneration?.();
  state.token = token;
  state.expiresAt = expiresAt;
}

/**
 * Wire the client the way AuthProvider does. With `signOutAdvances`, the unauthorized
 * handler behaves like the real signOut(): it moves the login generation on at once.
 */
function setup(token = 'tok-A', { signOutAdvances = false } = {}) {
  const env = loadApi();
  const state = { token, expiresAt: null, unauthorized: 0, refreshes: [] };
  env.mod.advanceLoginGeneration?.();
  env.mod.setTokenGetter(() => state.token);
  env.mod.setUnauthorizedHandler(() => {
    state.unauthorized += 1;
    if (signOutAdvances) {
      env.mod.advanceLoginGeneration?.();
      state.token = null;
    }
  });
  env.mod.setSessionRefresher(
    // Each refresh can be answered (open) or made to fail (fail).
    () => new Promise((resolve, reject) => {
      state.refreshes.push({ open: resolve, fail: reject });
    }),
    () => state.expiresAt,
  );
  return { ...env, state };
}

test('smart preferences keep only selected settings and accept a formatted AUD amount', () => {
  const { mod } = setup();
  assert.deepEqual(mod.parseJobPreferenceDraft({}), {});
  assert.deepEqual(mod.parseJobPreferenceDraft({ salary: ' 120,000 ', locations: ' Darwin\n\nAdelaide ',
    excluded: 'Support Agent', mode: 'hybrid', level: 'senior' }), {
    salary_floor: 120000, locations: ['Darwin', 'Adelaide'], excluded_roles: ['Support Agent'],
    work_mode: 'hybrid', seniority: 'senior',
  });
  for (const salary of ['12,00', '100k', '2.5', '0', '-1', '5e4', '10000000']) {
    assert.throws(() => mod.parseJobPreferenceDraft({ salary }));
  }
  assert.throws(() => mod.parseJobPreferenceDraft({ locations: 'a\nb\nc\nd\ne\nf' }));
  assert.throws(() => mod.parseJobPreferenceDraft({ excluded: 'x'.repeat(81) }));
});

test('smart preferences save and clear without sending salary in a URL or changing targets', async () => {
  const env = setup();
  for (const settings of [{ salary_floor: 135000, work_mode: 'remote' }, {}]) {
    const pending = env.api.setJobPreferences(settings);
    await flush();
    const call = env.fetch.to('/profile/job-preferences').at(-1);
    assert.equal(call.method, 'PUT');
    assert.equal(call.auth, 'Bearer tok-A');
    assert.deepEqual(JSON.parse(call.body), { job_search: settings });
    reply(call, 200, { job_search: settings });
    assert.deepEqual((await pending).job_search, settings);
  }
});

test('target roles save and clear through the signed-in profile endpoint', async () => {
  const env = setup();
  for (const roles of [['Digital Project Manager'], []]) {
    const pending = env.api.setTargetRoles(roles);
    await flush();
    const call = env.fetch.to('/profile/target-roles').at(-1);
    assert.equal(call.method, 'PUT');
    assert.equal(call.auth, 'Bearer tok-A');
    assert.deepEqual(JSON.parse(call.body), { target_roles: roles });
    reply(call, 200, { target_roles: roles });
    assert.deepEqual((await pending).target_roles, roles);
  }
});

// Settles to {ok, value} or {ok:false, error}. If the request never finishes (for
// example the old code replays it and nobody answers the replay) it settles to a
// "HUNG" error after a short wait, so a broken build fails the test instead of
// freezing the run.
const settle = (promise) =>
  Promise.race([
    promise.then((value) => ({ ok: true, value }), (error) => ({ ok: false, error })),
    new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: { name: 'HUNG', message: 'request never finished' } }), 400)),
  ]);
const isStale = (outcome) => !outcome.ok && outcome.error?.name === 'StaleLoginError';

describe('a late 401 after the login changed', () => {
  test('switching accounts before the 401 never resends the first CV under the second account', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    const pending = settle(api.pasteProfile(CV));
    await flush();
    assert.equal(fetch.calls.length, 1);
    assert.equal(fetch.calls[0].auth, 'Bearer tok-A');

    switchLogin(mod, state, 'tok-B'); // a different person signs in
    reply(fetch.calls[0], 401, { error: 'expired' });
    const outcome = await pending;

    assert.ok(isStale(outcome), 'the old request is dropped as stale');
    assert.equal(fetch.calls.length, 1, 'the CV is sent once, only under the first login');
    assert.equal(state.unauthorized, 0, 'the next login is not signed out');
    assert.equal(state.refreshes.length, 0, 'no refresh is started for a login that ended');
  });

  test('switching while the 401 body is still being read is also dropped', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    const body = gate();
    const pending = settle(api.pasteProfile(CV));
    await flush();
    reply(fetch.calls[0], 401, { error: 'expired' }, { bodyGate: body });
    await flush();
    state.refreshes[0].open(null); // the refresh says the session is over, so this 401 is final
    await flush(); // ...and the client is now waiting to read the 401 body

    switchLogin(mod, state, 'tok-B');
    body.open();
    const outcome = await pending;

    assert.ok(isStale(outcome));
    assert.equal(fetch.calls.length, 1);
    assert.equal(state.unauthorized, 0);
  });

  test('a late success from the old login is not returned as a result', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    const pending = settle(api.getProfile());
    await flush();
    switchLogin(mod, state, 'tok-B');
    reply(fetch.calls[0], 200, { profile_id: 'profile-A' });
    assert.ok(isStale(await pending), 'no stale success');
  });

  test('logging out and back in to the same account also drops old work', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    const pending = settle(api.pasteProfile(CV));
    await flush();
    switchLogin(mod, state, null); // sign out
    switchLogin(mod, state, 'tok-A2'); // same person signs in again
    reply(fetch.calls[0], 401, { error: 'expired' });
    const outcome = await pending;
    assert.ok(isStale(outcome));
    assert.equal(fetch.calls.length, 1);
    assert.equal(state.unauthorized, 0);
  });

  test('switching while a refresh is running does not retry under the new login', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    const pending = settle(api.pasteProfile(CV));
    await flush();
    reply(fetch.calls[0], 401, { error: 'expired' });
    await flush();
    assert.equal(state.refreshes.length, 1, 'the first login starts its own refresh');

    switchLogin(mod, state, 'tok-B');
    state.refreshes[0].open('tok-A-renewed');
    const outcome = await pending;

    assert.ok(isStale(outcome));
    assert.equal(fetch.calls.length, 1, 'no second send at all');
    assert.equal(state.unauthorized, 0);
  });
});

describe('the same login keeps working', () => {
  test('a genuine 401 refreshes once and retries once', async () => {
    const { api, fetch, state } = setup('tok-A');
    const pending = settle(api.pasteProfile(CV));
    await flush();
    reply(fetch.calls[0], 401, { error: 'expired' });
    await flush();
    state.refreshes[0].open('tok-A-renewed');
    await flush();
    assert.equal(fetch.calls.length, 2);
    assert.equal(fetch.calls[1].auth, 'Bearer tok-A-renewed');
    assert.equal(fetch.calls[1].body, fetch.calls[0].body, 'the retry carries the same body');
    reply(fetch.calls[1], 200, { profile_id: 'p', cv_markdown: CV });
    const outcome = await pending;
    assert.ok(outcome.ok);
    assert.equal(state.unauthorized, 0);
  });

  test('a retry that is refused again runs at most once and then signs out', async () => {
    const { api, fetch, state } = setup('tok-A');
    const pending = settle(api.pasteProfile(CV));
    await flush();
    reply(fetch.calls[0], 401, {});
    await flush();
    state.refreshes[0].open('tok-A-renewed');
    await flush();
    reply(fetch.calls[1], 401, {});
    const outcome = await pending;
    assert.ok(!outcome.ok && outcome.error.status === 401);
    assert.equal(fetch.calls.length, 2, 'original plus one retry, never a third');
    assert.equal(state.unauthorized, 1, 'a genuine current-login 401 still signs out');
  });

  test('a refresh that says the session is over signs the current login out', async () => {
    const { api, fetch, state } = setup('tok-A');
    const pending = settle(api.getProfile());
    await flush();
    reply(fetch.calls[0], 401, {});
    await flush();
    state.refreshes[0].open(null);
    const outcome = await pending;
    assert.ok(!outcome.ok && outcome.error.status === 401);
    assert.equal(fetch.calls.length, 1);
    assert.equal(state.unauthorized, 1);
  });

  test('a token another request already renewed in this login is used without a second refresh', async () => {
    const { api, fetch, state } = setup('tok-A');
    const pending = settle(api.pasteProfile(CV));
    await flush();
    state.token = 'tok-A-renewed'; // renewal: same login, new token (no generation change)
    reply(fetch.calls[0], 401, {});
    await flush();
    assert.equal(state.refreshes.length, 0);
    assert.equal(fetch.calls.length, 2);
    assert.equal(fetch.calls[1].auth, 'Bearer tok-A-renewed');
    reply(fetch.calls[1], 200, { profile_id: 'p', cv_markdown: CV });
    assert.ok((await pending).ok);
  });

  test('concurrent expiry within one login shares one refresh', async () => {
    const { api, fetch, state } = setup('tok-A');
    state.expiresAt = Date.now() + 1000; // inside the 60s renewal margin
    const one = settle(api.getProfile());
    const two = settle(api.pasteProfile(CV));
    await flush();
    assert.equal(state.refreshes.length, 1, 'both callers share one refresh');
    state.token = 'tok-A-renewed';
    state.expiresAt = Date.now() + 3_600_000;
    state.refreshes[0].open('tok-A-renewed');
    await flush();
    assert.equal(fetch.calls.length, 2);
    assert.ok(fetch.calls.every((c) => c.auth === 'Bearer tok-A-renewed'));
    reply(fetch.calls[0], 200, { profile_id: 'p' });
    reply(fetch.calls[1], 200, { profile_id: 'p', cv_markdown: CV });
    assert.ok((await one).ok && (await two).ok);
  });
});

describe('refresh work is tied to its login', () => {
  test('a new login starts its own refresh, and the old one finishing leaves it intact', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    state.expiresAt = Date.now() + 1000;
    const oldRequest = settle(api.getProfile());
    await flush();
    assert.equal(state.refreshes.length, 1);

    switchLogin(mod, state, 'tok-B', { expiresAt: Date.now() + 1000 });
    const newRequest = settle(api.getProfile());
    await flush();
    assert.equal(state.refreshes.length, 2, 'the new login does not join the old login’s refresh');

    state.refreshes[0].open('tok-A-renewed'); // the old refresh finishes first
    assert.ok(isStale(await oldRequest));

    const joiner = settle(api.pasteProfile(CV)); // another request in the new login
    await flush();
    assert.equal(state.refreshes.length, 2, 'it still joins the new login’s pending refresh');

    state.token = 'tok-B-renewed';
    state.expiresAt = Date.now() + 3_600_000;
    state.refreshes[1].open('tok-B-renewed');
    await flush();
    assert.ok(fetch.calls.length >= 2 && fetch.calls.every((c) => c.auth === 'Bearer tok-B-renewed'));
    for (const call of fetch.calls) reply(call, 200, { profile_id: 'p', cv_markdown: CV });
    assert.ok((await newRequest).ok && (await joiner).ok);
    assert.equal(state.unauthorized, 0);
  });
});

describe('requests that carry no login', () => {
  test('sign-in and refresh calls are not dropped when the generation moves', async () => {
    const { mod, api, fetch, state } = setup('tok-A');
    const pending = settle(api.refreshSession('refresh-token'));
    await flush();
    switchLogin(mod, state, 'tok-B');
    reply(fetch.calls[0], 200, { access_token: 'x', refresh_token: 'y', expires_in: 3600, user_id: 'u', email: 'e' });
    assert.ok((await pending).ok);
  });

  test('network failure still reaches the caller as a normal error', async () => {
    const { api, fetch } = setup('tok-A');
    const pending = settle(api.getProfile());
    await flush();
    failNetwork(fetch.calls[0]);
    const outcome = await pending;
    assert.ok(!outcome.ok && /network/.test(outcome.error.message));
  });
});

// ---------------------------------------------------------------------------
// A pending operation that REJECTS after the login changed (Proposal 01 revision).
// The five places a signed-in request can be waiting. `start` begins the request and
// drives it to that point; `fail(error)` makes the pending operation reject.
// `sends` is how many sends have happened by then, under the original login.
// ---------------------------------------------------------------------------
const answerProfile = { access_token: 'x' }; // unused body; rejections never read it

const REJECTION_POINTS = [
  {
    name: 'the refresh before the first send',
    sends: 0,
    async start({ api, state }) {
      state.expiresAt = Date.now() + 1000; // inside the renewal margin, so it refreshes first
      const outcome = settle(api.getProfile());
      await flush();
      return { outcome, fail: (error) => state.refreshes[0].fail(error) };
    },
  },
  {
    name: 'the first send',
    sends: 1,
    async start({ api, fetch }) {
      const outcome = settle(api.pasteProfile(CV));
      await flush();
      return { outcome, fail: (error) => fetch.calls[0].reject(error) };
    },
  },
  {
    name: 'the refresh after a 401',
    sends: 1,
    async start({ api, fetch, state }) {
      const outcome = settle(api.pasteProfile(CV));
      await flush();
      reply(fetch.calls[0], 401, { error: 'expired' });
      await flush();
      return { outcome, fail: (error) => state.refreshes[0].fail(error) };
    },
  },
  {
    name: 'the retry send',
    sends: 2,
    async start({ api, fetch, state }) {
      const outcome = settle(api.pasteProfile(CV));
      await flush();
      reply(fetch.calls[0], 401, { error: 'expired' });
      await flush();
      state.refreshes[0].open('tok-A-renewed');
      await flush();
      assert.equal(fetch.calls[1].auth, 'Bearer tok-A-renewed', 'the retry uses the renewed token of the original login');
      return { outcome, fail: (error) => fetch.calls[1].reject(error) };
    },
  },
  {
    name: 'reading the response body',
    sends: 1,
    async start({ api, fetch }) {
      let rejectBody;
      const body = new Promise((_, reject) => { rejectBody = reject; });
      body.catch(() => {}); // the test observes the failure through the request, not here
      const outcome = settle(api.getProfile());
      await flush();
      fetch.calls[0].resolve({ status: 200, ok: true, text: () => body });
      await flush();
      return { outcome, fail: (error) => rejectBody(error) };
    },
  },
];

describe('a pending operation rejects after the login changed', () => {
  for (const point of REJECTION_POINTS) {
    test(`${point.name}: a distinct stale error, nothing sent or signed out under the new login`, async () => {
      const env = setup('tok-A');
      const { outcome, fail } = await point.start(env);
      switchLogin(env.mod, env.state, 'tok-B');
      fail(new Error('network down'));
      const result = await outcome;

      assert.ok(isStale(result), `expected StaleLoginError, got ${result.error?.name}: ${result.error?.message}`);
      assert.equal(env.fetch.calls.length, point.sends, 'no send beyond the original login\u2019s own');
      assert.ok(env.fetch.calls.every((c) => c.auth !== 'Bearer tok-B'), 'nothing sent under the new login');
      assert.equal(env.state.unauthorized, 0, 'the new login is not signed out');
    });

    test(`${point.name}: with no login change the original error is rethrown unchanged`, async () => {
      const env = setup('tok-A');
      const { outcome, fail } = await point.start(env);
      const original = new Error('network down');
      fail(original);
      const result = await outcome;

      assert.ok(!result.ok);
      assert.equal(result.error, original, 'the very same error object, not a copy or a stale error');
      assert.equal(env.state.unauthorized, 0);
    });
  }
});

describe('a genuine 401 is never turned into a stale error', () => {
  test('when sign-out moves the generation on, the caller still gets the original 401 and one sign-out', async () => {
    const env = setup('tok-A', { signOutAdvances: true });
    const pending = settle(env.api.getProfile());
    await flush();
    reply(env.fetch.calls[0], 401, { error: 'expired' });
    await flush();
    env.state.refreshes[0].open(null); // the refresh says the session is over
    const result = await pending;

    assert.ok(!result.ok);
    assert.notEqual(result.error.name, 'StaleLoginError', 'a real 401 must not be replaced by a stale error');
    assert.equal(result.error.status, 401, 'the original 401 reaches the caller');
    assert.equal(env.state.unauthorized, 1, 'exactly one sign-out');
    assert.equal(env.fetch.calls.length, 1);
  });
});
