const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isValidCursorApiKey,
  isValidAgentApiKey,
  isGrokApiKey,
  getAgentProvider,
  normalizeCursorApiKey,
} = require('../electron/env-config');

test('validates cursor api key shape', () => {
  assert.equal(isValidCursorApiKey('short'), false);
  assert.equal(isValidCursorApiKey('обнови ключ пожалуйста!!!!!!!'), false);
  assert.equal(isValidCursorApiKey('crsr_' + 'a'.repeat(40)), true);
  assert.equal(isValidCursorApiKey('key_' + 'b'.repeat(40)), true);
});

test('normalize cursor api key strips whitespace and env line', () => {
  const raw = 'crsr_' + 'x'.repeat(40);
  assert.equal(normalizeCursorApiKey(`  ${raw}\n `), raw);
  assert.equal(normalizeCursorApiKey(`CURSOR_API_KEY=${raw}`), raw);
  assert.equal(
    normalizeCursorApiKey('crsr_' + 'y'.repeat(20) + '\n' + 'y'.repeat(20)),
    'crsr_' + 'y'.repeat(40),
  );
});

test('grok_ is new Cursor dashboard key format', () => {
  const grok = 'grok_' + 'a'.repeat(50);
  assert.equal(isGrokApiKey(grok), true);
  assert.equal(isValidAgentApiKey(grok), true);
  assert.equal(getAgentProvider(grok), 'cursor');
});
