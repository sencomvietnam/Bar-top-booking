/* Bấm "Đặt Bàn Ngay": hỏi khách muốn GỌI ĐẶT NGAY hay GỬI YÊU CẦU (sang trang đặt bàn). */
(function () {
  if (window.__bks) return; window.__bks = 1;
  var TEL = '__HOTLINE__', TELN = TEL.replace(/\s/g, '');
  var st = document.createElement('style');
  st.textContent = '.bks{position:fixed;inset:0;z-index:300;background:rgba(5,4,10,.6);display:none;align-items:flex-end;justify-content:center}.bks.on{display:flex}' +
    '.bks-in{width:100%;max-width:460px;background:#17111f;border:1px solid rgba(255,255,255,.12);border-radius:22px 22px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 40px rgba(0,0,0,.5);animation:bksUp .22s ease-out}' +
    '@media(min-width:600px){.bks{align-items:center}.bks-in{border-radius:22px}}@keyframes bksUp{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}' +
    '.bks-t{font-weight:800;font-size:17px;color:#fff;margin:0 0 4px}.bks-s{font-size:13px;color:#b9b0c9;margin:0 0 14px}' +
    '.bks a,.bks button.bks-b{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:52px;border-radius:14px;font-weight:800;font-size:16px;text-decoration:none;border:0;cursor:pointer;font-family:inherit;margin-top:10px}' +
    '.bks-call{background:#22c55e;color:#fff;box-shadow:0 0 18px rgba(34,197,94,.4)}.bks-req{background:linear-gradient(135deg,#ff6fb5,#e8337f);color:#fff}' +
    '.bks-x{background:none;border:0;color:#b9b0c9;font-size:14px;width:100%;margin-top:8px;padding:8px;cursor:pointer;font-family:inherit}';
  document.head.appendChild(st);
  var box, pending;
  function mk() {
    box = document.createElement('div'); box.className = 'bks'; box.setAttribute('role', 'dialog');
    box.innerHTML = '<div class="bks-in"><p class="bks-t"></p><p class="bks-s">Gọi để giữ bàn ngay trong 1 phút, hoặc gửi yêu cầu, tổng đài gọi lại xác nhận. Không cần cọc.</p>' +
      '<a class="bks-call" href="tel:' + TELN + '">📞 Gọi đặt ngay ' + TEL + '</a>' +
      '<button type="button" class="bks-b bks-req">📝 Gửi yêu cầu đặt bàn</button><button type="button" class="bks-x">Để sau</button></div>';
    document.body.appendChild(box);
    box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.bks-x')) close(); });
    box.querySelector('.bks-req').addEventListener('click', function () {
      var p = pending; close(); if (!p) return;
      if (p.tagName === 'A') location.href = p.href; else { p.dataset.bksOk = '1'; p.click(); }
    });
    box.querySelector('.bks-call').addEventListener('click', function () { try { window.gtag && gtag('event', 'call_click', { from: 'book_sheet' }); } catch (e) {} setTimeout(close, 300); });
  }
  function close() { if (box) box.classList.remove('on'); pending = null; }
  function nameOf(el) {
    var c = el.closest('[aria-label],[data-name]');
    var n = el.getAttribute('data-name') || (c && (c.getAttribute('data-name') || c.getAttribute('aria-label'))) || '';
    if (!n) { var h = el.closest('article,li,.card,.sheet,.modal'); var t = h && h.querySelector('h1,h2,h3,b'); n = t ? t.textContent.trim() : ''; }
    return n;
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-book],a[href*="?dat="],a[data-booklink]');
    if (!el || el.closest('.bks')) return;
    if (el.dataset.bksOk) { delete el.dataset.bksOk; return; }
    if (el.closest('form')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!box) mk(); pending = el;
    var n = nameOf(el); box.querySelector('.bks-t').textContent = n ? 'Đặt bàn ' + n : 'Đặt bàn qua TopChill';
    box.classList.add('on');
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
})();
