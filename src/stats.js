/* Thống kê truy cập trong trang /quan-ly/: đọc thẳng GA4 Data API bằng tài khoản Google của chủ web.
   Cần: Mã thuộc tính GA4 (số) + OAuth Client ID (Web, origin https://topchill.vn). Không lưu khoá bí mật nào. */
(function () {
  'use strict';
  var CFG = window.TC_STATS || {};
  var LS = 'tc-stats-cfg', TK = 'tc-stats-tok';
  var LOOKER = CFG.looker || '';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var nf = function (n) { return Math.round(n).toLocaleString('vi-VN'); };
  function conf() { var o = {}; try { o = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) {} return { pid: o.pid || CFG.propertyId || '', cid: o.cid || CFG.clientId || '' }; }
  function tok() { try { var t = JSON.parse(sessionStorage.getItem(TK) || 'null'); if (t && t.exp > Date.now() + 60000) return t.t; } catch (e) {} return ''; }

  var RANGES = {
    today: { label: 'Hôm nay', cur: ['today', 'today'], prev: ['yesterday', 'yesterday'], vs: 'hôm qua', hourly: true },
    yesterday: { label: 'Hôm qua', cur: ['yesterday', 'yesterday'], prev: ['2daysAgo', '2daysAgo'], vs: 'hôm kia', hourly: true },
    d7: { label: '7 ngày', cur: ['6daysAgo', 'today'], prev: ['13daysAgo', '7daysAgo'], vs: '7 ngày trước đó' },
    d30: { label: '30 ngày', cur: ['29daysAgo', 'today'], prev: ['59daysAgo', '30daysAgo'], vs: '30 ngày trước đó' }
  };
  var range = 'today', liveTimer = null, busy = false;
  var CH = { 'Organic Search': 'Google tìm kiếm', 'Paid Search': 'Quảng cáo Google', 'Direct': 'Vào thẳng', 'Referral': 'Web khác dẫn sang', 'Organic Social': 'Mạng xã hội', 'Paid Social': 'Quảng cáo MXH', 'Unassigned': 'Chưa xác định', 'Cross-network': 'Quảng cáo đa kênh', 'AI Assistant': 'Trợ lý AI (ChatGPT, Gemini…)', 'Display': 'Quảng cáo hiển thị', 'Email': 'Email', 'Organic Video': 'Video', 'Paid Video': 'Quảng cáo video', 'Organic Shopping': 'Mua sắm' };
  var DEV = { mobile: 'Điện thoại', desktop: 'Máy tính', tablet: 'Máy tính bảng', smart_tv: 'TV' };

  function api(path, body) {
    var p = conf();
    return fetch('https://analyticsdata.googleapis.com/v1beta/properties/' + encodeURIComponent(p.pid) + path, {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + tok(), 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function dr(R) { return [{ startDate: R.cur[0], endDate: R.cur[1], name: 'cur' }, { startDate: R.prev[0], endDate: R.prev[1], name: 'prev' }]; }
  function rows(rep) { return (rep && rep.rows) || []; }
  function dv(r, i) { return r.dimensionValues[i].value; }
  function mv(r, i) { return +r.metricValues[i].value || 0; }

  /* ---------- khung ---------- */
  function shell() {
    var box = $('stWrap'); if (!box) return null;
    if (!box.dataset.ok) {
      box.dataset.ok = 1;
      box.innerHTML =
        '<div class="st-head"><div class="st-chips" role="tablist">' + Object.keys(RANGES).map(function (k) { return '<button type="button" data-rg="' + k + '"' + (k === range ? ' class="on"' : '') + '>' + RANGES[k].label + '</button>'; }).join('') + '</div>' +
        '<span class="st-live" id="stLive" hidden><i></i><b>0</b> người đang xem</span></div>' +
        '<div id="stBody"></div>' +
        '<div class="st-foot"><button type="button" class="st-lnk" id="stCfgBtn">⚙ Cài đặt kết nối</button>' + (LOOKER ? ' · <a href="' + esc(LOOKER) + '" target="_blank" rel="noopener">Mở báo cáo Looker Studio ↗</a>' : '') + ' · <button type="button" class="st-lnk" id="stOut">Đăng xuất Google</button></div>';
      box.querySelector('.st-chips').onclick = function (e) {
        var b = e.target.closest('[data-rg]'); if (!b || busy) return; range = b.dataset.rg;
        box.querySelectorAll('[data-rg]').forEach(function (x) { x.classList.toggle('on', x === b); }); load();
      };
      $('stCfgBtn').onclick = function () { setup(true); };
      $('stOut').onclick = function () { try { sessionStorage.removeItem(TK); } catch (e) {} stopLive(); login(); };
    }
    return $('stBody');
  }

  function setup(force) {
    var body = shell(), p = conf();
    $('stLive').hidden = true; stopLive();
    body.innerHTML = '<div class="st-card st-setup"><h3>Kết nối Google Analytics</h3>' +
      '<p class="help">Làm một lần. Dán 2 mã dưới đây (không phải mật khẩu, không phải khoá bí mật).</p>' +
      '<div class="fld"><label for="stPid">Mã thuộc tính GA4 <small>dãy số, xem ở GA4 → Quản trị → Chi tiết thuộc tính</small></label><input id="stPid" inputmode="numeric" placeholder="VD: 471234567" value="' + esc(p.pid) + '"></div>' +
      '<div class="fld"><label for="stCid">OAuth Client ID <small>kết thúc bằng .apps.googleusercontent.com</small></label><input id="stCid" placeholder="1234…apps.googleusercontent.com" value="' + esc(p.cid) + '"></div>' +
      '<button class="btn btn-gold" type="button" id="stSave">Lưu &amp; đăng nhập Google</button><p class="msg" id="stMsg" role="status"></p>' +
      (LOOKER ? '<p class="help">Chưa có 2 mã này? Tạm xem <a href="' + esc(LOOKER) + '" target="_blank" rel="noopener">báo cáo Looker Studio ↗</a>.</p>' : '') + '</div>';
    $('stSave').onclick = function () {
      var pid = $('stPid').value.replace(/\D/g, ''), cid = $('stCid').value.trim();
      if (!/^\d{6,12}$/.test(pid)) { say('Mã thuộc tính là dãy số (không phải G-…).', 'err'); return; }
      if (!/\.apps\.googleusercontent\.com$/.test(cid)) { say('Client ID phải kết thúc bằng .apps.googleusercontent.com', 'err'); return; }
      try { localStorage.setItem(LS, JSON.stringify({ pid: pid, cid: cid })); } catch (e) {}
      signIn();
    };
  }
  function say(t, c) { var m = $('stMsg'); if (m) { m.textContent = t; m.className = 'msg ' + (c || ''); } }

  function login(err) {
    var body = shell(); $('stLive').hidden = true;
    body.innerHTML = '<div class="st-card st-login"><div class="st-big">📊</div><h3>Đăng nhập Google để xem thống kê</h3>' +
      '<p class="help">Dùng tài khoản Google đang quản lý Google Analytics của TopChill. Phiên đăng nhập giữ khoảng 1 giờ.</p>' +
      '<button class="btn btn-gold" type="button" id="stIn">Đăng nhập Google</button><p class="msg ' + (err ? 'err' : '') + '" id="stMsg" role="status">' + esc(err || '') + '</p></div>';
    $('stIn').onclick = signIn;
  }

  var gisP = null;
  function gis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (gisP) return gisP;
    gisP = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = function () { gisP = null; no(new Error('Không tải được Google Sign-In. Kiểm tra mạng.')); }; document.head.appendChild(s); });
    return gisP;
  }
  function signIn() {
    var p = conf(); if (!p.pid || !p.cid) { setup(); return; }
    say('Đang mở cửa sổ đăng nhập Google…', 'wait');
    gis().then(function () {
      google.accounts.oauth2.initTokenClient({
        client_id: p.cid, scope: 'https://www.googleapis.com/auth/analytics.readonly',
        callback: function (r) {
          if (r.error) { login('Đăng nhập không thành công: ' + r.error); return; }
          try { sessionStorage.setItem(TK, JSON.stringify({ t: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 })); } catch (e) {}
          load();
        },
        error_callback: function (e) { login(e && e.type === 'popup_closed' ? 'Bạn đã đóng cửa sổ đăng nhập.' : 'Trình duyệt chặn cửa sổ đăng nhập. Cho phép popup rồi thử lại.'); }
      }).requestAccessToken();
    }).catch(function (e) { say(e.message, 'err'); });
  }

  /* ---------- tải số liệu ---------- */
  function load() {
    var body = shell(); if (!body) return;
    var p = conf(); if (!p.pid || !p.cid) { setup(); return; }
    if (!tok()) { login(); return; }
    var R = RANGES[range], thisRange = range; busy = true;
    body.innerHTML = '<div class="st-load">Đang tải số liệu ' + R.label.toLowerCase() + '…</div>';
    var trendDim = R.hourly ? 'hour' : 'date';
    var reqs = [
      { dateRanges: dr(R), metrics: ['activeUsers', 'sessions', 'screenPageViews', 'userEngagementDuration', 'engagementRate', 'newUsers'].map(function (n) { return { name: n }; }) },
      { dateRanges: dr(R), dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: ['click_call', 'call_click', 'click_zalo', 'click_telegram', 'generate_lead'] } } } },
      { dateRanges: [{ startDate: R.cur[0], endDate: R.cur[1] }], dimensions: [{ name: trendDim }], metrics: [{ name: 'activeUsers' }, { name: 'sessions' }], orderBys: [{ dimension: { dimensionName: trendDim } }], limit: 100 },
      { dateRanges: [{ startDate: R.cur[0], endDate: R.cur[1] }], dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }], orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }], limit: 10 },
      { dateRanges: [{ startDate: R.cur[0], endDate: R.cur[1] }], dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 8 }
    ];
    var reqs2 = [
      { dateRanges: [{ startDate: R.cur[0], endDate: R.cur[1] }], dimensions: [{ name: 'deviceCategory' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }], limit: 5 },
      { dateRanges: [{ startDate: R.cur[0], endDate: R.cur[1] }], dimensions: [{ name: 'city' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }], limit: 8 },
      { dateRanges: [{ startDate: R.cur[0], endDate: R.cur[1] }], dimensions: [{ name: 'deviceCategory' }], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'click_call' } } } }
    ];
    Promise.all([api(':batchRunReports', { requests: reqs }), api(':batchRunReports', { requests: reqs2 })]).then(function (res) {
      busy = false; if (range !== thisRange) return;
      render(R, res[0].reports || [], res[1].reports || []);
      live();
    }, function (e) {
      busy = false;
      if (e.status === 401) { try { sessionStorage.removeItem(TK); } catch (x) {} login('Phiên đăng nhập đã hết, đăng nhập lại nhé.'); return; }
      if (e.status === 403) { login('Tài khoản Google này chưa có quyền xem Google Analytics của TopChill, hoặc chưa bật Google Analytics Data API. Chi tiết: ' + e.message); return; }
      if (e.status === 400 || e.status === 404) { setup(); say('Mã thuộc tính GA4 không đúng. Chi tiết: ' + e.message, 'err'); return; }
      body.innerHTML = '<div class="st-card"><p class="msg err">Không tải được số liệu: ' + esc(e.message) + '</p><button class="btn btn-gold" type="button" id="stRetry">Thử lại</button></div>';
      $('stRetry').onclick = load;
    });
  }

  function split(rep) { var o = { cur: {}, prev: {} }; rows(rep).forEach(function (r) { var nm = r.dimensionValues[r.dimensionValues.length - 1].value; o[nm === 'prev' ? 'prev' : 'cur'] = r; }); return o; }
  function delta(c, p, inv) {
    if (!p && !c) return '<span class="st-d">—</span>';
    if (!p) return '<span class="st-d up">mới</span>';
    var d = (c - p) / p * 100, up = d >= 0;
    return '<span class="st-d ' + ((up !== !!inv) ? 'up' : 'dn') + '">' + (up ? '▲' : '▼') + ' ' + Math.abs(d).toFixed(Math.abs(d) < 10 ? 1 : 0).replace('.', ',') + '%</span>';
  }
  function dur(s) { s = Math.round(s); if (s < 60) return s + ' giây'; var m = Math.floor(s / 60); return m + 'p ' + (s % 60 ? (s % 60) + 's' : ''); }

  function render(R, A, B) {
    var body = $('stBody');
    var k = split(A[0]);
    var m = function (side, i) { var r = k[side]; return r && r.metricValues ? +r.metricValues[i].value || 0 : 0; };
    var ev = { cur: {}, prev: {} };
    rows(A[1]).forEach(function (r) { var side = dv(r, r.dimensionValues.length - 1) === 'prev' ? 'prev' : 'cur'; ev[side][dv(r, 0)] = mv(r, 0); });
    var e = function (side, names) { return names.reduce(function (s, n) { return s + (ev[side][n] || 0); }, 0); };
    var avg = function (side) { var u = m(side, 0); return u ? m(side, 3) / u : 0; };
    var cards = [
      { ic: '👥', l: 'Người vào web', v: m('cur', 0), p: m('prev', 0), big: 1 },
      { ic: '🔁', l: 'Lượt truy cập', v: m('cur', 1), p: m('prev', 1) },
      { ic: '📄', l: 'Lượt xem trang', v: m('cur', 2), p: m('prev', 2) },
      { ic: '⏱', l: 'Thời gian ở lại TB', v: avg('cur'), p: avg('prev'), f: dur },
      { ic: '👆', l: 'Tỷ lệ có tương tác', v: m('cur', 4), p: m('prev', 4), f: function (x) { return (x * 100).toFixed(1).replace('.', ',') + '%'; } },
      { ic: '✨', l: 'Khách mới', v: m('cur', 5), p: m('prev', 5) },
      { ic: '📞', l: 'Bấm gọi', v: e('cur', ['click_call']), p: e('prev', ['click_call']), hot: 1 },
      { ic: '💬', l: 'Bấm Zalo / Telegram', v: e('cur', ['click_zalo', 'click_telegram']), p: e('prev', ['click_zalo', 'click_telegram']), hot: 1 },
      { ic: '📝', l: 'Gửi yêu cầu đặt bàn', v: e('cur', ['generate_lead']), p: e('prev', ['generate_lead']), hot: 1 }
    ];
    var html = '<p class="st-sub">' + esc(R.label) + ' · so với ' + esc(R.vs) + (range === 'today' ? ' · số hôm nay có thể chậm vài giờ' : '') + '</p>';
    html += '<div class="st-kpis">' + cards.map(function (c) {
      return '<div class="st-kpi' + (c.hot ? ' hot' : '') + (c.big ? ' big' : '') + '"><span class="st-l">' + c.ic + ' ' + esc(c.l) + '</span><b>' + (c.f ? c.f(c.v) : nf(c.v)) + '</b>' + delta(c.v, c.p) + '</div>';
    }).join('') + '</div>';
    var cd = {}; rows(B[2]).forEach(function (r) { cd[dv(r, 0)] = mv(r, 0); });
    var cMob = (cd.mobile || 0) + (cd.tablet || 0), cDesk = cd.desktop || 0;
    if (cMob || cDesk) html += '<p class="st-note">📞 Bấm gọi trên <b>điện thoại: ' + nf(cMob) + '</b> · trên máy tính: ' + nf(cDesk) + ' (máy tính không gọi được). Bấm gọi chỉ là mở màn hình quay số, khách có thể không bấm gọi thật. Số cuộc gọi thật xem trong nhật ký cuộc gọi của máy tổng đài.</p>';

    /* biểu đồ */
    var pts = [];
    if (R.hourly) {
      var byH = {}; rows(A[2]).forEach(function (r) { byH[+dv(r, 0)] = r; });
      var maxH = range === 'today' ? new Date(Date.now() + 7 * 3600e3).getUTCHours() : 23;
      for (var h = 0; h <= maxH; h++) pts.push({ x: h + 'h', t: h + ':00 – ' + h + ':59', u: byH[h] ? mv(byH[h], 0) : 0, s: byH[h] ? mv(byH[h], 1) : 0 });
    } else {
      var byD = {}; rows(A[2]).forEach(function (r) { byD[dv(r, 0)] = r; });
      var n = range === 'd7' ? 7 : 30;
      for (var i = n - 1; i >= 0; i--) {
        var d = new Date(Date.now() + 7 * 3600e3 - i * 864e5), key = d.toISOString().slice(0, 10).replace(/-/g, '');
        var lbl = d.getUTCDate() + '/' + (d.getUTCMonth() + 1);
        pts.push({ x: lbl, t: lbl, u: byD[key] ? mv(byD[key], 0) : 0, s: byD[key] ? mv(byD[key], 1) : 0 });
      }
    }
    var mx = Math.max.apply(null, pts.map(function (p) { return p.u; }).concat([1]));
    var every = pts.length > 16 ? Math.ceil(pts.length / 8) : (pts.length > 12 ? 2 : 1);
    html += '<div class="st-card"><h3>' + (R.hourly ? 'Người vào web theo giờ' : 'Người vào web theo ngày') + '</h3><div class="st-chart" role="img" aria-label="Biểu đồ người vào web">' +
      pts.map(function (p, i) {
        return '<div class="st-col" title="' + esc(p.t) + ': ' + nf(p.u) + ' người, ' + nf(p.s) + ' lượt"><span class="st-n">' + (p.u ? nf(p.u) : '') + '</span><i style="height:' + Math.max(p.u ? 3 : 0, p.u / mx * 100) + '%"></i><em>' + (i % every === 0 ? esc(p.x) : '') + '</em></div>';
      }).join('') + '</div></div>';

    /* bảng */
    function list(title, rs, nameF, valF, unit) {
      var tot = rs.reduce(function (s, r) { return s + valF(r); }, 0) || 1;
      return '<div class="st-card"><h3>' + title + '</h3>' + (rs.length ? '<ol class="st-list">' + rs.map(function (r) {
        var v = valF(r);
        return '<li><div class="st-row"><span>' + nameF(r) + '</span><b>' + nf(v) + (unit ? ' <small>' + unit + '</small>' : '') + '</b></div><div class="st-bar"><i style="width:' + (v / tot * 100) + '%"></i></div></li>';
      }).join('') + '</ol>' : '<p class="help">Chưa có số liệu.</p>') + '</div>';
    }
    html += '<div class="st-g2">' +
      list('Trang được xem nhiều', rows(A[3]), function (r) { var pth = dv(r, 0); return '<a href="' + esc(pth) + '" target="_blank" rel="noopener">' + esc(pth === '/' ? 'Trang chủ' : decodeURI(pth)) + '</a>'; }, function (r) { return mv(r, 0); }, 'lượt') +
      list('Khách đến từ đâu', rows(A[4]), function (r) { return esc(CH[dv(r, 0)] || dv(r, 0)); }, function (r) { return mv(r, 0); }, 'lượt') +
      list('Thiết bị', rows(B[0]), function (r) { return esc(DEV[dv(r, 0)] || dv(r, 0)); }, function (r) { return mv(r, 0); }, 'người') +
      list('Thành phố', rows(B[1]), function (r) { return esc(dv(r, 0) === '(not set)' ? 'Không rõ' : dv(r, 0)); }, function (r) { return mv(r, 0); }, 'người') +
      '</div>';
    body.innerHTML = html;
  }

  /* ---------- người đang xem (realtime) ---------- */
  function live() {
    stopLive();
    var tick = function () {
      if ($('paneStats').hidden || !tok()) { stopLive(); return; }
      api(':runRealtimeReport', { metrics: [{ name: 'activeUsers' }] }).then(function (j) {
        var n = j.rows && j.rows[0] ? +j.rows[0].metricValues[0].value : 0;
        var el = $('stLive'); el.hidden = false; el.querySelector('b').textContent = nf(n);
      }).catch(function () {});
    };
    tick(); liveTimer = setInterval(tick, 60000);
  }
  function stopLive() { if (liveTimer) { clearInterval(liveTimer); liveTimer = null; } }

  window.tcStatsOpen = function () { if (!$('stBody') || !$('stBody').innerHTML || !$('stBody').querySelector('.st-kpis')) load(); else live(); };
})();
