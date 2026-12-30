/* アクセス解析(Google Analytics 4)
 * GA_ID に「G-」で始まる測定IDを入れると有効になる。空のままなら何も読み込まず、何も送らない。
 * 送るのはページの閲覧と、下の track() で指定した出来事だけ。合言葉や成績などは送らない。
 */
(function () {
  'use strict';
  var GA_ID = 'G-B7Q9QS9ZG5';

  // 手元での動作確認(localhost や、ファイルを直接開いた場合)は数えない
  var local = /^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname);
  var on = /^G-[A-Z0-9]+$/.test(GA_ID) && !local;
  // ゲーム側から呼ぶ。無効のときは何もしない。
  window.track = function (name, params) {
    if (on) window.gtag('event', name, params || {});
  };
  if (!on) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID);
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
  document.head.appendChild(s);

  // 解析を使っていることをタイトル画面に表示する
  document.addEventListener('DOMContentLoaded', function () {
    var note = document.getElementById('ga-note');
    if (note) note.hidden = false;
  });
})();
