const test = require('node:test');
const assert = require('node:assert/strict');
const { isNewer, pickMacAsset } = require('../electron/update-check');

test('isNewer versions', () => {
  assert.equal(isNewer('2.3.0', '2.2.1'), true);
  assert.equal(isNewer('2.2.1', '2.3.0'), false);
  assert.equal(isNewer('2.2.1', '2.2.1'), false);
});

test('pickMacAsset prefers arm64 dmg', () => {
  const assets = [
    { name: 'Dev.Agent-2.3.0-x64.dmg', browser_download_url: 'https://a/x.dmg', size: 1 },
    { name: 'Dev.Agent-2.3.0-arm64.dmg', browser_download_url: 'https://a/arm.dmg', size: 2 },
  ];
  const picked = pickMacAsset(assets, 'arm64');
  assert.equal(picked.name, 'Dev.Agent-2.3.0-arm64.dmg');
});

test('pickMacAsset prefers arm64-mac zip for auto-install', () => {
  const assets = [
    { name: 'Dev.Agent-2.3.1-arm64.dmg', browser_download_url: 'https://a/arm.dmg', size: 1 },
    { name: 'Dev.Agent-2.3.1-arm64-mac.zip', browser_download_url: 'https://a/arm.zip', size: 2 },
  ];
  const picked = pickMacAsset(assets, 'arm64');
  assert.equal(picked.name, 'Dev.Agent-2.3.1-arm64-mac.zip');
});
