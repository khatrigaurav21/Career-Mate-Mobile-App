import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from './harness.mjs';

const { warningText } = run('lib/warningText.ts', {});

test('the chat shows every warning, not just the first', () => {
  assert.equal(warningText([]), null);
  assert.equal(warningText(undefined), null);
  assert.equal(warningText(['A']), 'One thing to check: A');
  const two = warningText(['Check the 30%', 'Check the duty']);
  assert.match(two, /^2 things to check/);
  assert.match(two, /Check the 30%/);
  assert.match(two, /Check the duty/);
});
