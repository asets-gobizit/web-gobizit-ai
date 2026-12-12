'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'wv-site-greeting.js'), 'utf8');
const SKIP_PREFIXES = ['survey/', '_to_delete/', 'wp-content/'];
const SCRIPT_TAG = '<script src="/wv-site-greeting.js" defer></script>';
const ENDPOINT = 'https://wv-greetings-714119021.development.catalystserverless.com/server/wv-greeting/message';

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function makeNode(tag) {
  return {
    tag,
    id: '',
    className: '',
    type: '',
    href: '',
    target: '',
    rel: '',
    children: [],
    setAttribute() {},
    getAttribute() {
      return null;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    addEventListener() {}
  };
}

function collect(node, pred, acc = []) {
  if (pred(node)) acc.push(node);
  if (node.children) {
    for (const child of node.children) collect(child, pred, acc);
  }
  return acc;
}

function run(code, { host, pathname, search = '', cookie = '', meta = '', storage, clock, ready, response, chatwindow = true }) {
  const fetches = [];
  const timers = [];
  const infoCalls = [];
  const session = storage || new Map();
  const originalReady = ready || function originalReady() {};
  const head = makeNode('head');
  const body = makeNode('body');
  const salesiq = {
    ready: originalReady,
    visitor: {
      uniqueuserid() {
        return '';
      },
      info(payload) {
        infoCalls.push(payload);
      }
    }
  };
  if (chatwindow) salesiq.chatwindow = { visible() {} };
  const sandbox = {
    location: { hostname: host, pathname, search },
    sessionStorage: {
      getItem(key) {
        return session.has(key) ? session.get(key) : null;
      },
      setItem(key, value) {
        session.set(key, String(value));
      }
    },
    document: {
      cookie,
      head,
      body,
      documentElement: makeNode('html'),
      visibilityState: 'visible',
      querySelector(sel) {
        if (sel === 'meta[name="wv-greeting"]' && meta) {
          return { getAttribute: () => meta };
        }
        return null;
      },
      getElementById() {
        return null;
      },
      createElement(tag) {
        return makeNode(tag);
      },
      createTextNode(text) {
        return { text };
      },
      addEventListener() {}
    },
    fetch(url, opts) {
      fetches.push({ url, opts });
      const status = response ? response.status : 204;
      const bodyJson = response ? response.body : null;
      return Promise.resolve({
        status,
        json() {
          return Promise.resolve(bodyJson);
        }
      });
    },
    setTimeout(fn, ms) {
      timers.push({ fn, ms });
      return timers.length;
    },
    URLSearchParams,
    $zoho: { salesiq }
  };
  sandbox.window = sandbox;
  sandbox.Date = { now: () => clock };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'wv-site-greeting.js' });
  return { fetches, timers, session, infoCalls, sandbox, originalReady, body };
}

test('greeting script draws a bubble from GET /message and does not call SalesIQ proactive', () => {
  assert.match(source, /var ENDPOINT = 'https:\/\/wv-greetings-714119021\.development\.catalystserverless\.com\/server\/wv-greeting\/message';/);
  assert.match(source, /var WAIT_MS = 180000;/);
  assert.match(source, /var TEST_WAIT_MS = 15000;/);
  assert.match(source, /var ALLOWED_HOSTS = \['gobizit\.ai', 'www\.gobizit\.ai'\];/);
  assert.match(source, /method: 'GET'/);
  assert.match(source, /credentials: 'omit'/);
  assert.match(source, /data\.ok !== true/);
  assert.match(source, /chatwindow\.visible\('show'\)/);
  assert.doesNotMatch(source, /\/greet/);
  assert.doesNotMatch(source, /method:\s*'POST'/);
  assert.doesNotMatch(source, /zldtFromCookie/);
  assert.doesNotMatch(source, /uniqueuserid/);
  assert.doesNotMatch(source, /document\.cookie/);
  assert.doesNotMatch(source, /\buvid\b/);
  assert.doesNotMatch(source, /\.innerHTML/);
  assert.doesNotMatch(source, /vercel\.app/);
  assert.doesNotMatch(source, /survey\.gobizit\.ai/);
});

