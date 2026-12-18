/* Adds a sound on/off button to the site's muted, auto-playing videos.
   The button shows when the pointer is over the video (always on touch screens).
   Works on self-hosted <video data-gbz-sound> and on YouTube iframes that
   carry data-gbz-sound and enablejsapi=1 in their URL. */
(function () {
  'use strict';
  if (window.gbzVideoSound) return;

  var lang = (document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
  var TEXT = {
    en: { on: 'Unmute', off: 'Mute' },
    es: { on: 'Activar sonido', off: 'Silenciar' },
    fr: { on: 'Activer le son', off: 'Couper le son' }
  }[lang] || { on: 'Unmute', off: 'Mute' };

  var ICON_MUTED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
  var ICON_SOUND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>';

  var css = '.gbz-snd-host{position:relative}' +
    '.gbz-snd{position:absolute;left:14px;bottom:60px;z-index:5;display:inline-flex;align-items:center;gap:8px;margin:0;padding:10px 16px 10px 12px;border:0;border-radius:999px;background:rgba(8,12,40,.82);color:#fff;font:600 14px/1 Inter,Arial,sans-serif;letter-spacing:0;text-transform:none;cursor:pointer;box-shadow:0 0 0 1px rgba(255,255,255,.28),0 8px 24px rgba(0,0,0,.45);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);opacity:0;transform:translateY(6px);transition:opacity .2s,transform .2s,background .2s}' +
    '.gbz-snd svg{width:20px;height:20px;flex:none}' +
    '.gbz-snd:hover,.gbz-snd:focus{background:rgba(79,107,255,.95);color:#fff}' +
    '.gbz-snd-host:hover .gbz-snd,.gbz-snd:focus-visible,.gbz-snd.is-on{opacity:1;transform:none}' +
    '.gbz-snd--low{bottom:14px}' +
    '@media (hover:none){.gbz-snd{opacity:1;transform:none}}' +
    '@media (max-width:640px){.gbz-snd{left:10px;padding:8px 13px 8px 10px;font-size:13px}.gbz-snd svg{width:18px;height:18px}}' +
    '@media (prefers-reduced-motion:reduce){.gbz-snd{transition:none}}';
  var style = document.createElement('style');
  style.id = 'gbz-video-sound-css';
  style.appendChild(document.createTextNode(css));
  document.head.appendChild(style);

  function ytCommand(frame, func, args) {
    if (!frame.contentWindow) return;
    frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), '*');
  }

  function attach(media) {
    if (!media || media.gbzSound) return null;
    var isVideo = media.tagName === 'VIDEO';
    var host = media.parentNode;
    if (!host) return null;
    host.classList.add('gbz-snd-host');

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gbz-snd' + (media.getAttribute('data-gbz-sound') === 'low' ? ' gbz-snd--low' : '');
    host.appendChild(btn);

    var soundOn = false;
    function render() {
      btn.innerHTML = (soundOn ? ICON_SOUND : ICON_MUTED) + '<span>' + (soundOn ? TEXT.off : TEXT.on) + '</span>';
      btn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
      btn.classList.toggle('is-on', soundOn);
    }
    function set(on) {
      soundOn = !!on;
      if (isVideo) {
        media.muted = !soundOn;
        if (soundOn) {
          media.volume = 1;
          var p = media.play && media.play();
          if (p && p.catch) p.catch(function () {});
        }
      } else if (soundOn) {
        ytCommand(media, 'unMute');
        ytCommand(media, 'setVolume', [100]);
        ytCommand(media, 'playVideo');
      } else {
        ytCommand(media, 'mute');
      }
      render();
    }
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      set(!soundOn);
    });
    if (isVideo) {
      media.addEventListener('volumechange', function () {
        soundOn = !media.muted && media.volume > 0;
        render();
      });
    }
    render();

    media.gbzSound = {
      toggle: function () { set(!soundOn); },
      /* call when the player was reloaded and is muted again */
      reset: function () { soundOn = false; render(); }
    };
    return media.gbzSound;
  }

  function scan() {
    var list = document.querySelectorAll('video[data-gbz-sound],iframe[data-gbz-sound]');
    for (var i = 0; i < list.length; i++) attach(list[i]);
  }

  window.gbzVideoSound = { attach: attach, scan: scan };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
