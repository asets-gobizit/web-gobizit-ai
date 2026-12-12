/**
 * gobizit.ai site greeting bubble from Lucy (deploy as https://gobizit.ai/wv-site-greeting.js).
 *
 * v2 (12 Dec 2026): NO SalesIQ REST proactive call any more. The old flow opened chats owned by the
 * authorising operator (Neo Anderson), so replies got stuck. This version only DRAWS a small
 * greeting card; when the visitor clicks it, the normal SalesIQ widget opens and the visitor starts a
 * normal visitor-initiated chat, which Lucy (Zia Agent) answers.
 *
 * Rules kept from v1 (Danny, 18-19 Nov 2026):
 *   - Greet only after more than 3 minutes on the WEBSITE (any pages), counted in sessionStorage.
 *   - The text is looked up for the page the visitor is on NOW (EN pages get EN, /es/ pages get ES).
 *   - One greeting per visit.
 *   - Test shortcut: add ?wv_catalyst=1 to use a 15-second wait instead of 180 s.
 *   - <meta name="wv-greeting"> is still copied into SalesIQ visitor info when present.
 *
 * Flow: GET <ENDPOINT>?host=&path= (Catalyst wv-greeting /message) -> 200 {message,lang} | 204 unmapped.
 * The browser sends only host and path. It never holds tokens and never sends greeting text.
 * No visitor id, cookie or personal data is read or sent.
 */