test('every gobizit.ai page loads the script once, after SalesIQ and without editing the widget', () => {
  const pages = walk(root);
  assert.ok(pages.length > 60);
  for (const file of pages) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const html = fs.readFileSync(file, 'utf8');
    const tags = html.split(SCRIPT_TAG).length - 1;
    if (SKIP_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
      assert.equal(tags, 0, rel);
      continue;
    }
    assert.equal(tags, 1, rel);
    assert.equal(html.includes(`${SCRIPT_TAG}\n</body>`), true, rel);
    const start = html.indexOf('<!-- Zoho SalesIQ -->');
    if (start !== -1) {
      const end = html.indexOf('<!-- /Zoho SalesIQ -->', start);
      const block = html.slice(start, end + '<!-- /Zoho SalesIQ -->'.length);
      assert.equal(block.includes('wv-site-greeting'), false, rel);
      assert.equal((block.match(/id="zsiqscript"/g) || []).length, 1, rel);
      assert.match(block, /src="https:\/\/salesiq\.zohopublic\.com\/widget\?wc=siqaea3e08bb371e4b7e753ce6dcff9b12e70b4bf87fe699ac62ef491a1f46b447b"/);
    }
  }
});

test('middleware is not involved in loading the greeting', () => {
  const middleware = fs.readFileSync(path.join(root, 'middleware.js'), 'utf8');
  assert.equal(middleware.includes('wv-site-greeting'), false);
  assert.equal(middleware.includes('wv-greeting'), false);
});

test('a full page load records first-seen once and fetches the current page when the wait elapses', async () => {
  const storage = new Map();
  let originalCalled = false;
  const home = run(source, {
    host: 'gobizit.ai',
    pathname: '/',
    storage,
    clock: 1_000,
    ready() {
      originalCalled = true;
    }
  });
  assert.equal(storage.get('wv_site_first_seen'), '1000');
  assert.equal(home.fetches.length, 0);
  assert.equal(home.timers.length, 1);
  assert.equal(home.timers[0].ms, 180_000);
  assert.notEqual(home.sandbox.$zoho.salesiq.ready, home.originalReady);
  home.sandbox.$zoho.salesiq.ready();
  assert.equal(originalCalled, true);

  const moved = run(source, {
    host: 'www.gobizit.ai',
    pathname: '/contact-us/',
    storage,
    clock: 61_000
  });
  assert.equal(storage.get('wv_site_first_seen'), '1000');
  assert.equal(moved.fetches.length, 0);
  assert.equal(moved.timers[0].ms, 120_000);

  const due = run(source, {
    host: 'gobizit.ai',
    pathname: '/es/solutions/website-building/',
    search: '',
    cookie: 'other=1; kiwicrm-_zldt=uvid-es',
    meta: 'Hola',
    storage,
    clock: 181_000,
    response: {
      status: 200,
      body: {
        ok: true,
        lang: 'es',
        message: 'Hola https://gobizit.zohobookings.com/free.'
      }
    }
  });
  assert.equal(due.fetches.length, 1);
  const url = new URL(due.fetches[0].url);
  assert.equal(`${url.origin}${url.pathname}`, ENDPOINT);
  assert.equal(url.searchParams.get('host'), 'gobizit.ai');
  assert.equal(url.searchParams.get('path'), '/es/solutions/website-building/');
  assert.equal(due.fetches[0].opts.method, 'GET');
  assert.equal(due.fetches[0].opts.mode, 'cors');
  assert.equal(due.fetches[0].opts.credentials, 'omit');
  assert.equal(due.fetches[0].opts.body, undefined);
  assert.equal(JSON.stringify(due.fetches[0]).includes('uvid-es'), false);
  assert.equal(JSON.stringify(due.infoCalls), JSON.stringify([{ wv_greeting: 'Hola' }]));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(storage.get('wv_greet_sent'), '1');
  assert.equal(due.body.children.length, 1);
  assert.equal(due.body.children[0].id, 'wv-lucy-bubble');
  const anchors = collect(due.body, (node) => node.tag === 'a');
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].href, 'https://gobizit.zohobookings.com/free');
  assert.equal(anchors[0].target, '_blank');
  assert.equal(anchors[0].rel, 'noopener');
  const labels = collect(due.body, (node) => node.text).map((node) => node.text);
  assert.equal(labels.includes('Chatear con Lucy'), true);
  assert.equal(labels.includes('Asistente de IA'), true);

  const again = run(source, {
    host: 'gobizit.ai',
    pathname: '/solutions/ai-website-assistant/',
    cookie: 'kiwicrm-_zldt=uvid-es',
    storage,
    clock: 200_000,
    response: {
      status: 200,
      body: { ok: true, lang: 'en', message: 'Should not show' }
    }
  });
  assert.equal(again.fetches.length, 0);
  assert.equal(again.body.children.length, 0);
});

