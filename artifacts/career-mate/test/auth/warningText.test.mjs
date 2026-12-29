import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from './harness.mjs';

const { warningText, splitWarnings } = run('lib/warningText.ts', {});

test('the chat shows every warning, not just the first', () => {
  assert.equal(warningText([]), null);
  assert.equal(warningText(undefined), null);
  assert.equal(warningText(['A']), 'One thing to check: A');
  const two = warningText(['Check the 30%', 'Check the duty']);
  assert.match(two, /^2 things to check/);
  assert.match(two, /Check the 30%/);
  assert.match(two, /Check the duty/);
});

test('only reworded lines are tucked away; figures and qualifications are not', () => {
  const wording = ['Check this line, it mentions graduates, which isn\'t in your CV: "Mentored graduates"', 'Add supporting evidence for Led a team to your profile or remove it.'];
  const facts = ['Check "30%" against your profile.', 'Verify this qualification in your profile: CPA', 'Check this line, it mentions unconfirmed role for this wording, which isn\'t in your CV: "x"'];
  const out = splitWarnings([...wording, ...facts]);
  assert.deepEqual([...out.wording], wording);
  assert.deepEqual([...out.facts], facts);
});
