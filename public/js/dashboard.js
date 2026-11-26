/* InayaCorner dashboards (admin & seller) */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* Sidebar on small screens */
  var side = $('#dash-side');
  var overlay = $('.dash-overlay');
  var toggle = $('[data-dash-toggle]');
  var close = function () { side.classList.remove('open'); overlay.hidden = true; };
  if (toggle && side) {
    toggle.addEventListener('click', function () { var open = !side.classList.contains('open'); side.classList.toggle('open', open); overlay.hidden = !open; });
    $$('[data-dash-close]').forEach(function (el) { el.addEventListener('click', close); });
  }

  /* Product editor: variations */
  var editor = $('[data-product-editor]');
  if (editor) {
    var vtoggle = $('[data-variants-toggle]', editor);
    var vbox = $('[data-variants]', editor);
    var simple = $('[data-simple-stock]', editor);
    var rows = $('[data-variant-rows]', editor);
    var sync = function () { vbox.hidden = !vtoggle.checked; simple.hidden = vtoggle.checked; };
    vtoggle.addEventListener('change', sync);
    sync();
    $('[data-variant-add]', editor).addEventListener('click', function () {
      var tpl = rows.querySelector('[data-variant-row]');
      var row = tpl.cloneNode(true);
      $$('input', row).forEach(function (i) {
        if (i.type === 'color') return;
        i.value = i.name === 'v_stock' ? '0' : '';
      });
      rows.appendChild(row);
      var first = $('input[name=v_color]', row); if (first) first.focus();
    });
    rows.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-variant-remove]');
      if (!btn) return;
      var all = $$('[data-variant-row]', rows);
      var row = btn.closest('[data-variant-row]');
      if (all.length > 1) row.remove();
      else $$('input', row).forEach(function (i) { if (i.type !== 'color') i.value = i.name === 'v_stock' ? '0' : ''; });
    });

    /* Image previews */
    var input = $('[data-image-input]', editor);
    var preview = $('[data-image-preview]', editor);
    if (input && preview) {
      input.addEventListener('change', function () {
        preview.innerHTML = '';
        Array.prototype.slice.call(input.files || [], 0, 8).forEach(function (f) {
          if (!/^image\//.test(f.type)) return;
          var img = document.createElement('img');
          img.alt = '';
          img.src = URL.createObjectURL(f);
          preview.appendChild(img);
        });
      });
    }
  }
})();
