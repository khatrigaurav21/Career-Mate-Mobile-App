// Provider-level regression tests: the real AuthProvider (context/AuthContext.tsx) on the
// real client, with fake storage/fetch/timers. All logins and profiles are fictional.
// Run: node --test test/auth/   (from artifacts/career-mate)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { failNetwork, fakeProfile, fakeSession, flush, gate, mountAuth, reply } from './harness.mjs';

const profileCall = (env, session) =>
  env.fetch.calls.find((c) => c.url.endsWith('/profile') && c.auth === `Bearer ${session.access_token}`);

/** Sign in through the provider and answer that login's profile request. */
async function signInAs(env, session, label) {
  const done = env.value().signIn(session);
  await flush();
  reply(profileCall(env, session), 200, fakeProfile(label));
  await done;
  await flush();
}

/** Start the app with a saved login that is still waiting for its profile. */
async function restoreOpen(label, opts = {}) {
  const saved = fakeSession(label);
  const env = mountAuth({ stored: saved, ...opts });
  await flush();
  return { env, saved };
}

describe('a slow restore', () => {
  test('a sign-in during a slow storage read wins; the older saved login is ignored', async () => {
    const readGate = gate();
    const saved = fakeSession('A');
    const env = mountAuth({ stored: saved, readGate });
    await signInAs(env, fakeSession('B'), 'B');

    readGate.open();
    await flush();

    assert.equal(env.value().session.user_id, 'user-B');
    assert.equal(env.value().profile.profile_id, 'profile-B');
    assert.equal(env.value().hydrated, true, 'hydration still finishes');
    assert.equal(env.fetch.to('/profile').length, 1, 'no profile load starts for the older saved login');
  });

  test('signing out during a slow storage read leaves the app signed out and hydrated', async () => {
    const readGate = gate();
    const env = mountAuth({ stored: fakeSession('A'), readGate });
    await env.value().signOut();
    readGate.open();
    await flush();
    assert.equal(env.value().session, null);
    assert.equal(env.value().hydrated, true);
    assert.equal(env.fetch.to('/profile').length, 0);
  });
});

for (const [name, nextLogin] of [
  ['a different account', () => ['B', 'B']],
  ['the same account signing in again', () => ['A', 'A2']],
]) {
  describe(`a profile answer from the previous login arrives late (${name})`, () => {
    async function switched() {
      const { env, saved } = await restoreOpen('A');
      const lateCall = profileCall(env, saved); // A's restore profile load, still waiting
      assert.ok(lateCall, 'restore asked for A’s profile');
      await env.value().signOut();
      const [user, label] = nextLogin();
      const next = fakeSession(user);
      await signInAs(env, next, label);
      assert.equal(env.value().profile.profile_id, `profile-${label}`);
      return { env, lateCall, next, label };
    }

    test('a late success does not replace the new profile', async () => {
      const { env, lateCall, label } = await switched();
      reply(lateCall, 200, fakeProfile('OLD'));
      await flush();
      assert.equal(env.value().profile.profile_id, `profile-${label}`);
    });

    test('a late 404 does not clear the new profile', async () => {
      const { env, lateCall, label } = await switched();
      reply(lateCall, 404, { error: 'no profile' });
      await flush();
      assert.equal(env.value().profile.profile_id, `profile-${label}`);
      assert.equal(env.value().profileChecked, true);
    });

    test('a late 401 does not sign the new login out or get replayed under it', async () => {
      const { env, lateCall, next } = await switched();
      const before = env.fetch.calls.length;
      reply(lateCall, 401, { error: 'expired' });
      await flush();
      assert.equal(env.fetch.calls.length, before, 'nothing is re-sent under the new login');
      assert.equal(env.value().session.access_token, next.access_token);
      assert.ok(env.value().profile);
    });

    test('a late network failure does not start a retry or show "unreachable"', async () => {
      const { env, lateCall } = await switched();
      failNetwork(lateCall);
      await flush();
      assert.equal(env.value().profileUnreachable, false);
      assert.equal(env.timers.count, 0, 'no retry timer for a login that ended');
      assert.ok(env.value().profile);
    });
  });
}

describe('ordinary offline recovery still works', () => {
  test('a failed restore keeps the session and retries until the server answers', async () => {
    const { env, saved } = await restoreOpen('A');
    failNetwork(profileCall(env, saved));
    await flush();
    assert.equal(env.value().profileUnreachable, true);
    assert.equal(env.value().session.user_id, 'user-A', 'being offline never signs anyone out');
    assert.equal(env.timers.count, 1);

    await env.timers.fire();
    const retry = env.fetch.to('/profile')[1];
    assert.ok(retry, 'the retry went out');
    reply(retry, 200, fakeProfile('A'));
    await flush();
    assert.equal(env.value().profileUnreachable, false);
    assert.equal(env.value().profile.profile_id, 'profile-A');
    assert.equal(env.value().hydrated, true);
  });

  test('a queued retry does not survive a switch of login', async () => {
    const { env, saved } = await restoreOpen('A');
    failNetwork(profileCall(env, saved));
    await flush();
    assert.equal(env.timers.count, 1);

    await env.value().signOut();
    assert.equal(env.timers.count, 0, 'sign-out clears the pending retry');
    await signInAs(env, fakeSession('B'), 'B');
    await env.timers.fire();
    assert.equal(env.fetch.to('/profile').length, 2, 'only A’s first load and B’s sign-in load ever went out');
    assert.equal(env.value().profile.profile_id, 'profile-B');
  });

  test('a genuine 401 for the current login still signs it out', async () => {
    const { env, saved } = await restoreOpen('A');
    reply(profileCall(env, saved), 401, { error: 'expired' });
    await flush();
    // the client asks to refresh first; the stored login has no refresh outcome here, so it ends
    for (const call of env.fetch.to('/auth/refresh')) reply(call, 401, { error: 'revoked' });
    await flush();
    assert.equal(env.value().session, null);
  });
});