(function () {
  'use strict';

  // Catalyst wv-greeting function, route /message.
  var ENDPOINT = 'https://wv-greetings-714119021.development.catalystserverless.com/server/wv-greeting/message';

  var WAIT_MS = 180000;
  var TEST_WAIT_MS = 15000;
  var TEST_PARAM = 'wv_catalyst';
  var FIRST_SEEN_KEY = 'wv_site_first_seen';
  var SENT_KEY = 'wv_greet_sent';
  var OPENED_KEY = 'wv_chat_opened';
  var ALLOWED_HOSTS = ['gobizit.ai', 'www.gobizit.ai'];
  var BUBBLE_ID = 'wv-lucy-bubble';
  var STYLE_ID = 'wv-lucy-bubble-style';
  var MAX_MESSAGE_CHARS = 600;

  var TEXT = {
    en: { cta: 'Chat with Lucy', close: 'Close', role: 'AI assistant', label: 'Message from Lucy' },
    es: { cta: 'Chatear con Lucy', close: 'Cerrar', role: 'Asistente de IA', label: 'Mensaje de Lucy' }
  };

  function allowedHost(host) {
    host = String(host || '').toLowerCase();
    for (var i = 0; i < ALLOWED_HOSTS.length; i++) {
      if (ALLOWED_HOSTS[i] === host) return true;
    }
    return false;
  }

  function storageGet(key) {
    try { return window.sessionStorage ? sessionStorage.getItem(key) : null; } catch (err) { return null; }
  }

  function storageSet(key, value) {
    try { if (window.sessionStorage) sessionStorage.setItem(key, value); } catch (err) {}
  }

  function firstSeen() {
    var existing = storageGet(FIRST_SEEN_KEY);
    if (existing) {
      var parsed = parseInt(existing, 10);
      if (parsed > 0) return parsed;
    }
    var now = Date.now();
    storageSet(FIRST_SEEN_KEY, String(now));
    return now;
  }

  function waitMs() {
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.get(TEST_PARAM) === '1') return TEST_WAIT_MS;
    } catch (err) {}
    return WAIT_MS;
  }

  function currentHost() { return (window.location.hostname || '').toLowerCase(); }
  function currentPath() { return window.location.pathname || '/'; }

  function alreadyShown() { return storageGet(SENT_KEY) === '1'; }
  function markShown() { storageSet(SENT_KEY, '1'); }

  // ---- SalesIQ hooks -------------------------------------------------------

  var chatOpened = storageGet(OPENED_KEY) === '1';
  var openHooked = false;
  var readyHooked = false;
  var salesiqReady = false;

  function onChatOpened() {
    chatOpened = true;
    storageSet(OPENED_KEY, '1');
    removeBubble();
  }

  function setVisitorInfoFromMeta() {
    try {
      var meta = document.querySelector('meta[name="wv-greeting"]');
      var text = meta && meta.getAttribute('content');
      if (text && window.$zoho && $zoho.salesiq && $zoho.salesiq.visitor &&
          typeof $zoho.salesiq.visitor.info === 'function') {
        $zoho.salesiq.visitor.info({ wv_greeting: text });
      }
    } catch (err) {}
  }

  function hookChatOpen() {
    if (openHooked) return;
    try {
      if (window.$zoho && $zoho.salesiq && $zoho.salesiq.floatwindow &&
          typeof $zoho.salesiq.floatwindow.open === 'function') {
        $zoho.salesiq.floatwindow.open(onChatOpened); // documented: runs after the visitor opens the chat window
        openHooked = true;
      }
    } catch (err) {}
  }

  function whenSalesIqReady(callback) {
    if (salesiqReady) { callback(); return; }
    window.$zoho = window.$zoho || {};
    $zoho.salesiq = $zoho.salesiq || { ready: function () {} };
    function done() {
      if (salesiqReady) return;
      salesiqReady = true;
      setVisitorInfoFromMeta();
      hookChatOpen();
      callback();
    }
    if (!readyHooked) {
      readyHooked = true;
      var previous = $zoho.salesiq.ready;
      $zoho.salesiq.ready = function () {
        try { if (typeof previous === 'function') previous.apply(this, arguments); } catch (err) {}
        done();
      };
    }
    var attempts = 0;
    (function poll() {
      if (salesiqReady) return;
      if (window.$zoho && $zoho.salesiq && $zoho.salesiq.visitor && $zoho.salesiq.chatwindow) {
        done();
        return;
      }
      attempts += 1;
      if (attempts < 60) setTimeout(poll, 1000);
    })();
  }

  function openSalesIqChat() {
    try {
      if (window.$zoho && $zoho.salesiq && $zoho.salesiq.chatwindow &&
          typeof $zoho.salesiq.chatwindow.visible === 'function') {
        $zoho.salesiq.chatwindow.visible('show');
        return true;
      }
    } catch (err) {}
    // Fallback: click the SalesIQ launcher button.
    var selectors = ['#zsiq_float', '.zsiq_floatmain', '.zsiq_float', '#zsiq_agtpic', '#zsiq_floatmain'];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && typeof el.click === 'function') { el.click(); return true; }
    }
    return false;
  }

  // ---- Bubble --------------------------------------------------------------

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var css =
      '#wv-lucy-bubble,#wv-lucy-bubble *{box-sizing:border-box;margin:0;padding:0;border:0;letter-spacing:normal;text-transform:none;text-shadow:none;}' +
      '#wv-lucy-bubble{position:fixed;right:20px;bottom:96px;width:320px;max-width:calc(100vw - 32px);z-index:2147482000;' +
      'font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#1f2937;' +
      'background:#fff;border-radius:16px;box-shadow:0 8px 30px rgba(15,23,42,.22),0 0 0 1px rgba(15,23,42,.06);' +
      'cursor:pointer;opacity:0;transform:translateY(8px);transition:opacity .25s ease,transform .25s ease;}' +
      '#wv-lucy-bubble.wv-show{opacity:1;transform:none;}' +
      '#wv-lucy-bubble .wv-head{display:flex;align-items:center;gap:10px;padding:12px 40px 4px 14px;}' +
      '#wv-lucy-bubble .wv-avatar{flex:0 0 40px;width:40px;height:40px;border-radius:50%;object-fit:cover;display:block;}' +
      '#wv-lucy-bubble .wv-fallback{background:#FF8543;color:#FFFFFF;font-weight:700;font-size:16px;line-height:40px;text-align:center;}' +
      '#wv-lucy-bubble .wv-name{font-weight:600;font-size:14px;color:#111827;display:block;}' +
      '#wv-lucy-bubble .wv-role{font-size:12px;color:#6b7280;display:block;}' +
      '#wv-lucy-bubble .wv-body{padding:6px 14px 12px 14px;font-size:14px;color:#1f2937;word-wrap:break-word;overflow-wrap:anywhere;}' +
      '#wv-lucy-bubble .wv-body a{color:#D95D1E;text-decoration:underline;}' +
      '#wv-lucy-bubble .wv-cta{display:block;width:calc(100% - 28px);margin:0 14px 14px 14px;padding:10px 14px;border-radius:10px;background:#FF8543;' +
      'color:#FFFFFF;font-weight:600;font-size:14px;line-height:1.2;font-family:inherit;text-align:center;cursor:pointer;}' +
      '#wv-lucy-bubble .wv-cta:hover,#wv-lucy-bubble .wv-cta:focus,#wv-lucy-bubble .wv-cta:active{background:#E86F2E;outline:none;}' +
      '#wv-lucy-bubble .wv-x{position:absolute;top:8px;right:8px;width:28px;height:28px;border-radius:50%;background:transparent;color:#6b7280;' +
      'font:400 20px/28px Arial,sans-serif;text-align:center;cursor:pointer;}' +
      '#wv-lucy-bubble .wv-x:hover,#wv-lucy-bubble .wv-x:focus{background:#f3f4f6;color:#111827;outline:none;}' +
      '@media (max-width:480px){#wv-lucy-bubble{right:12px;bottom:88px;width:calc(100vw - 24px);}}' +
      '@media (prefers-reduced-motion:reduce){#wv-lucy-bubble{transition:none;transform:none;}}';
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.appendChild(document.createTextNode(css));
    (document.head || document.documentElement).appendChild(style);
  }

  function removeBubble() {
    var el = document.getElementById(BUBBLE_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // Text is inserted as text nodes only; https:// links become <a> elements. No innerHTML.
  function renderMessage(container, message) {
    var re = /(https:\/\/[^\s<>"']+)/g;
    var last = 0;
    var m;
    while ((m = re.exec(message)) !== null) {
      var url = m[1].replace(/[.,;:!?)]+$/, '');
      if (m.index > last) container.appendChild(document.createTextNode(message.slice(last, m.index)));
      var a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.appendChild(document.createTextNode(url));
      a.addEventListener('click', function (ev) { ev.stopPropagation(); }); // link opens the page only, not the chat
      container.appendChild(a);
      last = m.index + url.length;
      re.lastIndex = last;
    }
    if (last < message.length) container.appendChild(document.createTextNode(message.slice(last)));
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.appendChild(document.createTextNode(text));
    return node;
  }

  function avatarNode() {
    var img = document.createElement('img');
    img.className = 'wv-avatar';
    img.alt = 'Lucy';
    img.width = 40;
    img.height = 40;
    img.onerror = function () {
      var badge = el('span', 'wv-avatar wv-fallback', 'L');
      if (img.parentNode) img.parentNode.replaceChild(badge, img);
    };
    img.src = '/lucy-avatar.jpg';
    return img;
  }

  function showBubble(message, lang) {
    if (document.getElementById(BUBBLE_ID)) return;
    var t = TEXT[lang === 'es' ? 'es' : 'en'];
    injectStyle();

    var root = el('div');
    root.id = BUBBLE_ID;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', t.label);
    root.setAttribute('lang', lang === 'es' ? 'es' : 'en');

    var head = el('div', 'wv-head');
    head.appendChild(avatarNode());
    var who = el('span');
    who.appendChild(el('span', 'wv-name', 'Lucy'));
    who.appendChild(el('span', 'wv-role', t.role));
    head.appendChild(who);
    root.appendChild(head);

    var body = el('div', 'wv-body');
    renderMessage(body, message);
    root.appendChild(body);

    var cta = el('button', 'wv-cta', t.cta);
    cta.type = 'button';
    root.appendChild(cta);

    var close = el('button', 'wv-x', '\u00d7');
    close.type = 'button';
    close.setAttribute('aria-label', t.close);
    root.appendChild(close);

    function openChat() {
      removeBubble();
      openSalesIqChat();
    }
    root.addEventListener('click', openChat); // message body or card
    cta.addEventListener('click', function (ev) { ev.stopPropagation(); openChat(); });
    close.addEventListener('click', function (ev) { ev.stopPropagation(); removeBubble(); });
    root.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') removeBubble(); });

    (document.body || document.documentElement).appendChild(root);
    markShown();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { root.className = 'wv-show'; });
    } else {
      root.className = 'wv-show';
    }
  }

  // ---- Fetch and schedule --------------------------------------------------

  var inFlight = false;

  function fetchGreeting() {
    var url = ENDPOINT + '?host=' + encodeURIComponent(currentHost()) + '&path=' + encodeURIComponent(currentPath());
    return fetch(url, { method: 'GET', mode: 'cors', credentials: 'omit' }).then(function (res) {
      if (res.status !== 200) return null; // 204 = no greeting mapped for this page
      return res.json();
    });
  }

  function sendGreeting() {
    if (alreadyShown() || inFlight || chatOpened) return;
    if (!allowedHost(currentHost())) return;
    if (Date.now() - firstSeen() < waitMs()) return;

    whenSalesIqReady(function () {
      if (alreadyShown() || inFlight || chatOpened) return;
      inFlight = true;
      fetchGreeting().then(function (data) {
        inFlight = false;
        if (!data || data.ok !== true || typeof data.message !== 'string') return;
        if (alreadyShown() || chatOpened) return;
        var message = data.message.replace(/^\s+|\s+$/g, '');
        if (!message || message.length > MAX_MESSAGE_CHARS) return;
        showBubble(message, data.lang === 'es' ? 'es' : 'en');
      }).catch(function () {
        inFlight = false;
      });
    });
  }

  function schedule() {
    if (!allowedHost(currentHost())) return;
    // Hook SalesIQ right away (not only when the timer fires) so we know if the visitor opens the chat first.
    whenSalesIqReady(function () {});
    var elapsed = Date.now() - firstSeen();
    var need = waitMs();
    if (elapsed >= need) { sendGreeting(); return; }
    setTimeout(sendGreeting, need - elapsed);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') sendGreeting();
  });

  schedule();
})();
