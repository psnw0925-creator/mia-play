/* Mia 療癒小時光 C-1.5.2-測試版 1 */
/* =====================================================================
   Mia 療癒小時光（mia-play）｜動手玩小遊戲共用橋接檔：games/bridge.js
   遊戲頁面在遊戲程式前放兩行 script：先載入 ../../config.js，再載入 ../bridge.js（加上 data-game="遊戲ID"）
   bridge 負責：登入身分（沿用大廳的 LINE 登入或訪客）、入口來源、送成績、分享代號、
   訪客提醒、維護中掛牌、還沒開放／已收起的畫面。遊戲本身不用管後端。
   ===================================================================== */
(function () {
  'use strict';
  var CFG = window.MIA_PLAY_CONFIG || {};
  var IS_DEMO = typeof MOCK !== 'undefined' && typeof PlayEngine !== 'undefined';
  var me = document.currentScript;
  var pm = location.pathname.match(/\/games\/([a-z0-9][a-z0-9-]+)\//);
  var GAME_ID = (me && me.getAttribute('data-game')) || (pm && pm[1]) || '';
  var LOBBY = IS_DEMO ? '../../index.html' : (CFG.PLAY_URL || '../../');

  /* ---------- 小工具 ---------- */
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { } }, del: function (k) { try { localStorage.removeItem(k); } catch (e) { } } };
  var ss = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) { } } };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var rid = function (n) { var a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '', r = new Uint8Array(n); try { crypto.getRandomValues(r); } catch (e) { for (var j = 0; j < n; j++) r[j] = Math.floor(Math.random() * 256); } for (var i = 0; i < n; i++) s += a[r[i] % a.length]; return s; };
  var md = function (iso) { if (!iso) return ''; var d = new Date(new Date(iso).getTime() + 8 * 3600e3); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); };
  var fmt = function (iso) { if (!iso) return ''; var d = new Date(new Date(iso).getTime() + 8 * 3600e3), W = '日一二三四五六'; return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '（' + W[d.getUTCDay()] + '）' + ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); };
  var onBody = function (fn) { if (document.body) fn(); else document.addEventListener('DOMContentLoaded', fn); };

  /* ---------- 身分：和大廳同一套（LINE 登入過就認得；沒有就是這支手機的訪客） ---------- */
  var Session = {
    own: IS_DEMO ? 'miaplay.demo.session' : 'miaplay.session',
    shared: IS_DEMO ? 'miaplay.demo.shared' : 'mia.session',
    read: function (k) { var s = null; try { s = JSON.parse(ls.get(k) || 'null'); } catch (e) { } if (s && s.expiresAt && s.expiresAt < new Date().toISOString()) return null; return s && s.token ? s : null; },
    get: function () { var o = this.read(this.own); if (o) return o; var s = this.read(this.shared); if (s && ss.get('miaplay.skip') === s.token) return null; return s; },
    drop: function () { if (this.read(this.own)) { ls.del(this.own); return; } var s = this.read(this.shared); if (s) ss.set('miaplay.skip', s.token); },
    token: function () { var s = this.get(); return s ? s.token : ''; }
  };
  var guestId = function () { var g = ls.get('miaplay.guest'); if (!g) { g = rid(16); ls.set('miaplay.guest', g); } return g; };

  /* ---------- 入口：?from=line|ig|booking|care|share，?ref=分享人（和大廳共用） ---------- */
  (function () {
    var q = new URLSearchParams(location.search);
    if (q.get('from') || q.get('ref')) {
      ss.set('miaplay.entry', JSON.stringify({ source: q.get('from') || (q.get('ref') ? 'share' : 'direct'), ref: q.get('ref') || '' }));
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { }
    }
  })();
  var entry = function () { try { return JSON.parse(ss.get('miaplay.entry') || 'null') || { source: 'direct', ref: '' }; } catch (e) { return { source: 'direct', ref: '' }; } };

  /* ---------- 呼叫後端 ---------- */
  function ApiError(code, message, data) { this.code = code; this.message = message || '系統忙碌中，請稍後再試'; this.data = data; }
  function api(action, data, retried) {
    var token = Session.token(); data = Object.assign({ guestId: guestId(), gameId: GAME_ID }, data || {});
    var p = IS_DEMO ? MOCK.call(action, data, token).catch(function (e) { throw new ApiError(e.code || 'INTERNAL', e.message, e.data); })
      : (!/^https:\/\//.test(CFG.PLAY_GAS_URL || '') ? Promise.reject(new ApiError('CONFIG', '網站還沒設定完成（PLAY_GAS_URL）'))
        : fetch(CFG.PLAY_GAS_URL, { method: 'POST', redirect: 'follow', body: JSON.stringify({ action: action, token: token, data: data }) })
          .then(function (r) { return r.json(); })
          .then(function (j) { if (!j.ok) throw new ApiError(j.error && j.error.code || 'INTERNAL', j.error && j.error.message, j.error && j.error.data); return j.data; }));
    return p.catch(function (e) {
      if (!(e instanceof ApiError)) e = new ApiError('NETWORK', '無法連線，請稍後再試');
      if (e.code === 'MAINTENANCE') View.maint(e.data || {});
      if (e.code === 'BLOCKED') View.blocked();
      if (['AUTH_EXPIRED', 'AUTH_INVALID', 'AUTH_REQUIRED'].indexOf(e.code) >= 0 && token && !retried) { Session.drop(); View.toast('LINE 登入已過期，這一場先用訪客紀錄'); return api(action, data, true); }
      throw e;
    });
  }

  /* ---------- 畫面：提醒條、掛牌、小提示 ---------- */
  var View = {
    css: '.mpb{position:fixed;z-index:9000;left:50%;transform:translateX(-50%);font-family:"Noto Sans TC",system-ui,sans-serif;box-sizing:border-box}' +
      '.mpb *{box-sizing:border-box}' +
      '.mpb-bar{top:max(8px,env(safe-area-inset-top));width:min(372px,calc(100% - 16px));display:flex;gap:8px;align-items:center;background:#FFF8EC;border:1px solid #EAD6B8;border-radius:14px;padding:8px 10px;color:#5A4632;font-size:12.5px;line-height:1.5;box-shadow:0 6px 18px rgba(60,40,20,.12)}' +
      '.mpb-bar a{color:#8A3A24;font-weight:700;white-space:nowrap}.mpb-bar button{margin-left:auto;min-width:36px;min-height:36px;border:0;background:none;font-size:18px;color:#8A7466;cursor:pointer}' +
      '.mpb-toast{bottom:max(18px,env(safe-area-inset-bottom));background:#3B302A;color:#FFF4EE;border-radius:999px;padding:10px 18px;font-size:13.5px;font-weight:700;max-width:calc(100% - 32px);text-align:center;box-shadow:0 6px 18px rgba(0,0,0,.2)}' +
      '.mpb-full{inset:0;left:0;transform:none;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:12px;padding:28px 22px;background:linear-gradient(180deg,#FFF4EE,#FDE6DB 60%,#F8D3C3);color:#3B302A;overflow:auto}' +
      '.mpb-full h1{font-family:"Noto Serif TC",serif;font-size:23px;color:#5A4632;margin:0}.mpb-full p{margin:0;color:#6E6159;font-size:14.5px;line-height:1.7}' +
      '.mpb-full .tm{background:#fff;border:1px solid #EBD9CF;border-radius:14px;padding:10px 20px}.mpb-full .tm b{display:block;font-size:21px;color:#8A3A24}' +
      '.mpb-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 26px;border-radius:999px;border:0;background:#B5523B;color:#fff;font:700 15px "Noto Sans TC",sans-serif;cursor:pointer;text-decoration:none}' +
      '.mpb-btn.l{background:#fff;color:#8A3A24;border:1.5px solid #E3C6B8}' +
      '.mpb-board{inset:0;left:0;transform:none;display:flex;align-items:flex-end;justify-content:center;background:rgba(40,28,22,.45)}' +
      '.mpb-board .in{width:min(420px,100%);max-height:80vh;overflow:auto;background:#FFFCF8;border-radius:22px 22px 0 0;padding:18px 18px calc(18px + env(safe-area-inset-bottom));color:#3B302A}' +
      '.mpb-board h2{font-family:"Noto Serif TC",serif;font-size:19px;margin:0 0 8px;color:#5A4632}.mpb-row{display:flex;gap:10px;align-items:center;padding:9px 4px;border-bottom:1px solid #F1E4DA;font-size:14px}' +
      '.mpb-row .n{width:26px;font-weight:800;color:#8A3A24}.mpb-row .s{margin-left:auto;font-weight:800;font-variant-numeric:tabular-nums}.mpb-row.me{background:#FBEDE5;border-radius:10px}' +
      '@keyframes mpbw{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}.mpb-sign{animation:mpbw 3s ease-in-out infinite;transform-origin:50% 10%}@media (prefers-reduced-motion:reduce){.mpb-sign{animation:none}}',
    style: function () { if (!document.getElementById('mpbcss')) { var s = document.createElement('style'); s.id = 'mpbcss'; s.textContent = this.css; document.head.appendChild(s); } },
    el: function (cls, html, label) { this.style(); var d = document.createElement('div'); d.className = 'mpb ' + cls; d.innerHTML = html; if (label) { d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', label); } document.body.appendChild(d); return d; },
    toast: function (m) { var self = this; onBody(function () { var t = self.el('mpb-toast', esc(m)); t.setAttribute('role', 'status'); setTimeout(function () { t.remove(); }, 3200); }); },
    bar: null,
    guest: function (text) {
      var self = this, k = 'miaplay.guestBar.' + GAME_ID; if (ss.get(k) && !(B.state && B.state.preview)) return; ss.set(k, '1');
      onBody(function () {
        self.bar = self.el('mpb-bar', '<span>' + esc(text) + (B.state && B.state.preview ? '' : ' <a href="' + esc(LOBBY) + '#/me">到大廳用 LINE 登入</a>') + '</span><button type="button" aria-label="關閉提醒">×</button>');
        self.bar.setAttribute('role', 'note');
        self.bar.querySelector('button').onclick = function () { self.hideBar(); };
        setTimeout(function () { self.hideBar(); }, 9000);
      });
    },
    hideBar: function () { if (this.bar) { this.bar.remove(); this.bar = null; } },
    full: null,
    page: function (html, label) { var self = this; onBody(function () { if (self.full) self.full.remove(); self.full = self.el('mpb-full', html, label); var b = self.full.querySelector('button,a'); if (b) b.focus(); }); },
    cone: '<svg width="110" viewBox="0 0 150 170" aria-hidden="true"><ellipse cx="75" cy="160" rx="60" ry="7" fill="rgba(90,46,34,.15)"/><rect x="20" y="146" width="110" height="14" rx="4" fill="#E06A3B"/><path d="M60 18 Q75 8 90 18 L118 146 H32 Z" fill="#F07D45"/><path d="M53 52 H97 L103 78 H47 Z" fill="#FFF4EE"/><path d="M42 102 H108 L113 124 H37 Z" fill="#FFF4EE"/></svg>',
    sign: function (t1, t2) { return '<svg class="mpb-sign" width="150" viewBox="0 0 190 170" aria-hidden="true"><path d="M40 165 L70 20 M150 165 L120 20" stroke="#C9A35A" stroke-width="6" stroke-linecap="round"/><path d="M95 18 L60 44 M95 18 L130 44" stroke="#8A7466" stroke-width="2"/><circle cx="95" cy="16" r="5" fill="#8A7466"/><rect x="34" y="44" width="122" height="66" rx="12" fill="#fff" stroke="#B5523B" stroke-width="3"/><text x="95" y="76" text-anchor="middle" font-family="Noto Serif TC,serif" font-size="23" font-weight="700" fill="#8A3A24">' + t1 + '</text><text x="95" y="99" text-anchor="middle" font-family="Noto Sans TC,sans-serif" font-size="12" fill="#6E6159">' + t2 + '</text></svg>'; },
    maintOn: false,
    maint: function (m, updating) {
      if (this.maintOn) return; this.maintOn = true; this.hideBar();
      var end = m && m.end && !updating ? fmt(m.end) : '';
      this.page('<div style="display:flex;align-items:flex-end">' + this.sign(updating ? '更新中' : '維護中', updating ? '馬上就好' : '整理一下，馬上回來') + this.cone + '</div>' +
        '<h1>' + (updating ? '正在更新' : '正在整理中') + '</h1><p>' + (updating ? 'Mia 療癒小時光正在更新，<br>過幾分鐘再試試，好了會自動回來。' : 'Mia 療癒小時光在做一點小整理，<br>你的紀錄和稱號都好好的。') + '</p>' +
        (m && m.msg ? '<p>' + esc(m.msg) + '</p>' : '') + (end ? '<div class="tm"><span style="font-size:12.5px;color:#6E6159">預計完成</span><b>' + end + '</b></div>' : '') +
        '<button type="button" class="mpb-btn" data-r>重新整理看看</button><a class="mpb-btn l" href="' + esc(LOBBY) + '">回大廳</a>', '維護中');
      var self = this; onBody(function () { var r = self.full && self.full.querySelector('[data-r]'); if (r) r.onclick = function () { location.reload(); }; });
      setInterval(function () { api('ping', {}).then(function (r) { if (!r.maint || r.maint.phase !== 'on') location.reload(); }).catch(function () { }); }, updating ? 30000 : 60000);
    },
    blocked: function () { if (this.maintOn) return; this.maintOn = true; this.hideBar(); this.page('<div style="font-size:52px;color:#8A7466" aria-hidden="true">⊖</div><h1>目前無法參加</h1><p>這個帳號目前無法使用 Mia 療癒小時光。</p>', '目前無法參加'); },
    closed: function (s) {
      var soon = s.status === 'upcoming';
      this.page('<div style="font-size:54px" aria-hidden="true">' + (soon ? '⏳' : '🥣') + '</div><h1>' + esc(s.title) + '</h1>' +
        '<p>' + (soon ? md(s.startAt) + ' 開放，到時候再來玩' : '這款遊戲已經收起來了，謝謝你來玩') + '</p>' +
        (s.best ? '<div class="tm"><span style="font-size:12.5px;color:#6E6159">你的最高分</span><b>' + Number(s.best.score).toLocaleString('en-US') + (s.best.rank ? '・第 ' + s.best.rank + ' 名' : '') + '</b></div>' : '') +
        '<a class="mpb-btn" href="' + esc(LOBBY) + (soon ? '' : '#/g/' + encodeURIComponent(GAME_ID)) + '">' + (soon ? '回大廳' : '看最終排行榜') + '</a>' + (soon ? '' : '<a class="mpb-btn l" href="' + esc(LOBBY) + '">回大廳</a>'), soon ? '還沒開放' : '已經收起來了');
    },
    board: function (b) {
      var self = this, rows = (b.top || []).map(function (x) { return '<div class="mpb-row' + (x.me ? ' me' : '') + '"><span class="n">' + x.rank + '</span><span>' + esc(x.name) + (x.me ? '（你）' : '') + '</span><span class="s">' + Number(x.score).toLocaleString('en-US') + '</span></div>'; }).join('');
      var mine = b.mine && b.mine.rank > (b.top || []).length ? '<div class="mpb-row me"><span class="n">' + b.mine.rank + '</span><span>你</span><span class="s">' + Number(b.mine.score).toLocaleString('en-US') + '</span></div>' : '';
      onBody(function () {
        var d = self.el('mpb-board', '<div class="in"><h2>本週排行</h2><p style="margin:0 0 6px;font-size:12.5px;color:#6E6159">' + (b.total || 0) + ' 人參加・每個人只算最高分・名字只顯示頭尾一個字</p>' + (rows || '<p style="color:#6E6159">還沒有人上榜，你可以當第一個</p>') + mine +
          (B.state && B.state.king ? '<p style="margin:10px 0 0;font-size:12px;color:#6E6159">收起時前 3 名拿到「' + esc(B.state.king) + '」稱號</p>' : '') + '<button type="button" class="mpb-btn l" style="width:100%;margin-top:12px">關閉</button></div>', '本週排行');
        d.querySelector('button').onclick = function () { d.remove(); };
        d.addEventListener('click', function (e) { if (e.target === d) d.remove(); });
        d.querySelector('button').focus();
      });
    }
  };

  /* ---------- 斷線時先把成績存起來，下次打開自動補送 ---------- */
  var PEND = 'miaplay.pending.' + GAME_ID;
  var pending = { all: function () { try { return JSON.parse(ls.get(PEND) || '[]'); } catch (e) { return []; } }, save: function (a) { if (a.length) ls.set(PEND, JSON.stringify(a.slice(-3))); else ls.del(PEND); } };
  function flushPending() {
    var list = pending.all(); if (!list.length) return;
    pending.save([]);
    list.reduce(function (p, x) { return p.then(function () { return api('arcadeSubmit', x).catch(function (e) { if (e.code === 'NETWORK') pending.save(pending.all().concat([x])); }); }); }, Promise.resolve());
  }

  /* ---------- 給遊戲用的介面 ---------- */
  var B = window.MiaPlayBridge = {
    gameId: GAME_ID, lobby: LOBBY, comboTarget: 10, state: null, demo: IS_DEMO,
    submit: function (result) {
      var en = entry(), body = { result: result, source: en.source, ref: en.ref };
      return api('arcadeSubmit', body).then(function (r) {
        if (r.comboTarget) B.comboTarget = r.comboTarget;
        if (r.ref && B.state) B.state.ref = r.ref;
        (r.newTitles || []).forEach(function (t, i) { setTimeout(function () { View.toast('解鎖新稱號：' + t.name); }, 900 + i * 1700); });
        (r.newThemes || []).forEach(function (t, i) { setTimeout(function () { View.toast('解鎖大廳主題「' + t.name + '」'); }, 900 + ((r.newTitles || []).length + i) * 1700); });
        return r;
      }).catch(function (e) {
        if (e.code === 'NETWORK') { pending.save(pending.all().concat([body])); return { rankText: '成績先存在這支手機，連上網路後會自動補送' }; }
        if (e.code === 'GAME_CLOSED') return { rankText: '這款遊戲已經收起來了，這一場不列入排行' };
        if (e.code === 'MAINTENANCE') return { rankText: '網站維護中，這一場沒有送出' };
        if (e.code === 'BLOCKED') return { rankText: '目前無法參加' };
        return { rankText: e.message };
      });
    },
    shareUrl: function (url) {
      var ref = (B.state && B.state.ref) || ('G:' + guestId());
      try { var u = new URL(url, location.href); u.searchParams.set('ref', ref); if (!u.searchParams.get('from')) u.searchParams.set('from', 'share'); return u.href; } catch (e) { return url + (url.indexOf('?') < 0 ? '?' : '&') + 'ref=' + encodeURIComponent(ref); }
    },
    showBoard: function () { return api('board', {}).then(function (b) { View.board(b); }).catch(function (e) { View.toast(e.message); }); }
  };

  window.addEventListener('miaplay:start', function () {
    View.hideBar();
    api('arcadeStart', {}).then(function (r) { if (r && r.comboTarget) B.comboTarget = r.comboTarget; }).catch(function () { });
  });
  window.addEventListener('miaplay:share', function (e) {
    var how = e && e.detail && e.detail.how;
    api('share', { kind: how === 'image' ? 'image' : 'native' }).then(function (r) { (r.newTitles || []).forEach(function (t) { View.toast('解鎖新稱號：' + t.name); }); }).catch(function () { });
  });

  /* ---------- 進頁面 ---------- */
  if (!GAME_ID) { console.warn('bridge.js：找不到遊戲 ID（請在 script 加 data-game）'); return; }
  if (!ss.get('miaplay.visited')) { ss.set('miaplay.visited', '1'); var en0 = entry(); api('visit', { source: en0.source, ref: en0.ref }).catch(function () { }); }
  B.ready = api('arcadeState', {}).then(function (s) {
    B.state = s; B.comboTarget = s.comboTarget || 10;
    if (s.status !== 'open') { View.closed(s); return s; }
    if (s.preview) { ss.set('miaplay.guestBar.' + GAME_ID, ''); View.guest('管理員試玩：還沒開放，這幾場的成績不會記錄、不進排行。'); }
    else if (!s.user) View.guest(s.notice || '你目前是訪客遊玩，紀錄只存在這支手機。');
    flushPending();
    return s;
  }).catch(function (e) {
    if (e.code === 'NETWORK' && navigator.onLine !== false && !IS_DEMO) View.maint(null, true);
    else if (e.code === 'NOT_FOUND') View.page('<h1>找不到這款遊戲</h1><p>可能已經下架了</p><a class="mpb-btn" href="' + esc(LOBBY) + '">回大廳</a>', '找不到遊戲');
    return null;
  });
})();
