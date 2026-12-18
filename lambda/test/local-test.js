// Offline test: parses the fixture, then runs each intent through the real handler with fetch mocked.
// Run: npm test
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, 'fixture.html'), 'utf8');
global.fetch = async () => ({ ok: true, status: 200, text: async () => html });

const { parse } = require('../scraper');
const { skill } = require('../index');

const data = parse(html);
assert.deepStrictEqual(Object.keys(data), ['PS1', 'PS3', 'PS4']);
assert.strictEqual(data.PS1.lastChecked, '11:08:58 a.m.');
assert.deepStrictEqual(data.PS1.levels['2'], { paybyspace: 1, purple: 82 });
assert.deepStrictEqual(data.PS3.levels['1'], { purple: 23, paybyspace: 27 });
assert.strictEqual(data.PS4.levels['5'].gold, 248);
console.log('parser OK\n');

function request(intent, slots = {}) {
  const s = {};
  for (const [name, { value, id }] of Object.entries(slots)) {
    s[name] = { name, value };
    if (id) s[name].resolutions = { resolutionsPerAuthority: [{ status: { code: 'ER_SUCCESS_MATCH' }, values: [{ value: { id } }] }] };
  }
  return {
    version: '1.0',
    session: { new: true, sessionId: 's', application: { applicationId: 'a' }, user: { userId: 'u' } },
    context: { System: { application: { applicationId: 'a' }, user: { userId: 'u' }, apiEndpoint: 'https://api.amazonalexa.com' } },
    request: intent === 'LaunchRequest'
      ? { type: 'LaunchRequest', requestId: 'r', locale: 'en-US', timestamp: new Date().toISOString() }
      : { type: 'IntentRequest', requestId: 'r', locale: 'en-US', timestamp: new Date().toISOString(), intent: { name: intent, slots: s } },
  };
}

const cases = [
  ['LaunchRequest'],
  ['GarageIntent'],
  ['GarageIntent', { garage: { value: 'garage three', id: 'PS3' } }],
  ['GarageIntent', { garage: { value: 'p s one', id: 'PS1' }, level: { value: '2' } }],
  ['PermitIntent', { permit: { value: 'orange', id: 'orange' } }],
  ['PermitIntent', { permit: { value: 'visitor', id: 'paybyspace' } }],
];

(async () => {
  for (const [intent, slots] of cases) {
    const res = await skill.invoke(request(intent, slots));
    const label = intent + (slots ? ' ' + JSON.stringify(Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, v.value]))) : '');
    console.log(`> ${label}\n  ${res.response.outputSpeech.ssml.replace(/<\/?speak>/g, '')}\n`);
  }
})();