describe('a late storage write', () => {
  test('does not start a profile load for a login that has already ended', async () => {
    const writeGate = gate();
    const env = mountAuth({ writeGate });
    await flush();
    const signing = env.value().signIn(fakeSession('B')); // waits on the storage write
    await flush();
    const leaving = env.value().signOut();
    await flush();
    writeGate.open();
    await Promise.all([signing, leaving]);
    await flush();
    assert.equal(env.fetch.to('/profile').length, 0);
    assert.equal(env.value().session, null);
    assert.equal(env.store.value, null);
    const restarted = mountAuth({ stored: JSON.parse(env.store.value) });
    await flush();
    assert.equal(restarted.value().session, null);
    assert.equal(restarted.fetch.to('/profile').length, 0);
  });

  test('a delayed delete cannot erase the next login on restart', async () => {
    const deleteGate = gate();
    const env = mountAuth({ stored: fakeSession('A'), deleteGate });
    await flush();
    const leaving = env.value().signOut();
    await flush();
    const next = fakeSession('B');
    const signing = env.value().signIn(next);
    await flush();
    deleteGate.open();
    await leaving;
    await flush();
    reply(profileCall(env, next), 200, fakeProfile('B'));
    await signing;
    const restarted = mountAuth({ stored: JSON.parse(env.store.value) });
    await flush();
    assert.equal(restarted.value().session?.access_token, next.access_token);
    assert.ok(profileCall(restarted, next));
  });

  test('a failed save does not poison a later restore of the valid login', async () => {
    const saved = fakeSession('A');
    const writeGate = gate();
    const env = mountAuth({ stored: saved, writeGate });
    await flush();
    writeGate.promise = writeGate.promise.then(() => { throw new Error('save failed'); });
    const signing = assert.rejects(env.value().signIn(fakeSession('A')), /save failed/);
    writeGate.open();
    await signing;
    const restored = env.remount();
    await flush();
    assert.equal(restored.value.session?.access_token, saved.access_token);
    assert.equal(JSON.parse(env.store.value).access_token, saved.access_token);
  });

  test('a genuine profile 401 rejects sign-in even when sign-out advances the login', async () => {
    const env = mountAuth();
    await flush();
    const next = fakeSession('A', { refresh_token: null });
    const rejected = assert.rejects(env.value().signIn(next), e => e.status === 401);
    await flush();
    reply(profileCall(env, next), 401, { error: 'expired' });
    await rejected;
    await flush();
    assert.equal(env.value().session, null);
  });

  test('a failed delete cannot restore a signed-out session on provider remount', async () => {
    const deleteGate = gate();
    const env = mountAuth({ stored: fakeSession('A'), deleteGate });
    await flush();
    deleteGate.promise = deleteGate.promise.then(() => { throw new Error('delete failed'); });
    const leaving = assert.rejects(env.value().signOut(), /delete failed/);
    deleteGate.open();
    await leaving;
    const restored = env.remount();
    await flush();
    assert.equal(restored.value.session, null);
    assert.equal(restored.value.hydrated, true);
    assert.equal(env.fetch.to('/profile').length, 1);
  });

  test('a failed save reports the error but still allows sign-out to clear storage', async () => {
    const writeGate = gate();
    const env = mountAuth({ stored: fakeSession('A'), writeGate });
    await flush();
    writeGate.promise = writeGate.promise.then(() => { throw new Error('save failed'); });
    const signing = assert.rejects(env.value().signIn(fakeSession('B')), /save failed/);
    const leaving = env.value().signOut();
    writeGate.open();
    await Promise.all([signing, leaving]);
    assert.equal(env.store.value, null);
  });
});

describe('a signed-in request that finishes after the login changed', () => {
  test('a late 401 for the old login does not replay the CV or sign the next login out', async () => {
    const { env, saved } = await restoreOpen('A');
    reply(profileCall(env, saved), 200, fakeProfile('A'));
    await flush();

    const sending = Promise.race([
      env.api.pasteProfile('# Fictional CV A').then(() => 'done', (e) => e.name),
      new Promise((resolve) => setTimeout(() => resolve('HUNG'), 400)),
    ]);
    await flush();
    const sent = env.fetch.to('/profile/paste');
    assert.equal(sent.length, 1);

    await env.value().signOut();
    const next = fakeSession('B');
    await signInAs(env, next, 'B');

    reply(sent[0], 401, { error: 'expired' });
    assert.equal(await sending, 'StaleLoginError');
    await flush();
    assert.equal(env.fetch.to('/profile/paste').length, 1, 'the CV was sent once, never under the next login');
    assert.equal(env.value().session.access_token, next.access_token, 'the next login stays signed in');
    assert.equal(env.value().profile.profile_id, 'profile-B');
  });
});
