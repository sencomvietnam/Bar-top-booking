/* Bảng liên hệ nhanh:
   - Bấm "Đặt Bàn Ngay": Gọi ngay / Zalo / Gọi lại cho tôi / Gửi yêu cầu (sang trang đặt bàn).
   - Trên MÁY TÍNH bấm số điện thoại (không gọi được): hiện số to, nút chép số, Zalo, Gọi lại cho tôi. */
(function () {
  if (window.__bks) return; window.__bks = 1;
  var TEL = '__HOTLINE__', TELN = TEL.replace(/\s/g, ''), ZALO = '__ZALO__', W3F = '__W3F__';
  var DESK = !(window.matchMedia && matchMedia('(pointer:coarse)').matches) && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  var st = document.createElement('style');
  st.textContent = '.bks{position:fixed;inset:0;z-index:300;background:rgba(5,4,10,.6);display:none;align-items:flex-end;justify-content:center}.bks.on{display:flex}' +
    '.bks-in{width:100%;max-width:460px;max-height:100%;overflow:auto;background:#17111f;border:1px solid rgba(255,255,255,.12);border-radius:22px 22px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 40px rgba(0,0,0,.5);animation:bksUp .22s ease-out;color:#f6f1fb}' +
    '@media(min-width:600px){.bks{align-items:center}.bks-in{border-radius:22px}}@keyframes bksUp{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}' +
    '.bks-t{font-weight:800;font-size:17px;color:#fff;margin:0 0 4px}.bks-s{font-size:13px;color:#b9b0c9;margin:0 0 6px}' +
    '.bks-num{display:block;text-align:center;font-size:34px;font-weight:900;letter-spacing:.02em;color:#ffd98a;margin:8px 0 2px;font-variant-numeric:tabular-nums}' +
    '.bks-row{display:flex;gap:10px}.bks-row>*{flex:1;min-width:0}' +
    '.bks a.bks-b,.bks button.bks-b{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:52px;border-radius:14px;font-weight:800;font-size:16px;text-decoration:none;border:0;cursor:pointer;font-family:inherit;margin-top:10px;padding:0 10px;white-space:nowrap}' +
    '.bks-call{background:#22c55e;color:#fff;box-shadow:0 0 18px rgba(34,197,94,.4)}.bks-zalo{background:#0068ff;color:#fff;box-shadow:0 0 18px rgba(0,104,255,.35)}' +
    '.bks-copy{background:#2c2543;color:#fff}.bks-req{background:linear-gradient(135deg,#ff6fb5,#e8337f);color:#fff}' +
    '.bks-cb{margin-top:12px;padding:12px;border-radius:14px;background:#221c33;border:1px solid rgba(255,255,255,.1)}' +
    '.bks-cb b{display:block;font-size:15px;margin-bottom:2px}.bks-cb small{display:block;color:#b9b0c9;font-size:12.5px;margin-bottom:8px}' +
    '.bks-cb form{display:flex;gap:8px}.bks-cb input{flex:1;min-width:0;min-height:48px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:#110e1c;color:#fff;font:inherit;font-size:17px;padding:0 12px;outline:none}' +
    '.bks-cb input:focus{border-color:#ff3f8e}.bks-cb button{min-height:48px;border:0;border-radius:12px;background:#ff3f8e;color:#fff;font:inherit;font-weight:800;font-size:15px;padding:0 14px;cursor:pointer;white-space:nowrap}' +
    '.bks-m{font-size:13.5px;margin-top:8px;min-height:0}.bks-m.ok{color:#4ade80}.bks-m.bad{color:#ff8fa6}.bks-m a{color:#ffd98a}' +
    '.bks-or{display:flex;align-items:center;gap:10px;color:#8f879d;font-size:12px;margin:12px 0 0}.bks-or::before,.bks-or::after{content:"";flex:1;height:1px;background:rgba(255,255,255,.1)}' +
    '.bks-x{background:none;border:0;color:#b9b0c9;font-size:14px;width:100%;margin-top:8px;padding:8px;cursor:pointer;font-family:inherit}';
  document.head.appendChild(st);

  var box, pending, mode, barName = '';
  function mk() {
    box = document.createElement('div'); box.className = 'bks'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.innerHTML = '<div class="bks-in"><p class="bks-t"></p><p class="bks-s"></p><span class="bks-num">' + TEL + '</span>' +
      '<div class="bks-row"><a class="bks-b bks-call" href="tel:' + TELN + '">📞 Gọi ngay</a><button type="button" class="bks-b bks-copy">📋 Chép số</button>' +
      '<a class="bks-b bks-zalo" href="https://zalo.me/' + ZALO + '" target="_blank" rel="noopener">💬 Zalo</a></div>' +
      '<div class="bks-cb"><b>📲 Gọi lại cho tôi</b><small>Để lại số, tổng đài TopChill gọi lại trong vài phút.</small>' +
      '<form novalidate><input name="ph" type="tel" inputmode="tel" autocomplete="tel" placeholder="Số điện thoại" aria-label="Số điện thoại của bạn"><button type="submit">Gọi lại tôi</button></form><p class="bks-m" role="status"></p></div>' +
      '<div class="bks-reqw"><p class="bks-or">hoặc</p><button type="button" class="bks-b bks-req">📝 Chọn ngày giờ &amp; gửi yêu cầu</button></div>' +
      '<button type="button" class="bks-x">Để sau</button></div>';
    document.body.appendChild(box);
    box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.bks-x')) close(); });
    box.querySelector('.bks-req').addEventListener('click', function () {
      var p = pending; close(); if (!p) return;
      if (p.tagName === 'A') location.href = p.href; else { p.dataset.bksOk = '1'; p.click(); }
    });
    box.querySelector('.bks-call').addEventListener('click', function () { setTimeout(close, 300); }); /* click_call do bộ đếm chung (tel:) ghi */
    box.querySelector('.bks-copy').addEventListener('click', function () {
      var b = this, done = function () { b.textContent = '✅ Đã chép'; setTimeout(function () { b.textContent = '📋 Chép số'; }, 2000); };
      try { navigator.clipboard.writeText(TELN).then(done, done); } catch (e) { done(); }
      try { window.gtag && gtag('event', 'copy_phone', { page_path: location.pathname }); } catch (e) {}
    });
    box.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = this, m = box.querySelector('.bks-m'), btn = f.querySelector('button'), ph = f.ph.value.replace(/\D/g, '');
      if (/^84\d{9}$/.test(ph)) ph = '0' + ph.slice(2);
      if (!/^0\d{9}$/.test(ph)) { m.textContent = 'Nhập số điện thoại 10 số, ví dụ 0912 345 678.'; m.className = 'bks-m bad'; f.ph.focus(); return; }
      btn.disabled = true; m.textContent = 'Đang gửi…'; m.className = 'bks-m';
      var where = barName ? barName : document.title.split(' – ')[0];
      try { window.TCLive && TCLive.book({ kind: 'Gọi lại cho tôi', bar: barName || '', phone: ph, page: location.pathname }); } catch (x) {}
      fetch('https://api.web3forms.com/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ access_key: W3F, subject: '📲 Khách xin GỌI LẠI: ' + ph + (barName ? ' · ' + barName : ''), from_name: 'TopChill gọi lại', 'SĐT khách': ph, 'Quan tâm': where, 'Trang': location.href, 'Lúc': new Date().toLocaleString('vi-VN') })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (j.success === false) throw 0;
        m.innerHTML = '✅ Đã nhận số ' + ph + '. Tổng đài sẽ gọi lại cho bạn trong vài phút.'; m.className = 'bks-m ok'; f.reset();
        try { window.tcConv && tcConv('form'); } catch (x) {}
        try { window.gtag && gtag('event', 'callback_request', { page_path: location.pathname }); } catch (x) {}
      }).catch(function () {
        m.innerHTML = 'Chưa gửi được. Gọi <a href="tel:' + TELN + '">' + TEL + '</a> hoặc nhắn <a href="https://zalo.me/' + ZALO + '" target="_blank" rel="noopener">Zalo</a> nhé.'; m.className = 'bks-m bad';
      }).then(function () { btn.disabled = false; });
    });
  }
  function close() { if (box) box.classList.remove('on'); pending = null; }
  function open(kind, name) {
    if (!box) mk(); mode = kind; barName = name || '';
    var desk = kind === 'call';
    box.querySelector('.bks-t').textContent = desk ? 'Gọi tổng đài TopChill' : (barName ? 'Đặt bàn ' + barName : 'Đặt bàn qua TopChill');
    box.querySelector('.bks-s').textContent = desk ? 'Gọi bằng điện thoại số dưới đây, hoặc nhắn Zalo. Ngại gọi? Để lại số, tổng đài gọi lại. Không cần cọc.' : 'Gọi để giữ bàn ngay trong 1 phút, nhắn Zalo, hoặc để lại số để tổng đài gọi lại. Không cần cọc.';
    box.querySelector('.bks-num').style.display = desk || DESK ? '' : 'none';
    box.querySelector('.bks-call').style.display = DESK ? 'none' : '';
    box.querySelector('.bks-copy').style.display = DESK ? '' : 'none';
    box.querySelector('.bks-reqw').style.display = pending ? '' : 'none';
    /* nút trong bài viết chưa gắn quán cụ thể: bước sau là danh sách quán của thành phố */
    box.querySelector('.bks-req').textContent = pending && pending.hasAttribute('data-booklink') && !/[?&]dat=/.test(pending.href || '') ? '📍 Chọn quán, ngày giờ & gửi yêu cầu' : '📝 Chọn ngày giờ & gửi yêu cầu';
    box.querySelector('.bks-m').textContent = '';
    box.classList.add('on');
  }
  function nameOf(el) {
    if (el.hasAttribute('data-booklink')) return el.getAttribute('data-booklink');
    var c = el.closest('[aria-label],[data-name]');
    var n = el.getAttribute('data-name') || (c && (c.getAttribute('data-name') || c.getAttribute('aria-label'))) || '';
    if (!n) { var h = el.closest('article,li,.card,.sheet,.modal'); var t = h && h.querySelector('h1,h2,h3,b'); n = t ? t.textContent.trim() : ''; }
    return n;
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    /* máy tính bấm số: hiện hộp số thay vì không có gì xảy ra */
    if (DESK) {
      var t = e.target.closest('a[href^="tel:"]');
      if (t && !t.closest('.bks')) {
        e.preventDefault(); e.stopImmediatePropagation();
        pending = null; open('call', '');
        try { window.gtag && gtag('event', 'click_call_desktop', { page_path: location.pathname }); } catch (x) {}
        return;
      }
    }
    var el = e.target.closest('[data-book],a[href*="?dat="],a[data-booklink]');
    if (!el || el.closest('.bks')) return;
    if (el.dataset.bksOk) { delete el.dataset.bksOk; return; }
    if (el.closest('form')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    pending = el; open('book', nameOf(el));
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  window.tcContact = function (name) { pending = null; open('call', name || ''); };
})();
