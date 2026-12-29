import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

// Loads lib/errorReporting.ts with a stand-in Sentry and returns its options.
function sentryOptions() {
  const source = readFileSync(new URL('../../lib/errorReporting.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  let options;
  const sentry = { init: (o) => { options = o; }, captureException() {}, setUser() {}, wrap: (c) => c };
  const module = { exports: {} };
  new Function('module', 'exports', 'require', 'process', '__DEV__', js)(
    module, module.exports, () => sentry, { env: { EXPO_PUBLIC_SENTRY_DSN: 'https://x@example.com/1' } }, false);
  module.exports.initErrorReporting();
  return options;
}

const SECRET = 'Reduced onboarding time by 30% at Harbour Freight';

test('CV and job text never leaves in an error report', () => {
  const { beforeSend } = sentryOptions();
  const event = beforeSend({
    message: SECRET,
    logentry: { message: SECRET },
    extra: { draft: SECRET },
    contexts: { response: { body: SECRET }, os: { name: 'iOS' } },
    request: { url: 'https://api.example.com/cv?text=' + encodeURIComponent(SECRET), data: SECRET, headers: { Authorization: SECRET } },
    user: { id: 'u1', email: 'alex.sample@example.com' },
    breadcrumbs: [{ category: 'ui.click', message: SECRET, data: { label: SECRET } }],
    exception: { values: [
      { type: 'ApiError', value: 'Document not saved. "' + SECRET + '"', stacktrace: { frames: [{ filename: 'api.ts', lineno: 12, vars: { text: SECRET } }] } },
      { type: 'SyntaxError', value: SECRET },
    ] },
  });
  const sent = JSON.stringify(event);
  assert.ok(!sent.includes('onboarding'), sent);
  assert.ok(!sent.includes('alex.sample'), sent);
});

test('error reports keep what is needed to find the bug', () => {
  const event = sentryOptions().beforeSend({
    contexts: { os: { name: 'iOS' }, device: { model: 'iPhone' }, app: { app_version: '1.0.0' } },
    user: { id: 'u1' },
    exception: { values: [{ type: 'TypeError', value: 'x', stacktrace: { frames: [{ filename: 'chat.tsx', lineno: 40, function: 'send' }] } }] },
  });
  assert.equal(event.exception.values[0].type, 'TypeError');
  assert.equal(event.exception.values[0].stacktrace.frames[0].lineno, 40);
  assert.equal(event.contexts.os.name, 'iOS');
  assert.equal(event.contexts.device.model, 'iPhone');
  assert.equal(event.user.id, 'u1');
});
