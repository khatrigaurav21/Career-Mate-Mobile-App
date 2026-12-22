import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './harness.mjs';

test('Android saves a fresh PDF only within the initiating login', async () => {
  let generation = 1, bytes = '%PDF-example', signOut = false;
  const writes = [], alerts = [];
  const folder = { createFile: name => ({ write: data => writes.push([name, data.length]) }) };
  const Directory = { pickDirectoryAsync: async () => folder };
  const { savePdf } = run('lib/savePdf.ts', {
    'react-native': { Alert: { alert: title => alerts.push(title) }, Platform: { OS: 'android' } },
    'expo-file-system': { Directory },
    './api': {
      api: { getJob: async () => ({ title: 'Test' }) },
      currentLoginGeneration: () => generation,
      getDocumentUrl: () => 'https://example.test/fresh',
      openWithExpoFetch: async () => {
        if (signOut) generation++;
        return { ok: true, arrayBuffer: async () => Buffer.from(bytes) };
      },
    },
  });
  await savePdf('one','cv');
  bytes = '<html>';
  await savePdf('one','cv');
  bytes = '%PDF-example';
  signOut = true;
  await savePdf('one','cover');
  Directory.pickDirectoryAsync = async () => { throw Error('cancelled'); };
  await savePdf('one','cv');
  assert.deepEqual(writes,[['Test-CV.pdf',12]]);
  assert.deepEqual(alerts,['PDF saved','PDF not saved']);
});

test('structured rows take precedence over stale report text', () => {
  const { summariseMatch } = run('lib/reportSummary.ts', { '@/lib/reportParse': {} });
  const row = { kind: 'partial', detail: 'Confirm', requirement: 'Suppliers' };
  const result = summariseMatch('old',[row]);
  assert.deepEqual(result.gaps,[row]);
  assert.equal(result.counts.partial,1);
});
