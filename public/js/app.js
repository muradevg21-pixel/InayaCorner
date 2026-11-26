/* InayaCorner storefront — progressive enhancement (the site works without JS too). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var cfgEl = $('#ic-config');
  var CFG = cfgEl ? JSON.parse(cfgEl.textContent) : { t: {} };
  var T = CFG.t || {};
  var BN = '০১২৩৪৫৬৭৮৯';
  var digits = function (n) { var s = String(n); return CFG.lang === 'bn' ? s.replace(/\d/g, function (d) { return BN[d]; }) : s; };
  var pad = function (n) { return digits(String(n).padStart(2, '0')); };

  /* ---------------- Networking ---------------- */
  function post(url, data) {
    var body = data instanceof FormData ? new URLSearchParams(data) : new URLSearchParams(data || {});
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json', 'X-Requested-With': 'fetch', 'X-CSRF-Token': CFG.csrf || '', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j.__status = r.status; return j; });
    });
  }

  /* ---------------- Toasts ---------------- */
  function toast(msg, opts) {
    opts = opts || {};
    var wrap = $('#toasts');
    if (!wrap || !msg) return;
    var el = document.createElement('div');
    el.className = 'toast' + (opts.error ? ' is-error' : '');
    el.innerHTML = '<svg class="i" aria-hidden="true"><use href="/img/icons.svg#' + (opts.error ? 'alert' : 'check-circle') + '"></use></svg><span></span>';
    el.querySelector('span').textContent = msg;
    if (opts.link) { var a = document.createElement('a'); a.href = opts.link.href; a.textContent = opts.link.text; el.appendChild(a); }
    wrap.appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 300); }, opts.ms || 3200);
  }
  window.icToast = toast;

  function setCount(attr, n) {
    $$('[' + attr + ']').forEach(function (b) {
      b.textContent = digits(n);
      b.hidden = !n;
      b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
    });
  }

  /* ---------------- Alerts ---------------- */
  $$('[data-dismiss]').forEach(function (b) { b.addEventListener('click', function () { b.closest('.alert').remove(); }); });
  $$('[data-autoclose]').forEach(function (a) { setTimeout(function () { a.style.transition = 'opacity .4s'; a.style.opacity = '0'; setTimeout(function () { a.remove(); }, 400); }, 7000); });

  /* ---------------- Header: sticky shadow, dropdowns, drawer ---------------- */
  var header = $('[data-sticky-header]');
  var topBtn = $('[data-back-to-top]');
  var onScroll = function () {
    var y = window.scrollY;
    if (header) header.classList.toggle('is-scrolled', y > 10);
    if (topBtn) topBtn.hidden = y < 700;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  if (topBtn) topBtn.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });

  $$('[data-dropdown]').forEach(function (dd) {
    var toggle = dd.querySelector('[data-dropdown-toggle]');
    if (!toggle) return;
    var canHover = window.matchMedia('(hover: hover)').matches;
    toggle.addEventListener('click', function (e) {
      if (toggle.tagName === 'A' && canHover && !dd.hasAttribute('data-hover')) return; // desktop: link works
      e.preventDefault();
      var open = !dd.classList.contains('open');
      $$('[data-dropdown].open').forEach(function (o) { o.classList.remove('open'); });
      dd.classList.toggle('open', open);
    });
    if (canHover) {
      var timer;
      dd.addEventListener('mouseenter', function () { clearTimeout(timer); dd.classList.add('open'); });
      dd.addEventListener('mouseleave', function () { timer = setTimeout(function () { dd.classList.remove('open'); }, 160); });
    }
  });
  document.addEventListener('click', function (e) {
    $$('[data-dropdown].open').forEach(function (dd) { if (!dd.contains(e.target)) dd.classList.remove('open'); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { $$('[data-dropdown].open').forEach(function (dd) { dd.classList.remove('open'); }); closeDrawer(); closeFilters(); }
  });

  var drawer = $('#drawer');
  var overlay = $('.drawer-overlay');
  function openDrawer() { if (!drawer) return; drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); overlay.hidden = false; document.body.style.overflow = 'hidden'; }
  function closeDrawer() { if (!drawer) return; drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); if (overlay) overlay.hidden = true; document.body.style.overflow = ''; }
  $$('[data-drawer-open]').forEach(function (b) { b.addEventListener('click', openDrawer); });
  $$('[data-drawer-close]').forEach(function (b) { b.addEventListener('click', closeDrawer); });

  /* ---------------- Search suggestions ---------------- */
  var search = $('[data-search]');
  if (search) {
    var input = $('[data-search-input]', search);
    var box = $('[data-search-suggest]', search);
    var tmr, lastQ = '', active = -1;
    var render = function (q, data) {
      var html = '';
      if (data.categories && data.categories.length) {
        html += '<div class="suggest-cats">' + data.categories.map(function (c) { return '<a class="chip chip-cat" href="' + c.url + '">' + esc(c.name) + '</a>'; }).join('') + '</div>';
      }
      if (data.items && data.items.length) {
        html += data.items.map(function (p) { return '<a class="suggest-item" href="' + p.url + '"><img src="' + p.image + '" alt="" width="44" height="44"><span>' + esc(p.name) + '</span><strong>' + esc(p.price) + '</strong></a>'; }).join('');
        html += '<a class="suggest-all" href="/search?q=' + encodeURIComponent(q) + '">' + esc(T.allResults || 'See all') + ' →</a>';
      } else if (!html) {
        html = '<div class="suggest-empty">' + esc(T.noResults || 'No results') + '</div>';
      }
      box.innerHTML = html;
      box.hidden = false;
      active = -1;
    };
    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(tmr);
      if (q.length < 2) { box.hidden = true; return; }
      tmr = setTimeout(function () {
        lastQ = q;
        fetch('/api/search-suggest?q=' + encodeURIComponent(q), { headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (d) { if (lastQ === q) render(q, d); })
          .catch(function () {});
      }, 220);
    });
    input.addEventListener('keydown', function (e) {
      var items = $$('.suggest-item, .suggest-all', box);
      if (box.hidden || !items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach(function (it, i) { it.classList.toggle('is-active', i === active); });
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        window.location.href = items[active].href;
      }
    });
    document.addEventListener('click', function (e) { if (!search.contains(e.target)) box.hidden = true; });
    input.addEventListener('focus', function () { if (box.innerHTML && input.value.trim().length >= 2) box.hidden = false; });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------------- Hero slider ---------------- */
  $$('[data-slider]').forEach(function (slider) {
    var slides = $$('.slide', slider);
    var dots = $$('[data-slide-to]', slider);
    if (slides.length < 2) return;
    var i = 0, timer = null;
    var interval = +slider.getAttribute('data-interval') || 5500;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var go = function (n) {
      slides[i].classList.remove('is-active');
      if (dots[i]) dots[i].classList.remove('active');
      i = (n + slides.length) % slides.length;
      slides[i].classList.add('is-active');
      if (dots[i]) dots[i].classList.add('active');
    };
    var play = function () { if (reduce) return; stop(); timer = setInterval(function () { go(i + 1); }, interval); };
    var stop = function () { clearInterval(timer); };
    var prev = $('[data-slide-prev]', slider), next = $('[data-slide-next]', slider);
    if (prev) prev.addEventListener('click', function () { go(i - 1); play(); });
    if (next) next.addEventListener('click', function () { go(i + 1); play(); });
    dots.forEach(function (d) { d.addEventListener('click', function () { go(+d.getAttribute('data-slide-to')); play(); }); });
    slider.addEventListener('mouseenter', stop);
    slider.addEventListener('mouseleave', play);
    slider.addEventListener('focusin', stop);
    var sx = null;
    slider.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; stop(); }, { passive: true });
    slider.addEventListener('touchend', function (e) {
      if (sx === null) return;
      var dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1));
      sx = null; play();
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else play(); });
    play();
  });

  /* ---------------- Horizontal scrollers ---------------- */
  $$('[data-scroll]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var sec = btn.closest('section');
      var sc = sec && $('[data-scroller]', sec);
      if (sc) sc.scrollBy({ left: +btn.getAttribute('data-scroll') * sc.clientWidth * 0.85, behavior: 'smooth' });
    });
  });

  /* ---------------- Countdowns ---------------- */
  var cds = $$('[data-countdown]');
  if (cds.length) {
    var tick = function () {
      cds.forEach(function (el) {
        var end = new Date(el.getAttribute('data-countdown')).getTime();
        var diff = Math.max(0, end - Date.now());
        var s = Math.floor(diff / 1000);
        var parts = { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
        Object.keys(parts).forEach(function (k) { var b = el.querySelector('[data-cd="' + k + '"]'); if (b) b.textContent = pad(parts[k]); });
        if (!diff && !el.dataset.ended) { el.dataset.ended = '1'; }
      });
    };
    tick();
    setInterval(tick, 1000);
  }

  /* ---------------- Reveal on scroll ---------------- */
  var reveals = $$('.reveal');
  if ('IntersectionObserver' in window && reveals.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    reveals.forEach(function (r) { io.observe(r); });
  } else {
    reveals.forEach(function (r) { r.classList.add('in'); });
  }

  /* ---------------- Add to cart (AJAX) ---------------- */
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.matches('[data-cart-form]')) return;
    e.preventDefault();
    var fd = new FormData(form);
    if (e.submitter && e.submitter.name) fd.set(e.submitter.name, e.submitter.value);
    if (form.matches('[data-product-form]')) {
      var vInput = $('[data-variant-input]', form);
      if (vInput && $('#variant-data') && !vInput.value) {
        toast(T.choose || 'Please choose an option', { error: true });
        var grp = $('.opt-group', form); if (grp) grp.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    var btns = $$('button[type=submit]', form);
    btns.forEach(function (b) { b.disabled = true; });
    post(form.action, fd).then(function (j) {
      if (j.ok) {
        setCount('data-cart-count', j.count);
        if (j.checkout) { window.location.href = j.checkout; return; }
        toast(j.message || T.added, { link: { href: '/cart', text: (CFG.lang === 'bn' ? 'কার্ট দেখুন' : 'View cart') } });
      } else if (j.redirect) {
        window.location.href = j.redirect;
      } else {
        toast(j.message || T.error, { error: true });
      }
    }).catch(function () { toast(T.error, { error: true }); })
      .then(function () { btns.forEach(function (b) { b.disabled = false; }); });
  });

  /* ---------------- Wishlist ---------------- */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-wish]');
    if (!btn) return;
    e.preventDefault();
    post('/api/wishlist/toggle', { product_id: btn.getAttribute('data-wish') }).then(function (j) {
      if (j.__status === 401) { window.location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); return; }
      if (!j.ok) { toast(j.message || T.error, { error: true }); return; }
      $$('[data-wish="' + btn.getAttribute('data-wish') + '"]').forEach(function (b) { b.classList.toggle('active', j.active); b.setAttribute('aria-pressed', j.active ? 'true' : 'false'); });
      setCount('data-wish-count', j.count);
      toast(j.message);
    }).catch(function () { toast(T.error, { error: true }); });
  });

  /* ---------------- Quantity steppers ---------------- */
  $$('[data-qty], [data-cart-qty]').forEach(function (q) {
    var input = $('input[type=number]', q);
    var step = function (d) {
      var min = +input.min || 1, max = +input.max || 99;
      var v = Math.min(max, Math.max(min, (+input.value || min) + d));
      if (v !== +input.value) { input.value = v; input.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    var dec = $('[data-qty-dec]', q), inc = $('[data-qty-inc]', q);
    if (dec) dec.addEventListener('click', function () { step(-1); });
    if (inc) inc.addEventListener('click', function () { step(1); });
  });

  /* Cart page: live quantity updates */
  $$('[data-cart-qty]').forEach(function (form) {
    var input = $('input[type=number]', form);
    var t;
    input.addEventListener('change', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var line = form.closest('[data-cart-line]');
        if (line) line.classList.add('is-loading');
        post(form.action, new FormData(form)).then(function (j) {
          if (line) line.classList.remove('is-loading');
          if (!j.ok) { location.reload(); return; }
          input.value = j.quantity;
          var lt = line && $('[data-line-total]', line); if (lt) lt.textContent = j.lineTotal;
          var st = $('[data-cart-subtotal]'); if (st) st.textContent = j.subtotal;
          setCount('data-cart-count', j.count);
          var fs = $('[data-free-ship]');
          if (fs) {
            var min = +fs.getAttribute('data-min');
            var bar = $('.free-ship-bar span', fs); if (bar) bar.style.width = Math.min(100, Math.round(j.subtotalRaw / min * 100)) + '%';
          }
        }).catch(function () { location.reload(); });
      }, 350);
    });
  });

  /* ---------------- Product page ---------------- */
  var gallery = $('[data-gallery]');
  if (gallery) {
    var main = $('[data-gallery-main]', gallery);
    var zoom = $('[data-zoom]', gallery);
    $$('[data-gallery-thumb]', gallery).forEach(function (th) {
      th.addEventListener('click', function () {
        $$('[data-gallery-thumb]', gallery).forEach(function (o) { o.classList.remove('active'); });
        th.classList.add('active');
        zoom.classList.add('fading');
        setTimeout(function () { main.src = th.getAttribute('data-gallery-thumb'); zoom.classList.remove('fading'); }, 150);
      });
    });
    if (window.matchMedia('(hover: hover)').matches) {
      zoom.addEventListener('mousemove', function (e) {
        var r = zoom.getBoundingClientRect();
        main.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + '% ' + ((e.clientY - r.top) / r.height * 100) + '%';
        zoom.classList.add('zooming');
      });
      zoom.addEventListener('mouseleave', function () { zoom.classList.remove('zooming'); });
    }
  }

  var vdataEl = $('#variant-data');
  var pform = $('[data-product-form]');
  if (vdataEl && pform) {
    var variants = JSON.parse(vdataEl.textContent);
    var sel = {};
    var groups = $$('[data-opt-group]', pform).map(function (g) { return g.getAttribute('data-opt-group'); });
    var vInput = $('[data-variant-input]', pform);
    var priceEl = $('[data-price]');
    var stockEl = $('[data-stock-text]', pform);
    var qtyInput = $('input[name=qty]', pform);
    var addBtns = $$('[data-add-btn]', pform);
    var match = function (v, s) { return groups.every(function (g) { return !s[g] || v[g] === s[g]; }); };
    var update = function () {
      $$('[data-opt]', pform).forEach(function (b) {
        var g = b.getAttribute('data-opt'), val = b.getAttribute('data-value');
        var test = Object.assign({}, sel); test[g] = val;
        var ok = variants.some(function (v) { return match(v, test) && v.stock > 0; });
        b.classList.toggle('is-unavailable', !ok);
        b.setAttribute('aria-pressed', sel[g] === val ? 'true' : 'false');
      });
      $$('[data-opt-group]', pform).forEach(function (g) { var s = $('[data-opt-selected]', g); if (s) { var on = $('[data-opt][aria-pressed=true]', g); s.textContent = on ? on.textContent.trim() : ''; } });
      var complete = groups.every(function (g) { return sel[g]; });
      var v = complete ? variants.find(function (x) { return match(x, sel); }) : null;
      vInput.value = v ? v.id : '';
      if (v) {
        if (priceEl) priceEl.textContent = v.priceText;
        if (v.stock > 0) {
          stockEl.className = 'stock-text ' + (v.stock <= 5 ? 'low' : 'ok');
          stockEl.textContent = v.stock <= 5 ? (T.onlyLeft || 'Only {n} left!').replace('{n}', digits(v.stock)) : (T.inStock || 'In stock');
          qtyInput.max = Math.min(v.stock, 20);
          if (+qtyInput.value > +qtyInput.max) qtyInput.value = qtyInput.max;
          addBtns.forEach(function (b) { b.disabled = false; });
        } else {
          stockEl.className = 'stock-text out';
          stockEl.textContent = T.outOfStock || 'Out of stock';
          addBtns.forEach(function (b) { b.disabled = true; });
        }
      } else {
        addBtns.forEach(function (b) { b.disabled = false; });
      }
    };
    $$('[data-opt]', pform).forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-opt'), val = b.getAttribute('data-value');
        sel[g] = sel[g] === val ? undefined : val;
        update();
      });
    });
    // Auto-select options that have a single choice.
    groups.forEach(function (g) {
      var opts = $$('[data-opt="' + g + '"]', pform);
      if (opts.length === 1) sel[g] = opts[0].getAttribute('data-value');
    });
    update();
  }

  /* Tabs */
  $$('[data-tabs]').forEach(function (tabs) {
    var btns = $$('[data-tab]', tabs);
    var show = function (name) {
      btns.forEach(function (b) { var on = b.getAttribute('data-tab') === name; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      $$('[data-panel]', tabs).forEach(function (p) { p.classList.toggle('active', p.getAttribute('data-panel') === name); });
    };
    btns.forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-tab')); }); });
    if (location.hash === '#reviews') show('reviews');
    $$('a[href="#reviews"]').forEach(function (a) { a.addEventListener('click', function () { show('reviews'); }); });
  });

  /* Copy buttons */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy]');
    if (!b) return;
    var txt = b.getAttribute('data-copy');
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { toast(T.copied || 'Copied!'); }).catch(function () { window.prompt('', txt); });
  });

  /* ---------------- Listing filters drawer ---------------- */
  var filters = $('[data-filters]');
  var fOverlay = $('.filters-overlay');
  function openFilters() { if (!filters) return; filters.classList.add('open'); if (fOverlay) fOverlay.hidden = false; document.body.style.overflow = 'hidden'; }
  function closeFilters() { if (!filters) return; filters.classList.remove('open'); if (fOverlay) fOverlay.hidden = true; document.body.style.overflow = ''; }
  $$('[data-filters-open]').forEach(function (b) { b.addEventListener('click', openFilters); });
  $$('[data-filters-close]').forEach(function (b) { b.addEventListener('click', closeFilters); });

  /* Auto-submit selects/checkboxes */
  $$('[data-autosubmit]').forEach(function (el) { el.addEventListener('change', function () { el.form && el.form.submit(); }); });

  /* ---------------- Confirm / prompt forms ---------------- */
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.hasAttribute('data-confirm') && !window.confirm(f.getAttribute('data-confirm') || T.confirm)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (f.hasAttribute('data-prompt')) {
      var v = window.prompt(f.getAttribute('data-prompt'), '');
      if (v === null) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      var field = f.querySelector('[name="' + f.getAttribute('data-prompt-field') + '"]');
      if (field) field.value = v;
    }
  }, true);

  /* ---------------- Checkout ---------------- */
  var co = $('[data-checkout]');
  if (co) {
    var newAddr = $('[data-new-address]', co);
    var quote = function () {
      var fd = new FormData(co);
      var data = { district: fd.get('district') || '', coupon: fd.get('coupon') || '', use_points: fd.get('use_points') ? '1' : '', phone: fd.get('phone') || '', address_id: fd.get('address_id') || '' };
      return post('/checkout/quote', data).then(function (j) {
        if (!j.ok) return j;
        ['subtotal', 'shipping', 'discount', 'points', 'total'].forEach(function (k) { var el = $('[data-q="' + k + '"]', co); if (el && j[k] !== undefined) el.textContent = j[k]; });
        var dr = $('[data-q-row="discount"]', co); if (dr) dr.hidden = !j.discount;
        var pr = $('[data-q-row="points"]', co); if (pr) pr.hidden = !j.points;
        return j;
      });
    };
    $$('input[name=address_id]', co).forEach(function (r) {
      r.addEventListener('change', function () { if (newAddr) newAddr.hidden = r.value !== 'new'; quote(); });
    });
    var ds = $('[data-district-select]', co); if (ds) ds.addEventListener('change', quote);
    var pt = $('[data-points-toggle]', co); if (pt) pt.addEventListener('change', quote);
    var cbtn = $('[data-coupon-apply]', co);
    var cmsg = $('[data-coupon-msg]', co);
    var cin = $('[data-coupon-input]', co);
    if (cbtn) cbtn.addEventListener('click', function () {
      quote().then(function (j) {
        if (j && j.coupon) { cmsg.textContent = j.coupon.message; cmsg.className = 'coupon-msg ' + (j.coupon.ok ? 'ok' : 'bad'); }
      });
    });
    if (cin) cin.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); cbtn.click(); } });
    co.addEventListener('submit', function () {
      var b = $('[data-place-order]', co);
      if (b) { b.disabled = true; b.style.opacity = '.7'; }
    });
  }

  /* ---------------- Newsletter ---------------- */
  $$('[data-newsletter]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      post(f.action, new FormData(f)).then(function (j) {
        toast(j.message || T.error, { error: !j.ok });
        if (j.ok) f.reset();
      }).catch(function () { toast(T.error, { error: true }); });
    });
  });

  /* ---------------- Password visibility ---------------- */
  $$('[data-toggle-password]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = b.parentNode.querySelector('input');
      i.type = i.type === 'password' ? 'text' : 'password';
    });
  });
})();
