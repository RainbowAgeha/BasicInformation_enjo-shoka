/* 炎上消火 ― 基本情報 札合わせ
 * 場に並ぶ「炎上案件」(短い困りごと)に、手札の「キーワード」を当てて消火する。
 * 合っていれば案件を獲得。取った案件で役を作り、先に TARGET 点を取った方の勝ち。
 * データ: data/pairs.js (案件とキーワードの組) / data/questions.js (元になった過去問。図鑑から参照)
 */
(() => {
  'use strict';

  const DB = window.FE_DB;
  const PAIRS = window.FE_PAIRS;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---- ゲームの設定(調整しやすいようにここへ集約) ----
  const TARGET = 20;            // 先取する点数
  const HINTS = 2;              // 1局に使える「出せる手札のヒント」の回数
  const REVIEW_SEC = 60;        // ネット対戦で、局の結果を確認できる時間(秒)。過ぎると自動で次へ進む
  const YAKU_SEC = 60;          // ネット対戦で、役ができた時に「上がる/こいこい」を選べる時間(秒)。過ぎると「上がる」
  const TURN_SEC = 60;       // 自分の番の持ち時間(秒)。過ぎるとパス
  const ROUND_PAIRS = 24;       // 1局で使う案件の数
  const HAND = 7, FIELD = 8;    // 手札・場の枚数
  const MAX_PER_FIELD = 4;      // 1局に入る同じ分野の案件の上限
  const RANKS = [3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2]; // 残りは小(1)
  const FIELDS = {
    K: { name: '基礎理論', color: 'var(--f-K)', cat: 'T' },
    H: { name: 'ハードウェア', color: 'var(--f-H)', cat: 'T' },
    Y: { name: 'システム', color: 'var(--f-Y)', cat: 'T' },
    D: { name: 'データベース', color: 'var(--f-D)', cat: 'T' },
    N: { name: 'ネットワーク', color: 'var(--f-N)', cat: 'T' },
    C: { name: 'セキュリティ', color: 'var(--f-C)', cat: 'T' },
    V: { name: '開発技術', color: 'var(--f-V)', cat: 'T' },
    M: { name: 'マネジメント', color: 'var(--f-M)', cat: 'M' },
    G: { name: '経営戦略', color: 'var(--f-G)', cat: 'S' },
    L: { name: '企業と法務', color: 'var(--f-L)', cat: 'S' },
  };
  const FKEYS = Object.keys(FIELDS);
  const LEVELS = [
    { name: '新人', p: 0.45 },
    { name: '中堅', p: 0.65 },
    { name: 'ベテラン', p: 0.85 },
  ];
  const YAKU_HELP = [
    ['火消し名人', '大炎上<i class="hi"></i><i class="hi"></i><i class="hi"></i>を2件（以降1件ごとに+3点）', '5点〜'],
    ['現場の要', '中規模<i class="hi"></i><i class="hi"></i>を3件（以降1件ごとに+1点）', '3点〜'],
    ['地道な保守', '小規模<i class="hi"></i>を4件（以降1件ごとに+1点）', '3点〜'],
    ['特定役（局ごとに3組）', '同じ帯の付いた案件5件のうち3件（4件で7点、5件すべてで10点）', '5点〜'],
    ['三方よし', '技術系・マネジメント・経営系の案件を各1件', '3点'],
    ['連続消火', '1局の中で3回連続で消火成功（5回連続で4点）', '2点〜'],
  ];

  // 特定役: 決まった札をそろえる役。毎局この中から SET_COUNT 組が選ばれ、各 SET_SIZE 件が必ず局に入る。
  // ks は data/pairs.js のキーワード(k)。1つのキーワードは1つの組にだけ入れること。
  const SET_COUNT = 3, SET_SIZE = 5, SET_NEED = 3;
  const SET_PTS = [5, 7, 10];                       // 3件・4件・5件そろえたときの点
  const RIBBONS = ['var(--rb-0)', 'var(--rb-1)', 'var(--rb-2)']; // 帯の色(紅・藍・紫)
  const SETS = [
    { name: '攻めの手口', ks: ['SQLインジェクション', 'ドライブバイダウンロード', 'DNSキャッシュポイズニング', 'パスワードリスト攻撃', 'ブルートフォース攻撃', 'ディレクトリトラバーサル', 'SEOポイズニング', 'バックドア'] },
    { name: '守りの盾', ks: ['WAF', '2要素認証', 'CSIRT', 'SIEM', 'ハニーポット', 'CAPTCHA', 'ディジタル署名', 'SPF', 'セキュアブート'] },
    { name: 'アジャイル魂', ks: ['プロダクトオーナ', 'デイリースクラム', 'ペアプログラミング', 'リファクタリング', 'バーンダウンチャート', 'ローコード開発'] },
    { name: '止まらない仕組み', ks: ['フォールトトレラント', 'デュアルシステム', 'スケールアウト', '増分バックアップ', 'BCP', 'RTO', 'ロールフォワード'] },
    { name: 'データの番人', ks: ['原子性', 'ロールバック', 'デッドロック', '参照制約', '2相コミット', 'ログファイル', 'ストアドプロシージャ'] },
    { name: 'つながる力', ks: ['DNS', 'ping', 'NAPT', 'UDP', 'ルータ', 'スイッチングハブ', 'ゲートウェイ', 'arp'] },
    { name: '三文字の呪文', ks: ['ERP', 'RPA', 'BPO', 'SOA', 'MRP', 'CGM', 'ROI', 'SLA', 'WBS', 'CIO'] },
    { name: 'AIの夜明け', ks: ['ファインチューニング', '教師あり学習', 'ディープラーニング', 'GPU', 'データマイニング', 'マーケットバスケット分析'] },
    { name: '整理の達人', ks: ['特性要因図', '連関図法', '親和図法', 'パレート図', 'ABC分析', 'SWOT分析', 'ブレーンストーミング', 'DFD'] },
    { name: '法の番人', ks: ['製造物責任法', '特定商取引法', '不正競争防止法', '著作者人格権', '産業財産権', 'ボリュームライセンス'] },
    { name: 'テスト職人', ks: ['スタブ', 'ブラックボックステスト', 'ペネトレーションテスト', 'ファジング', 'インスペクション', 'ベンチマークテスト'] },
  ];

  const EX = new Map(DB.exams.map((e) => [e.id, e]));
  const QMAP = new Map(DB.questions.map((q) => [q.id, q]));

  // ---- セーブデータ ----
  const KEY = 'enjo-shoka.v2';
  const save = { kw: {}, wins: 0, losses: 0, level: 1, seenHelp: false, theme: 'washi' };
  // 見た目の切り替え。href は index.html の <link id="theme-css"> に入るスタイルシート。
  const THEMES = [
    { id: 'washi', name: '和紙', href: 'style.css' },
    { id: 'night', name: '夜', href: 'theme-night.css' },
  ];
  function applyTheme() {
    const t = THEMES.find((x) => x.id === save.theme) || THEMES[0];
    const link = document.getElementById('theme-css');
    if (link.getAttribute('href') !== t.href) link.setAttribute('href', t.href);
  }
  try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* 保存なしで続行 */ }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* 無視 */ } };
  function record(pair, ok) {
    const st = save.kw[pair.k] || (save.kw[pair.k] = { a: 0, c: 0 });
    st.a++; if (ok) st.c++;
    persist();
  }

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    window.scrollTo(0, 0);
  }

  // ---- 汎用ダイアログ ----
  // autoSec を渡すと、その秒数で最初のボタンを自動的に押す(残り秒数をボタンに表示)
  let dlgTimer = null;
  function dialog(title, bodyHtml, buttons, autoSec) {
    clearInterval(dlgTimer);
    return new Promise((resolve) => {
      $('#dlg-title').textContent = title;
      $('#dlg-body').innerHTML = bodyHtml;
      const box = $('#dlg-btns');
      box.innerHTML = '';
      buttons.forEach((b, i) => {
        const el = document.createElement('button');
        el.className = 'btn' + (i === 0 ? ' primary' : '');
        el.textContent = b;
        el.onclick = () => { clearInterval(dlgTimer); $('#dlg').hidden = true; resolve(i); };
        box.appendChild(el);
      });
      if (autoSec) {
        let left = autoSec;
        const first = box.firstChild;
        const label = () => { first.textContent = buttons[0] + '（' + left + '秒）'; };
        label();
        dlgTimer = setInterval(() => {
          left--;
          if (left <= 0) first.click(); else label();
        }, 1000);
      }
      $('#dlg').hidden = false;
      box.firstChild.focus();
    });
  }

  // ---- 元の過去問を見る(図鑑・取り札から。対戦の進行には使わない) ----
  const KANA = ['ア', 'イ', 'ウ', 'エ'];
  let viewQ = null;
  function openQuestion(pair) {
    const q = QMAP.get(pair.q);
    if (!q) return;
    viewQ = q;
    const tag = $('#q-tag');
    tag.textContent = FIELDS[pair.f].name;
    tag.style.setProperty('--fc', FIELDS[pair.f].color);
    $('#q-title').textContent = pair.k + ' が出題された過去問';
    $('#q-src').textContent = '出典：' + EX.get(q.exam).source + ' 問' + q.no;
    $('#q-img').src = q.img;
    $('.q-body').scrollTop = 0;
    $('#q-result').className = 'q-result';
    $('#q-result').textContent = '解いてみる場合は選択肢を押してください。';
    $('#q-choices').innerHTML = KANA.map((k, i) => `<button class="choice" data-i="${i}">${k}</button>`).join('');
    $('#q-modal').hidden = false;
  }
  $('#q-choices').addEventListener('click', (e) => {
    const b = e.target.closest('.choice');
    if (!b || !viewQ) return;
    const i = +b.dataset.i;
    document.querySelectorAll('#q-choices .choice').forEach((el, j) => {
      el.disabled = true;
      if (j === viewQ.ans) el.classList.add('right'); else if (j === i) el.classList.add('wrong');
    });
    const res = $('#q-result');
    res.className = 'q-result ' + (i === viewQ.ans ? 'ok' : 'ng');
    res.textContent = i === viewQ.ans ? '正解！' : `不正解… 正解は「${KANA[viewQ.ans]}」`;
  });
  $('#q-close').addEventListener('click', () => { $('#q-modal').hidden = true; viewQ = null; });

  // ---- 対戦の状態 ----
  let G = null;       // 対戦全体 { score:[自分,相手], round, first }
  let R = null;       // 1局
  let pending = null; // プレイヤーの入力待ち { sel, resolve }

  function deal() {
    // 1局分の案件を選ぶ。まだ当てたことのない用語を少し出やすくする。
    const pool = PAIRS.map((p) => {
      const st = save.kw[p.k];
      const w = !st || st.c === 0 ? 2 : st.c >= 3 ? 0.6 : 1;
      return { p, key: Math.pow(Math.random(), 1 / w) };
    }).sort((a, b) => b.key - a.key);
    // 特定役: この局の対象の組を選び、それぞれの札を必ず局に入れる
    const order = new Map(pool.map((x, i) => [x.p.k, i]));
    const sets = shuffle(SETS.slice()).slice(0, SET_COUNT);
    const setOf = new Map();
    sets.forEach((s, si) => {
      s.ks.filter((k) => order.has(k)).sort((a, b) => order.get(a) - order.get(b)).slice(0, SET_SIZE).forEach((k) => setOf.set(k, si));
    });
    const chosen = pool.filter((x) => setOf.has(x.p.k)).map((x) => x.p);
    const per = {};
    chosen.forEach((p) => { per[p.f] = (per[p.f] || 0) + 1; });
    for (const { p } of pool) {
      if (chosen.length >= ROUND_PAIRS) break;
      if (setOf.has(p.k) || (per[p.f] || 0) >= MAX_PER_FIELD) continue;
      per[p.f] = (per[p.f] || 0) + 1;
      chosen.push(p);
    }
    shuffle(chosen);
    const cases = chosen.map((p, i) => ({ p, rank: RANKS[i] || 1, set: setOf.has(p.k) ? setOf.get(p.k) : null }));   // 案件札
    const kws = shuffle(chosen.slice());                                // キーワード札
    shuffle(cases);
    R = {
      field: cases.splice(0, FIELD), cstock: cases,
      hand: [kws.splice(0, HAND), kws.splice(0, HAND)], kstock: kws,
      cap: [[], []], koi: [false, false],
      streak: [0, 0], maxStreak: [0, 0], best: [0, 0],
      passes: 0, missed: new Set(), hints: HINTS,
      sets: sets.map((s, i) => ({ name: s.name, color: RIBBONS[i] })),
      turn: 0, step: 1, msg: '', hl: null, fresh: null, flash: null,
    };
  }

  // ---- ネット対戦(合言葉で2人のブラウザを直接つなぐ) ----
  // 配り札は部屋を作った側が決めて送り、以後は互いの「出した手」と「上がる/こいこい」だけを送り合う。
  // 手の結果は両方の画面で同じ規則から計算されるので、盤面は常に一致する。
  const PEER_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
  const PMAP = new Map(PAIRS.map((p) => [p.k, p]));
  let net = null;     // 対戦中の接続 { peer, conn, host, send, recv }
  let lobby = null;   // 接続待ち中の peer

  const packCase = (c) => [c.p.k, c.rank, c.set];
  const unpackCase = (a) => ({ p: PMAP.get(a[0]), rank: a[1], set: a[2] });
  function packDeal() {
    return {
      field: R.field.map(packCase), cstock: R.cstock.map(packCase),
      hands: R.hand.map((h) => h.map((p) => p.k)), kstock: R.kstock.map((p) => p.k), sets: R.sets,
    };
  }
  function loadDeal(d) {   // 受け取った側は手札を入れ替えて、自分を 0 番にする
    const ks = (a) => a.map((k) => PMAP.get(k));
    R = {
      field: d.field.map(unpackCase), cstock: d.cstock.map(unpackCase),
      hand: [ks(d.hands[1]), ks(d.hands[0])], kstock: ks(d.kstock),
      cap: [[], []], koi: [false, false],
      streak: [0, 0], maxStreak: [0, 0], best: [0, 0],
      passes: 0, missed: new Set(), hints: HINTS, sets: d.sets,
      turn: -1, step: 1, msg: '', hl: null, fresh: null, flash: null,
    };
  }

  function makeNet(peer, conn, host) {
    const q = {}, w = {};
    const n = {
      peer, conn, host,
      send: (m) => { try { conn.send(m); } catch (e) { /* 切断時は close 側で処理 */ } },
      recv: (t) => new Promise((res) => { if (q[t] && q[t].length) res(q[t].shift()); else (w[t] = w[t] || []).push(res); }),
    };
    // 生存確認: 3秒ごとに合図を送り、15秒なにも届かなければ相手は退出したとみなす
    n.last = Date.now();
    n.beat = setInterval(() => {
      if (net !== n) { if (!lobby || lobby !== peer) clearInterval(n.beat); return; }
      n.send({ t: 'ping' });
      if (Date.now() - n.last > 15000) netLost('相手からの応答がなくなりました。');
    }, 3000);
    conn.on('data', (m) => {
      n.last = Date.now();
      if (!m || typeof m.t !== 'string' || m.t === 'ping') return;
      if (m.t === 'bye') { if (net === n) netLost(m.left ? '相手が対戦から退出しました。' : '相手が降参しました。'); return; }
      if (w[m.t] && w[m.t].length) w[m.t].shift()(m); else (q[m.t] = q[m.t] || []).push(m);
    });
    conn.on('close', () => { if (net === n) netLost('相手との接続が切れました。'); });
    return n;
  }
  function netClose() {   // 自分からやめる
    if (!net) return;
    const n = net; net = null;
    clearInterval(n.beat);
    n.send({ t: 'bye' });
    setTimeout(() => { try { n.peer.destroy(); } catch (e) { /* 無視 */ } }, 400);
  }
  // ページを閉じる・再読み込みするときは、相手に退出を知らせる
  window.addEventListener('pagehide', () => { if (net) net.send({ t: 'bye', left: true }); });
  function netLost(msg) {  // 相手がいなくなった
    const n = net; net = null;
    clearInterval(n.beat);
    try { n.peer.destroy(); } catch (e) { /* 無視 */ }
    if (!G || G.over) return;   // 決着がついた後の切断は何もしない
    // 対戦の途中で相手がいなくなったら、こちらの勝ち
    const sc = G.score.slice();
    G = null; pending = null; stopTimer();
    save.wins++; persist();
    document.querySelectorAll('.banner, .flypts').forEach((el) => el.remove());
    dialog('勝利！ 相手の途中退出', `<p>${esc(msg)}</p><p><b>あなたの勝ちです。</b></p>
      <p class="muted small">退出時の得点 ${sc[0]} 対 ${sc[1]} ／ 通算 ${save.wins}勝 ${save.losses}敗</p>`, ['タイトルへ'])
      .then(() => { renderTitle(); show('s-title'); });
  }

  const loadPeer = () => new Promise((res, rej) => {
    if (window.Peer) return res();
    const s = document.createElement('script');
    s.src = PEER_URL; s.onload = () => res(); s.onerror = () => { s.remove(); rej(); };
    document.head.appendChild(s);
  });
  // 合言葉 → 接続用のID(英数字だけにする)
  const roomId = (code) => 'enjoshoka-' + [...new TextEncoder().encode(code)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const netStatus = (m) => { $('#net-status').textContent = m; };
  const netBusy = (b) => { $('#net-host').disabled = b; $('#net-join').disabled = b; $('#net-code').disabled = b; };
  function lobbyClose() {
    if (lobby) { try { lobby.destroy(); } catch (e) { /* 無視 */ } lobby = null; }
    netBusy(false);
  }
  async function netOpen(host) {
    const code = $('#net-code').value.trim();
    if (!code) { netStatus('合言葉を入れてください。'); return; }
    netBusy(true);
    netStatus('接続の準備中…');
    try { await loadPeer(); } catch (e) { netStatus('通信の部品を読み込めませんでした。インターネット接続を確認してください。'); netBusy(false); return; }
    const peer = host ? new Peer(roomId(code)) : new Peer();
    lobby = peer;
    const begin = (conn) => {
      const n = makeNet(peer, conn, host);
      conn.on('open', () => {
        if (lobby !== peer) return;
        lobby = null; netBusy(false);
        $('#net-modal').hidden = true;
        net = n;
        if (host) window.track('net_match_established');   // 計測: ネット対戦の成立(部屋を作った側だけが送り、1対戦を1回と数える)
        playMatch();
      });
    };
    peer.on('error', (e) => {
      if (lobby !== peer) return;   // 対戦が始まった後の通知は無視(切断は conn 側で扱う)
      netStatus(e.type === 'unavailable-id' ? 'その合言葉はいま使われています。別の合言葉にしてください。'
        : e.type === 'peer-unavailable' ? 'その合言葉の部屋が見つかりません。相手が先に「部屋を作る」を押しているか確認してください。'
        : '接続できませんでした（' + e.type + '）。少し待ってからもう一度試してください。');
      lobbyClose();
    });
    peer.on('open', () => {
      if (lobby !== peer) return;
      if (host) {
        netStatus('合言葉「' + code + '」で部屋を作りました。相手が入るのを待っています…');
        peer.on('connection', (conn) => { if (lobby === peer) begin(conn); else conn.close(); });
      } else {
        netStatus('部屋を探しています…');
        begin(peer.connect(roomId(code), { reliable: true }));
      }
    });
  }
  $('#btn-net').addEventListener('click', () => { netStatus(''); netBusy(false); $('#net-modal').hidden = false; $('#net-code').focus(); });
  $('#net-host').addEventListener('click', () => netOpen(true));
  $('#net-join').addEventListener('click', () => netOpen(false));
  $('#net-cancel').addEventListener('click', () => { lobbyClose(); $('#net-modal').hidden = true; });

  function calcYaku(p) {
    const cs = R.cap[p];
    const out = [];
    const n = (r) => cs.filter((c) => c.rank === r).length;
    if (n(3) >= 2) out.push({ name: '火消し名人', pts: 5 + (n(3) - 2) * 3 });
    if (n(2) >= 3) out.push({ name: '現場の要', pts: 3 + (n(2) - 3) });
    if (n(1) >= 4) out.push({ name: '地道な保守', pts: 3 + (n(1) - 4) });
    R.sets.forEach((s, i) => {
      const m = cs.filter((c) => c.set === i).length;
      if (m >= SET_NEED) out.push({ name: s.name, pts: SET_PTS[Math.min(m - SET_NEED, SET_PTS.length - 1)], color: s.color });
    });
    const has = (cat) => cs.some((c) => FIELDS[c.p.f].cat === cat);
    if (has('T') && has('M') && has('S')) out.push({ name: '三方よし', pts: 3 });
    if (R.maxStreak[p] >= 5) out.push({ name: '連続消火（5連続）', pts: 4 });
    else if (R.maxStreak[p] >= 3) out.push({ name: '連続消火（3連続）', pts: 2 });
    return out;
  }
  const yakuTotal = (ys) => ys.reduce((s, y) => s + y.pts, 0);
  const yakuList = (ys) => '<ul>' + ys.map((y) => `<li><span>${esc(y.name)}</span><b>${y.pts}点</b></li>`).join('') + '</ul>';

  // ---- 案内 ----
  const STEPS = ['手札のキーワードを選ぶ', 'それで解決できる案件を選ぶ', '判定 → 新しい案件が出る'];
  const HELP_HTML = `<div class="help">
    <p>場には、現場で起きている<b>「炎上案件」</b>が並びます。あなたの手札は<b>キーワード</b>です。</p>
    <ol>
      <li><b>手札のキーワードを1枚クリック。</b><br><span class="muted">キーワードの上に小さく書かれた分野名がヒントです。</span></li>
      <li><b>そのキーワードで解決できると思う案件をクリック。</b><br>
        <span class="ok">合っていれば消火成功</span> → その案件があなたのものになります。<br>
        <span class="ng">違っていれば延焼</span> → 案件の火の印<i class="hi"></i>が1つ増え、キーワードは山に戻ります。</li>
      <li>手札に合うキーワードがないときは、<b>「引き直す」</b>で1枚入れ替えて番を終えます。${TURN_SEC}秒以内に出せないとパスになります。<br><span class="muted">困ったら<b>「ヒント」</b>。いま出せる手札が光ります（1局に${HINTS}回まで）。</span></li>
      <li><b>帯の付いた案件</b>は「特定役」の札です。同じ帯を${SET_NEED}件そろえると高得点。その局の特定役は場の上に出ています。</li>
      <li>取った案件が<b>役</b>の形になると点が入るチャンス。「上がる」か、もっと高い点を狙って<b>「こいこい」</b>（続行）かを選びます。</li>
    </ol>
    <p>先に <b>${TARGET}点</b> 取った方の勝ち。相手も同じ場の案件を狙ってくるので、火の印<i class="hi"></i>の多い案件は早い者勝ちです。</p>
  </div>`;
  const showHelp = () => dialog('遊び方', HELP_HTML, ['わかった']);

  function progressHtml() {
    const cs = R.cap[0];
    const n = (r) => cs.filter((c) => c.rank === r).length;
    const has = (cat) => cs.some((c) => FIELDS[c.p.f].cat === cat);
    const mark = (b) => (b ? '○' : '×');
    const teams = FKEYS.filter((f) => cs.filter((c) => c.p.f === f).length >= 2).length;
    const items = [
      ['火消し名人', `<i class="hi"></i><i class="hi"></i><i class="hi"></i> ${n(3)}/2件`, n(3) >= 2],
      ['現場の要', `<i class="hi"></i><i class="hi"></i> ${n(2)}/3件`, n(2) >= 3],
      ['地道な保守', `<i class="hi"></i> ${n(1)}/4件`, n(1) >= 4],
      ...R.sets.map((s, i) => {
        const m = cs.filter((c) => c.set === i).length;
        return [s.name, `帯の案件 ${m}/${SET_NEED}件`, m >= SET_NEED, s.color];
      }),
      ['三方よし', `技術${mark(has('T'))} 管理${mark(has('M'))} 経営${mark(has('S'))}`, has('T') && has('M') && has('S')],
      ['連続消火', `連続成功 ${R.maxStreak[0] >= 3 ? R.maxStreak[0] : R.streak[0]}/3回`, R.maxStreak[0] >= 3],
    ];
    return items.map(([a, b, d, col]) => `<span class="pg ${d ? 'done' : ''}">${col ? `<i class="rb" style="background:${col}"></i>` : ''}<b>${esc(a)}</b>${b}</span>`).join('');
  }

  // ---- 持ち時間 ----
  let timerId = null;
  function stopTimer() {
    clearInterval(timerId);
    timerId = null;
    $('#timer').hidden = true;
  }
  function startTimer(sec, onTimeout) {
    stopTimer();
    let left = sec;
    const el = $('#timer');
    const show = () => { el.hidden = false; el.textContent = '残り ' + left + '秒'; el.classList.toggle('hurry', left <= 10); };
    show();
    timerId = setInterval(() => {
      if (!net && (!$('#dlg').hidden || !$('#q-modal').hidden)) return;   // 説明や過去問を開いている間は止める(ネット対戦では止めない)
      left--;
      show();
      if (left <= 0) { stopTimer(); onTimeout(); }
    }, 1000);
  }

  // ---- 演出 ----
  const caseEl = (k) => [...document.querySelectorAll('#field .pcard')].find((b) => b.dataset.k === k);
  // 画面中央に大きく出る帯
  async function banner(main, sub, cls, ms) {
    const el = document.createElement('div');
    el.className = 'banner ' + cls;
    el.innerHTML = `<div class="b-main">${esc(main)}</div><div class="b-sub">${esc(sub)}</div>`;
    document.body.appendChild(el);
    await sleep(ms);
    el.classList.add('out');
    await sleep(260);
    el.remove();
  }
  // キーワード札が案件へ飛んでいく
  async function flyChip(text, from, toEl) {
    if (!toEl) return;
    const to = toEl.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'kcard fly';
    el.textContent = text;
    el.style.left = from.left + 'px';
    el.style.top = from.top + 'px';
    document.body.appendChild(el);
    await sleep(20);
    const w = el.getBoundingClientRect().width;
    el.style.transform = `translate(${to.left + to.width / 2 - w / 2 - from.left}px, ${to.top + to.height / 2 - 20 - from.top}px) scale(1.15)`;
    await sleep(430);
    el.classList.add('hit');
    await sleep(160);
    el.remove();
  }
  // 水しぶき
  function splash(r) {
    for (let i = 0; i < 16; i++) {
      const d = document.createElement('span');
      d.className = 'drop';
      d.textContent = '';
      d.style.left = r.left + r.width / 2 + 'px';
      d.style.top = r.top + r.height / 2 + 'px';
      const a = (Math.PI * 2 * i) / 16, dist = 70 + Math.random() * 70;
      d.style.setProperty('--dx', Math.cos(a) * dist + 'px');
      d.style.setProperty('--dy', Math.sin(a) * dist + 'px');
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 800);
    }
  }
  // 消火した案件札が、取った側の取り札置き場へ飛んでいく
  async function flyCase(el, p) {
    if (!el) return;
    const a = el.getBoundingClientRect();
    const dst = $(p === 0 ? '#my-cap' : '#cpu-cap');
    const last = dst.querySelector('.capc:last-of-type');
    const b = (last || dst).getBoundingClientRect();
    const g = el.cloneNode(true);
    g.className = 'pcard flycase ' + (el.classList.contains('r3') ? 'r3' : el.classList.contains('r2') ? 'r2' : '');
    Object.assign(g.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
    document.body.appendChild(g);
    el.style.visibility = 'hidden';
    await sleep(20);
    g.style.transform = `translate(${(last ? b.right : b.left) - a.left}px, ${b.top - a.top}px) scale(.22)`;
    g.style.opacity = '.35';
    await sleep(680);
    g.remove();
  }
  async function celebrate(p, kw, target) {
    const el = caseEl(target.p.k);
    if (el) { el.classList.add('doused'); splash(el.getBoundingClientRect()); }
    const b = banner(p === 0 ? '消火成功！' : '相手が消火！', '「' + kw.k + '」', p === 0 ? 'ok' : 'cpu', p === 0 ? 1100 : 900);
    await sleep(480);
    await flyCase(el, p);
    await b;
  }
  // 得点が点数表示へ飛んでいき、1点ずつ加算される
  async function addPoints(w, pts) {
    const to = $('#pt' + w).getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'flypts';
    el.textContent = '+' + pts + '点';
    document.body.appendChild(el);
    await sleep(500);
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${to.left + to.width / 2 - (r.left + r.width / 2)}px, ${to.top + to.height / 2 - (r.top + r.height / 2)}px) scale(.35)`;
    await sleep(620);
    el.remove();
    for (let i = 0; i < pts; i++) {
      G.score[w]++;
      render();
      $('#pt' + w).classList.add('bump');
      await sleep(Math.max(45, 320 / pts));
    }
    await sleep(350);
  }

  // ---- 描画 ----
  const fire = (r) => '<i class="hi"></i>'.repeat(r);
  function caseHtml(c, cls) {
    const f = FIELDS[c.p.f];
    return `<button class="pcard r${c.rank} ${cls || ''}" data-k="${esc(c.p.k)}" style="--fc:${f.color}">
      <span class="c-top"><span>${esc(f.name)}</span><span class="c-fire">${fire(c.rank)}</span></span>
      ${c.set != null ? `<span class="ribbon" style="background:${R.sets[c.set].color}">${esc(R.sets[c.set].name)}</span>` : ''}
      <span class="c-text">${esc(c.p.t)}</span>
    </button>`;
  }
  function capHtml(p) {
    const cs = R.cap[p].slice().sort((a, b) => FKEYS.indexOf(a.p.f) - FKEYS.indexOf(b.p.f) || b.rank - a.rank);
    if (!cs.length) return '<span class="none">まだ消火した案件はありません</span>';
    let h = cs.map((c) => `<button class="capc ${R.justCap === c.p.k ? 'pop' : ''}" data-k="${esc(c.p.k)}" style="--fc:${FIELDS[c.p.f].color}" title="${esc(c.p.t)}（クリックで元の過去問）">${c.set != null ? `<i class="rb" style="background:${R.sets[c.set].color}"></i>` : ''}${esc(c.p.k)} ${fire(c.rank)}</button>`).join('');
    h += calcYaku(p).map((y) => `<span class="yk">${esc(y.name)} ${y.pts}点</span>`).join('');
    if (R.koi[p]) h += '<span class="yk koi">こいこい中</span>';
    return h;
  }
  function render() {
    $('#score').innerHTML = `<span>第${G.round}局</span>
      <span class="pt" id="pt0">あなた <b>${G.score[0]}</b> / ${TARGET}</span>
      <span class="pt" id="pt1">相手 <b>${G.score[1]}</b> / ${TARGET}</span>`;
    $('#btn-quit').textContent = net ? '降参する' : 'やめる';
    $('#opp-label').textContent = net ? '相手（ネット対戦）' : '相手（' + LEVELS[save.level].name + '）';
    $('#cpu-hand').textContent = '手札 ' + R.hand[1].length + '枚';
    $('#stock').textContent = `これから起きる案件 ${R.cstock.length}件`;
    $('#sets').innerHTML = '<span class="sets-head">この局の特定役（同じ帯を' + SET_NEED + '件）</span>' +
      R.sets.map((s) => `<span class="ribbon" style="background:${s.color}">${esc(s.name)}</span>`).join('');
    $('#koi-me').hidden = !R.koi[0];
    $('#koi-cpu').hidden = !R.koi[1];
    $('#cpu-cap').innerHTML = capHtml(1);
    $('#my-cap').innerHTML = capHtml(0);
    document.querySelector('.side.cpu').classList.toggle('turn', R.turn === 1);
    document.querySelector('.side.me').classList.toggle('turn', R.turn === 0);

    const sel = pending && pending.sel;
    $('#field').innerHTML = R.field.map((c) => caseHtml(c,
      (sel ? 'can ' : '') + (R.hl === c.p.k ? 'hl ' : '') + (R.fresh === c.p.k ? 'fresh ' : '') + (R.flash === c.p.k ? 'burn ' : ''))).join('')
      || '<span class="field-empty">場の案件はすべて鎮火しました</span>';
    const playable = pending && pending.hint ? new Set(R.field.map((c) => c.p.k)) : null;
    $('#hand').innerHTML = R.hand[0].map((p) =>
      `<button class="kcard ${pending ? 'can' : ''} ${sel === p.k ? 'sel' : ''} ${playable && playable.has(p.k) ? 'hint' : ''}" data-k="${esc(p.k)}"><small>${esc(FIELDS[p.f].name)}</small>${esc(p.k)}</button>`).join('')
      || '<span class="none">手札なし</span>';
    $('#msg').innerHTML = '<span>' + esc(R.msg) + '</span>' +
      (pending ? `<button class="btn tiny swap-btn">${sel ? '合う案件がない → この札を引き直す' : '出せる札がない → パス'}</button>` +
        `<button class="btn tiny hint-btn" ${R.hints > 0 && !pending.hint ? '' : 'disabled'}>ヒント（残り${R.hints}回）</button>` : '');
    $('#steps').innerHTML = (R.turn === 1 ? '<em>相手の番</em>' : R.turn === 0 ? '<em>あなたの番</em>' : '') +
      STEPS.map((s, i) => `<span class="${R.turn === 0 && R.step === i + 1 ? 'on' : ''}">${i + 1}. ${s}</span>`).join('<i>›</i>');
    $('#my-yaku').innerHTML = progressHtml();
  }
  const say = (m) => { R.msg = m; render(); };

  // ---- プレイヤーの入力 ----
  $('#hand').addEventListener('click', (e) => {
    const b = e.target.closest('.kcard');
    if (!b || !pending) return;
    pending.sel = b.dataset.k;
    R.step = 2;
    R.msg = `「${pending.sel}」を選択中。これで解決できると思う炎上案件をクリックしてください。`;
    render();
  });
  $('#field').addEventListener('click', (e) => {
    const b = e.target.closest('.pcard');
    if (!b || !pending || !pending.sel) return;
    const pp = pending; pending = null;
    pp.resolve({ kw: pp.sel, target: b.dataset.k });
  });
  $('#msg').addEventListener('click', (e) => {
    if (e.target.closest('.hint-btn') && pending && !pending.hint && R.hints > 0) {
      R.hints--;
      pending.hint = true;
      const onField = new Set(R.field.map((c) => c.p.k));
      const n = R.hand[0].filter((p) => onField.has(p.k)).length;
      say(n ? `ヒント：光っている${n}枚が、いま場の案件に出せるキーワードです。`
            : 'ヒント：いま出せるキーワードは手札にありません。引き直しましょう。');
      return;
    }
    if (!e.target.closest('.swap-btn') || !pending) return;
    const pp = pending; pending = null;
    pp.resolve({ kw: pp.sel || null, target: null });
  });
  const capClick = (e) => {
    const b = e.target.closest('.capc');
    if (b) openQuestion(PAIRS.find((p) => p.k === b.dataset.k));
  };
  $('#my-cap').addEventListener('click', capClick);
  $('#cpu-cap').addEventListener('click', capClick);
  $('#btn-help').addEventListener('click', showHelp);

  // ---- 1手の処理 ----
  // kw(キーワード札) を target(案件札) に当てる。target が null なら引き直し/パス。
  async function act(p, kw, target) {
    const g = G;
    const who = p === 0 ? 'あなた' : '相手';
    const hand = R.hand[p];
    R.step = 3;
    if (!target) {
      if (kw) { hand.splice(hand.indexOf(kw), 1); R.kstock.unshift(kw); }
      R.passes++;
      say(kw ? `${who}はキーワードを1枚引き直しました。` : `${who}はパスしました。`);
      await sleep(p === 0 ? 700 : 1300);
    } else {
      R.passes = 0;
      const ok = kw === target.p;
      if (p === 1) {
        R.hl = target.p.k;
        say(`相手が「${kw.k}」で案件に挑戦…`);
        await sleep(500);
        await flyChip(kw.k, $('#cpu-hand').getBoundingClientRect(), caseEl(target.p.k));
        await sleep(500);
        if (g !== G) return;
        R.hl = null;
      } else {
        record(target.p, ok);
        const src = [...document.querySelectorAll('#hand .kcard')].find((b) => b.dataset.k === kw.k);
        if (src) {
          const from = src.getBoundingClientRect();
          src.style.visibility = 'hidden';
          await flyChip(kw.k, from, caseEl(target.p.k));
        }
        if (g !== G) return;
      }
      hand.splice(hand.indexOf(kw), 1);
      if (ok) {
        await celebrate(p, kw, target);
        if (g !== G) return;
        R.field.splice(R.field.indexOf(target), 1);
        R.cap[p].push(target);
        R.justCap = target.p.k;
        R.streak[p]++;
        R.maxStreak[p] = Math.max(R.maxStreak[p], R.streak[p]);
        say(`消火成功！ ${who}は「${kw.k}」で案件を解決しました。`);
      } else {
        target.rank = Math.min(3, target.rank + 1);
        R.kstock.unshift(kw);
        R.streak[p] = 0;
        if (p === 0) R.missed.add(target.p);
        R.flash = target.p.k;
        banner('延焼！', '「' + kw.k + '」では消えない… 火が大きくなった', 'ng', 1000);
        say(`延焼！ 「${kw.k}」では解決できず、火が大きくなりました。`);
      }
      await sleep(ok ? 700 : 1400);
      R.justCap = null;
    }
    if (g !== G) return;
    R.flash = null;
    // 手札を補充し、新しい案件を1件めくる
    while (hand.length < HAND && R.kstock.length) hand.push(R.kstock.pop());
    if (R.cstock.length && R.field.length < FIELD + 2) {
      const c = R.cstock.pop();
      R.field.push(c);
      R.fresh = c.p.k;
      say(R.msg + ' ／ 新しい案件が発生！');
      await sleep(900);
      if (g !== G) return;
      R.fresh = null;
    }
    render();
  }

  // 役の確認。上がるなら true
  async function checkYaku(p) {
    const ys = calcYaku(p);
    const tot = yakuTotal(ys);
    if (tot <= R.best[p]) return false;
    R.best[p] = tot;
    const dbl = R.koi[1 - p];
    const last = R.field.length === 0 && R.cstock.length === 0;
    if (p === 0) {
      if (last) return true;
      const g0 = G;
      const i = await dialog('役ができました！', yakuList(ys) +
        `<div class="total">いま上がると ${tot * (dbl ? 2 : 1)}点${dbl ? '（相手がこいこい中なので2倍）' : ''}</div>
         <p class="muted small">「こいこい」と宣言して続ければ、もっと高い点を狙えます。ただし先に相手に上がられると、あなたは0点・相手は2倍です。</p>` +
        (net ? `<p class="muted small">${YAKU_SEC}秒以内に選ばないと、自動的に「上がる」になります。</p>` : ''),
        ['上がる', 'こいこい！'], net ? YAKU_SEC : 0);
      if (g0 !== G) return false;
      if (net) net.send({ t: 'yaku', stop: i === 0 });
      if (i === 0) return true;
      R.koi[0] = true;
      say('あなたは「こいこい」を宣言！ 上がるには、今より高い役が必要です。');
      await banner('こいこい！', 'あなたの宣言 ― 現在の役 ' + tot + '点', 'koi', 1400);
      return false;
    }
    let stop;
    if (net) {
      if (last) return true;
      const g = G;
      say(`相手に役（${ys.map((y) => y.name).join('・')}）ができました。上がるか、こいこいかを選んでいます…`);
      const m = await net.recv('yaku');
      if (g !== G) return false;
      stop = m.stop;
    } else {
      stop = last || tot >= 6 || G.score[1] + tot * (dbl ? 2 : 1) >= TARGET || R.cstock.length <= 3 || Math.random() < 0.45;
    }
    if (stop) return true;
    R.koi[1] = true;
    say(`相手に役（${ys.map((y) => y.name).join('・')}）ができ、「こいこい」を宣言しました。いま上がれば得点2倍のチャンス！`);
    await banner('こいこい！', '相手の宣言 ― 役 ' + tot + '点（' + ys.map((y) => y.name).join('・') + '）', 'koi cpu-koi', 1900);
    return false;
  }

  async function turn(p) {
    const g = G;
    R.turn = p; R.step = 1;
    let kw = null, target = null;
    if (p === 0) {
      R.msg = 'あなたの番：手札からキーワードを1枚選んでください。';
      render();
      await banner('あなたのターンです', TURN_SEC + '秒以内にキーワードを出してください', 'turn', 850);
      if (g !== G) return false;
      let timedOut = false;
      const r = await new Promise((resolve) => {
        pending = { sel: null, resolve };
        render();
        startTimer(TURN_SEC, () => {
          if (!pending) return;
          const pp = pending; pending = null; timedOut = true;
          pp.resolve({ kw: null, target: null });
        });
      });
      stopTimer();
      if (g !== G) return false;
      if (timedOut) { await banner('時間切れ', 'パスになります', 'ng', 900); if (g !== G) return false; }
      if (g !== G) return false;
      if (net) net.send({ t: 'move', kw: r.kw || null, target: r.target || null, timeout: timedOut });
      kw = r.kw ? R.hand[0].find((x) => x.k === r.kw) : null;
      target = r.target ? R.field.find((c) => c.p.k === r.target) : null;
    } else if (net) {
      say('相手の番です。相手が考えています…');
      const m = await net.recv('move');
      if (g !== G) return false;
      if (m.timeout) { await banner('相手は時間切れ', 'パスになります', 'cpu', 900); if (g !== G) return false; }
      kw = m.kw ? R.hand[1].find((x) => x.k === m.kw) || null : null;
      target = kw && m.target ? R.field.find((c) => c.p.k === m.target) || null : null;
    } else {
      say('相手の番です…');
      await sleep(900);
      if (g !== G) return false;
      // 手札の中に、場の案件を解決できるキーワードがあるか
      const worth = (c) => c.rank + (c.set != null ? 1.5 : 0);
      const hits = R.field.filter((c) => R.hand[1].includes(c.p)).sort((a, b) => worth(b) - worth(a));
      if (hits.length && Math.random() < LEVELS[save.level].p) {
        target = hits[0]; kw = target.p;
      } else if (hits.length || (R.hand[1].length && R.field.length && Math.random() < 0.35)) {
        // 読み違えて、合わないキーワードを出してしまう
        const wrong = R.hand[1].filter((k) => !R.field.some((c) => c.p === k));
        const pool = wrong.length ? wrong : R.hand[1];
        kw = pool[Math.floor(Math.random() * pool.length)];
        const cands = R.field.filter((c) => c.p !== kw);
        target = cands.length ? cands[Math.floor(Math.random() * cands.length)] : null;
      } else if (R.hand[1].length) {
        kw = R.hand[1][Math.floor(Math.random() * R.hand[1].length)];
      }
    }
    await act(p, kw, target);
    if (g !== G) return false;
    return checkYaku(p);
  }

  const roundOver = () => (R.field.length === 0 && R.cstock.length === 0) || R.passes >= 4 || (!R.hand[0].length && !R.hand[1].length);

  function reviewHtml() {
    // 外した案件・場に残った案件の答え合わせ
    const set = new Set([...R.missed, ...R.field.map((c) => c.p)]);
    R.cap[0].forEach((c) => set.delete(c.p));
    if (!set.size) return '';
    return '<details class="review"><summary>取り逃した案件の答えを見る（' + set.size + '件）</summary>' +
      [...set].map((p) => `<div><b>${esc(p.k)}</b>${esc(p.t)}</div>`).join('') + '</details>';
  }

  // 負けた局のふり返り: 出せた手札と、場に残った炎上案件の一覧
  function lossHtml() {
    const mine = new Set(R.hand[0]);
    const could = R.field.filter((c) => mine.has(c.p));
    const rest = R.field.filter((c) => !mine.has(c.p));
    const fieldKs = new Set(R.field.map((c) => c.p));
    const missed = [...R.missed].filter((p) => !fieldKs.has(p) && !R.cap[0].some((c) => c.p === p) && !R.cap[1].some((c) => c.p === p));
    const row = (p, rank, cls) => `<div class="${cls}"><b>${esc(p.k)}</b><span>${rank ? fire(rank) + ' ' : ''}${esc(p.t)}</span></div>`;
    let h = '<div class="loss">';
    h += `<h4>出せた手札（${could.length}枚）</h4>`;
    h += could.length
      ? '<p class="muted small">手札にあり、場の案件を消火できたキーワードです。</p>' + could.map((c) => row(c.p, c.rank, 'lrow hit')).join('')
      : '<p class="muted small">この時点で、場の案件に合うキーワードは手札にありませんでした。</p>';
    if (rest.length) h += `<h4>場に残った炎上案件（${rest.length}件）</h4>` + rest.map((c) => row(c.p, c.rank, 'lrow')).join('');
    if (missed.length) h += `<h4>延焼させた案件（${missed.length}件）</h4>` + missed.map((p) => row(p, 0, 'lrow')).join('');
    return h + '</div>';
  }

  // ネット対戦: 局の結果を2人とも確認し終えるまで待つ。先に閉じた側には待機の表示を出す。
  async function waitReady(g) {
    if (!net) return g === G;
    const n = net;
    n.send({ t: 'ready' });
    let el = null;
    const tm = setTimeout(() => {
      if (net !== n || g !== G) return;
      el = document.createElement('div');
      el.className = 'banner cpu';
      el.innerHTML = '<div class="b-main">相手が結果を確認中…</div><div class="b-sub">最長' + REVIEW_SEC + '秒で次へ進みます</div>';
      document.body.appendChild(el);
      say('相手が結果を確認しています。しばらくお待ちください…');
    }, 250);
    await n.recv('ready');
    clearTimeout(tm);
    if (el) el.remove();
    return g === G;
  }

  async function playMatch() {
    const guest = net && !net.host;
    // 計測: 対戦の開始(ネット対戦は2人それぞれの画面で1回ずつ数えられる)
    window.track('match_start', net ? { mode: 'net' } : { mode: 'cpu', level: LEVELS[save.level].name });
    const g = G = { score: [0, 0], round: 1, first: guest ? 1 : 0 };   // ネット対戦は部屋を作った側が先手
    show('s-game');
    if (!net) {
      deal(); render();
      if (!save.seenHelp) { save.seenHelp = true; persist(); await showHelp(); if (g !== G) return; }
    }
    G.round = 0;
    while (g === G) {
      G.round++;
      if (guest) {
        if (R) say('相手が次の局の準備をしています…');
        const m = await net.recv('deal');
        if (g !== G) return;
        loadDeal(m.d);
      } else {
        deal();
        if (net) net.send({ t: 'deal', d: packDeal() });
      }
      render();
      let p = G.first, winner = -1;
      while (g === G && !roundOver()) {
        const done = await turn(p);
        if (g !== G) return;
        if (done) { winner = p; break; }
        p = 1 - p;
      }
      if (g !== G) return;
      R.turn = -1; pending = null;
      if (winner < 0) {
        say('どちらも上がれないまま、この局は終わりました。');
        await dialog('引き分け', '<p>この局は無得点です。</p>' + lossHtml(), ['次の局へ'], net ? REVIEW_SEC : 0);
        if (!(await waitReady(g))) return;
        G.first = 1 - G.first;
      } else {
        const ys = calcYaku(winner);
        const base = yakuTotal(ys);
        const dbl = R.koi[1 - winner];
        const pts = base * (dbl ? 2 : 1);
        banner(winner === 0 ? '上がり！' : '相手の上がり…', pts + '点', winner === 0 ? 'ok' : 'cpu', 1000);
        await sleep(1200);
        if (g !== G) return;
        G.first = 1 - winner;   // 負けた側が次の局の先手
        render();
        const over = G.score[winner] + pts >= TARGET;
        await dialog(winner === 0 ? 'あなたの上がり！' : '相手の上がり…', yakuList(ys) +
          `<div class="total">${dbl ? base + '点 × 2（こいこい返し）＝ ' : ''}${pts}点</div>
           ` + lossHtml(),
          [over ? '得点を受け取る' : '得点を受け取って次の局へ'], net ? REVIEW_SEC : 0);
        if (g !== G) return;
        if (!(await waitReady(g))) return;
        await addPoints(winner, pts);
        if (g !== G) return;
        if (over) {
          G.over = true;
          if (winner === 0) save.wins++; else save.losses++;
          persist();
          const i = await dialog(winner === 0 ? '勝利！ 現場は鎮火しました' : '敗北… 現場はまだ燃えている',
            `<p>${G.score[0]} 対 ${G.score[1]}（${G.round}局）</p><p class="muted small">通算 ${save.wins}勝 ${save.losses}敗</p>`,
            net ? ['タイトルへ'] : ['もう一度対戦', 'タイトルへ']);
          if (g !== G) return;
          if (net) netClose();
          else if (i === 0) { playMatch(); return; }
          G = null; renderTitle(); show('s-title');
          return;
        }
      }
    }
  }

  $('#btn-quit').addEventListener('click', async () => {
    const i = net
      ? await dialog('降参しますか？', '<p>降参すると、この対戦は<b>相手の勝ち</b>になります。</p>', ['つづける', '降参する'])
      : await dialog('対戦をやめますか？', '<p>この対戦の途中経過は残りません。</p>', ['つづける', 'やめる']);
    if (i === 1 && G) {
      if (net && !G.over) { save.losses++; persist(); }   // ネット対戦の途中退出は負け
      netClose(); G = null; pending = null; stopTimer(); renderTitle(); show('s-title'); }
  });

  // ---- タイトル ----
  function renderTitle() {
    const ks = Object.keys(save.kw);
    const found = ks.filter((k) => save.kw[k].c > 0).length;
    const a = ks.reduce((s, k) => s + save.kw[k].a, 0);
    const c = ks.reduce((s, k) => s + save.kw[k].c, 0);
    $('#title-stats').innerHTML = `
      <div class="stat"><b>${save.wins}勝 ${save.losses}敗</b><span>対戦成績</span></div>
      <div class="stat"><b>${found} / ${PAIRS.length}</b><span>解決したことのある案件</span></div>
      <div class="stat"><b>${a ? Math.round((c / a) * 100) + '%' : '―'}</b><span>消火成功率</span></div>`;
    $('#level-chips').innerHTML = LEVELS.map((l, i) => `<button class="chip ${i === save.level ? 'on' : ''}" data-i="${i}">${l.name}</button>`).join('');
    $('#theme-chips').innerHTML = THEMES.map((t) => `<button class="chip ${t.id === save.theme ? 'on' : ''}" data-id="${t.id}">${t.name}</button>`).join('');
    $('#target-label').textContent = TARGET;
    $('#yaku-table').innerHTML = '<tr><th>役</th><th>条件</th><th>点</th></tr>' +
      YAKU_HELP.map((y) => `<tr><td><b>${y[0]}</b></td><td>${y[1]}</td><td>${y[2]}</td></tr>`).join('');
  }
  $('#level-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    save.level = +b.dataset.i; persist(); renderTitle();
  });
  $('#theme-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    save.theme = b.dataset.id; persist(); applyTheme(); renderTitle();
  });
  $('#btn-start').addEventListener('click', () => { playMatch(); });

  // ---- 図鑑(解決したことのある案件だけキーワードが見える) ----
  function renderBook() {
    const ff = $('#f-field').value, fs = $('#f-state').value;
    const ft = $('#f-text').value.trim().toLowerCase();
    const list = PAIRS.filter((p) => {
      const st = save.kw[p.k];
      const found = st && st.c > 0;
      if (ff && p.f !== ff) return false;
      if (fs === 'found' && !found) return false;
      if (fs === 'new' && found) return false;
      if (ft && !((found ? p.k : '') + p.t).toLowerCase().includes(ft)) return false;
      return true;
    });
    $('#book-count').textContent = list.length + '件';
    $('#book-grid').innerHTML = list.map((p) => {
      const st = save.kw[p.k];
      const found = st && st.c > 0;
      return `<button class="tile ${found ? '' : 'new'}" data-k="${esc(p.k)}" style="--fc:${FIELDS[p.f].color}" ${found ? '' : 'disabled'}>
        <b>${found ? esc(p.k) : '？？？'}</b>
        <span class="t">${esc(p.t)}</span>
        <small><span>${esc(FIELDS[p.f].name)}</span><span>${found ? '成功 ' + st.c + '回 ・ 過去問を見る ›' : '未解決'}</span></small>
      </button>`;
    }).join('');
  }
  $('#btn-book').addEventListener('click', () => {
    if (!$('#f-field').options.length) {
      $('#f-field').innerHTML = '<option value="">全分野</option>' + FKEYS.map((k) => `<option value="${k}">${FIELDS[k].name}</option>`).join('');
    }
    renderBook();
    show('s-book');
  });
  $('#btn-book-back').addEventListener('click', () => { renderTitle(); show('s-title'); });
  ['#f-field', '#f-state'].forEach((s) => $(s).addEventListener('change', renderBook));
  $('#f-text').addEventListener('input', renderBook);
  $('#book-grid').addEventListener('click', (e) => {
    const b = e.target.closest('.tile');
    if (b && !b.disabled) openQuestion(PAIRS.find((p) => p.k === b.dataset.k));
  });

  applyTheme();
  renderTitle();
})();
