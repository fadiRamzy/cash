// Concurrent device registration vs. admin dashboard saves. No dependencies:
//   node --test .github/tests/dashboard-concurrency.test.js
// (Kept under .github/ so the Pages workflow does not publish it.)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const html = fs.readFileSync(path.join(__dirname, '../../admin/dashboard.html'), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');

const dev = (n, extra) => ({ username: 'user' + n, deviceId: 'd' + n, status: 'enabled', enabled: true, note: 'عربي', ...extra });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const response = (status, body) => ({
  ok: status < 300, status, headers: { get: () => null },
  json: async () => body, text: async () => JSON.stringify(body),
});

// Stand-in for GitHub: a PUT succeeds only with the sha of the current file.
function github(initial) {
  const server = { puts: 0, conflicts: 0, beforePut: null };
  const sha = () => crypto.createHash('sha1').update(server.text).digest('hex');
  server.write = (data) => { server.text = JSON.stringify(data, null, 2); };
  server.read = () => JSON.parse(server.text);
  server.register = (d) => { const f = server.read(); f.devices.push(d); server.write(f); };
  server.write(initial);
  server.fetch = async (url, options = {}) => {
    if (url.includes('users.json')) return response(200, { sha: 'u', content: Buffer.from('{}').toString('base64') });
    if (url.includes('/issues')) return response(200, []);
    if (options.method === 'PUT') {
      server.puts++;
      if (server.beforePut) server.beforePut();
      const body = JSON.parse(options.body);
      if (body.sha !== sha()) { server.conflicts++; return response(409, { message: 'devices.json does not match' }); }
      server.text = Buffer.from(body.content, 'base64').toString('utf8');
      return response(200, { content: { sha: sha() } });
    }
    const bytes = Buffer.from(server.text);
    return response(200, { sha: sha(), size: bytes.length, encoding: 'base64', content: bytes.toString('base64') });
  };
  return server;
}

async function dashboard(server) {
  const elements = {};
  const element = () => ({
    value: '', textContent: '', innerHTML: '', className: '', style: {}, dataset: {}, disabled: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, appendChild() {}, setAttribute() {}, removeAttribute() {}, focus() {},
    querySelector: () => element(), querySelectorAll: () => [],
  });
  const $ = (id) => (elements[id] = elements[id] || element());
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const context = {
    document: { getElementById: $, querySelector: () => element(), querySelectorAll: () => [], createElement: element, addEventListener() {}, body: element(), hidden: false },
    localStorage: store, sessionStorage: store, fetch: server.fetch, confirm: () => true, console,
    setTimeout: (f) => setTimeout(f, 1), clearTimeout, setInterval: () => 0, clearInterval() {},
    atob, btoa, escape, unescape, encodeURIComponent, decodeURIComponent, addEventListener() {},
  };
  context.window = context;
  vm.runInNewContext(script, context);
  Object.assign($('owner'), { value: 'o' });
  Object.assign($('repo'), { value: 'r' });
  Object.assign($('token'), { value: 't' });
  $('maxDevices').value = '3';
  context.connectGitHub();
  await wait(50);
  assert.match($('connectionMsg').textContent, /تم الاتصال/);
  return { window: context, $, message: () => $('connectionMsg').textContent + $('modalDeviceMsg').textContent };
}

const start = () => github({ maxDevices: 3, devices: [dev(1), dev(2)] });
const ids = (server) => server.read().devices.map((d) => d.deviceId);
const actions = {
  'save limit': (d) => { d.$('maxDevices').value = '5'; d.window.saveMaxDevices(); },
  disable: (d) => d.window.toggleDeviceStatus('user1', 'd1', 'disabled'),
  remove: (d) => d.window.removeDevice('user2', 'd2'),
};
const expected = {
  'save limit': (f) => assert.strictEqual(f.maxDevices, 5),
  disable: (f) => assert.strictEqual(f.devices.find((d) => d.deviceId === 'd1').status, 'disabled'),
  remove: (f) => assert.ok(!f.devices.some((d) => d.deviceId === 'd2')),
};

for (const [name, act] of Object.entries(actions)) {
  for (const when of ['after the dashboard loaded', 'between the save read and write']) {
    test(`${name}: keeps a device registered ${when}`, async () => {
      const server = start();
      const dash = await dashboard(server);
      if (when === 'after the dashboard loaded') server.register(dev(3));
      else server.beforePut = () => { server.beforePut = null; server.register(dev(3)); };
      act(dash);
      await wait(100);
      assert.ok(ids(server).includes('d3'), 'new registration was lost');
      expected[name](server.read());
      assert.strictEqual(server.read().devices.find((d) => d.deviceId === 'd3').note, 'عربي');
      assert.strictEqual(server.conflicts, when === 'after the dashboard loaded' ? 0 : 1);
      assert.match(dash.message(), /بنجاح/);
    });
  }

  test(`${name}: gives up with an error if the file keeps changing`, async () => {
    const server = start();
    const dash = await dashboard(server);
    let n = 10;
    server.beforePut = () => server.register(dev(n++));
    act(dash);
    await wait(200);
    assert.strictEqual(server.puts, 5);
    assert.strictEqual(server.conflicts, 5);
    assert.deepStrictEqual(ids(server), ['d1', 'd2', 'd10', 'd11', 'd12', 'd13', 'd14']);
    assert.strictEqual(server.read().maxDevices, 3);
    assert.match(dash.message(), /فشل/);
  });
}

test('disable and remove keep a newer device limit', async () => {
  for (const name of ['disable', 'remove']) {
    const server = start();
    const dash = await dashboard(server);
    server.write({ ...server.read(), maxDevices: 7 });
    actions[name](dash);
    await wait(100);
    assert.strictEqual(server.read().maxDevices, 7);
  }
});

test('disabling a device removed elsewhere reports an error and writes nothing', async () => {
  const server = start();
  const dash = await dashboard(server);
  server.write({ maxDevices: 3, devices: [dev(2)] });
  actions.disable(dash);
  await wait(100);
  assert.strictEqual(server.puts, 0);
  assert.match(dash.message(), /فشل/);
});

test('two quick dashboard actions both apply', async () => {
  const server = start();
  const dash = await dashboard(server);
  actions.disable(dash);
  actions.remove(dash);
  await wait(200);
  assert.deepStrictEqual(ids(server), ['d1']);
  assert.strictEqual(server.read().devices[0].status, 'disabled');
});