test('an unmapped page does not count as shown, so a later mapped page can still greet', async () => {
  const storage = new Map();
  storage.set('wv_site_first_seen', '1000');
  const unmapped = run(source, {
    host: 'gobizit.ai',
    pathname: '/',
    storage,
    clock: 200_000
  });
  assert.equal(unmapped.fetches.length, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(storage.has('wv_greet_sent'), false);
  assert.equal(unmapped.body.children.length, 0);

  const mapped = run(source, {
    host: 'gobizit.ai',
    pathname: '/contact-us/',
    storage,
    clock: 210_000,
    response: {
      status: 200,
      body: { ok: true, lang: 'en', message: 'Hi there' }
    }
  });
  assert.equal(mapped.fetches.length, 1);
  assert.equal(new URL(mapped.fetches[0].url).searchParams.get('path'), '/contact-us/');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(storage.get('wv_greet_sent'), '1');
  const labels = collect(mapped.body, (node) => node.text).map((node) => node.text);
  assert.equal(labels.includes('Chat with Lucy'), true);
});

test('a response without a usable message does not draw a bubble', async () => {
  for (const body of [
    { ok: false, lang: 'en', message: 'nope' },
    { lang: 'en', message: 'missing ok' },
    { ok: true, lang: 'en', message: '' },
    { ok: true, lang: 'en', message: 'x'.repeat(601) },
    null
  ]) {
    const storage = new Map();
    storage.set('wv_site_first_seen', '1000');
    const result = run(source, {
      host: 'gobizit.ai',
      pathname: '/contact-us/',
      storage,
      clock: 200_000,
      response: { status: 200, body }
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(storage.has('wv_greet_sent'), false, JSON.stringify(body));
    assert.equal(result.body.children.length, 0, JSON.stringify(body));
  }
});

test('the test query uses a 15 second wait and an opened chat suppresses the greeting', () => {
  const storage = new Map();
  storage.set('wv_site_first_seen', '1000');
  const early = run(source, {
    host: 'gobizit.ai',
    pathname: '/contact-us/',
    search: '?wv_catalyst=1',
    storage,
    clock: 10_000
  });
  assert.equal(early.fetches.length, 0);
  assert.equal(early.timers[0].ms, 6_000);

  const opened = new Map();
  opened.set('wv_site_first_seen', '1000');
  opened.set('wv_chat_opened', '1');
  const skipped = run(source, {
    host: 'gobizit.ai',
    pathname: '/contact-us/',
    search: '?wv_catalyst=1',
    storage: opened,
    clock: 30_000,
    response: { status: 200, body: { ok: true, lang: 'en', message: 'Hi' } }
  });
  assert.equal(skipped.fetches.length, 0);
});

test('survey and preview hosts do not schedule or fetch', () => {
  for (const host of ['survey.gobizit.ai', 'web-gobizit-ai-git-cursor-salesiq-site-greeting-dad2-gobizit.vercel.app']) {
    const storage = new Map();
    const result = run(source, {
      host,
      pathname: '/contact-us/',
      cookie: 'kiwicrm-_zldt=should-not-send',
      storage,
      clock: 500_000
    });
    assert.equal(result.fetches.length, 0, host);
    assert.equal(result.timers.length, 0, host);
    assert.equal(storage.has('wv_site_first_seen'), false, host);
  }
});

test('a local-only preview host allowlist gets the current path (not committed)', () => {
  const previewHost = 'web-gobizit-ai-git-cursor-salesiq-site-greeting-dad2-gobizit.vercel.app';
  const patched = source.replace(
    "var ALLOWED_HOSTS = ['gobizit.ai', 'www.gobizit.ai'];",
    `var ALLOWED_HOSTS = ['gobizit.ai', 'www.gobizit.ai', '${previewHost}'];`
  );
  assert.notEqual(patched, source);

  const storage = new Map();
  storage.set('wv_site_first_seen', '1000');
  const early = run(patched, {
    host: previewHost,
    pathname: '/',
    storage,
    clock: 10_000
  });
  assert.equal(early.fetches.length, 0);
  assert.equal(storage.get('wv_site_first_seen'), '1000');

  const due = run(patched, {
    host: previewHost,
    pathname: '/es/contact-us/',
    cookie: 'portal-_zldt=preview-uvid',
    storage,
    clock: 181_000
  });
  assert.equal(due.fetches.length, 1);
  const url = new URL(due.fetches[0].url);
  assert.equal(url.searchParams.get('host'), previewHost);
  assert.equal(url.searchParams.get('path'), '/es/contact-us/');
  assert.equal(due.fetches[0].opts.method, 'GET');
  assert.equal(due.fetches[0].opts.credentials, 'omit');
  assert.equal(due.fetches[0].opts.body, undefined);
  assert.equal(JSON.stringify(due.fetches[0]).includes('preview-uvid'), false);
  assert.equal(source.includes(previewHost), false);
});
