/**
 * PDFs inside the installed app.
 *
 * In the installed app (display-mode: standalone) a PDF opened as a page
 * fills the screen with no way back: an iPhone has no Back button, so the
 * only way out was to close the app. Here a PDF opens over the page instead,
 * in a viewer with Close, Save and Share, drawn by PDF.js (assets/vendor/
 * pdfjs-*, loaded only when a PDF is first opened). A picture (a payment
 * screenshot) opens in the same viewer.
 *
 * What opens here, in the installed app only (a browser tab has its own Back):
 *   a[href*="format=pdf"]       invoices, receipts and quotes (/doc/{token}?format=pdf)
 *   a[href*="/deed/download/"]  deeds and certificates
 *   a[data-nf-view]             any other file to show here (payment proofs)
 * and "Download PDF" on those links reads "View PDF": Save is in the viewer.
 * Pages that make their PDF in the browser hand it over themselves:
 *   window.nfPdf.open(blobOrUrl, { name: 'file.pdf', title: 'Shown in the bar' })
 *   window.nfPdf.inApp          true in the installed app
 *
 * Save: on an iPhone the share sheet (it has Save to Files): a download from
 * the installed app opens the same dead-end page this viewer is here to
 * avoid. Elsewhere the file downloads, and Share sends it through the
 * phone's share sheet where it can share files.
 *
 * No dependencies; carries its own styles, so a page outside the app
 * layout (views/deeds/view.php) can load it too.
 */
(function () {
    'use strict';
    if (window.nfPdf) return;

    var inApp = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    var iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var me = document.currentScript && document.currentScript.src;
    var vendor = new URL('../vendor/pdfjs-4.10.38/', me || (location.origin + '/assets/js/')).href;
    var canShareFiles = false;
    try {
        canShareFiles = typeof File === 'function' && !!(navigator.share && navigator.canShare
            && navigator.canShare({ files: [new File(['%PDF-1.7'], 'check.pdf', { type: 'application/pdf' })] }));
    } catch (e) {}

    var ZOOMS = [1, 1.5, 2, 3];
    var lib = null;      // PDF.js, once loaded
    var view = null;     // the viewer's elements, once built
    var state = null;    // what is open now

    // ---------- Styles ----------
    function addStyles() {
        var css = ''
            + '.nfpdf{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;'
            + 'background:#3a3a3f;color:#fff;display:flex;flex-direction:column;z-index:2147483000;font:inherit;overscroll-behavior:contain}'
            + '.nfpdf:not([open]){display:none}'
            + '.nfpdf::backdrop{background:#3a3a3f}'
            + '.nfpdf-bar{display:flex;align-items:center;gap:6px;padding:calc(env(safe-area-inset-top,0px) + 8px) calc(env(safe-area-inset-right,0px) + 10px) 8px calc(env(safe-area-inset-left,0px) + 6px);'
            + 'background:#1f1f23;flex:none;min-height:56px;box-sizing:border-box}'
            + '.nfpdf-t{flex:1;min-width:0;font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px}'
            + '.nfpdf button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;-webkit-tap-highlight-color:transparent}'
            + '.nfpdf button:focus-visible{outline:2px solid #fff;outline-offset:2px}'
            + '.nfpdf-x{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;flex:none}'
            + '.nfpdf-x:active{background:rgba(255,255,255,.12)}'
            + '.nfpdf-act{height:40px;padding:0 14px;border-radius:999px;display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:14px;flex:none}'
            + '.nfpdf-act.is-light{background:rgba(255,255,255,.12)}'
            + '.nfpdf-act.is-main{background:var(--accent,#6E0039);color:var(--on-accent,#fff)}'
            + '.nfpdf-act[hidden]{display:none}'
            + '.nfpdf-act:disabled{opacity:.5}'
            + '.nfpdf svg{width:20px;height:20px;flex:none}'
            + '.nfpdf-body{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;position:relative}'
            + '.nfpdf-pages{display:flex;flex-direction:column;align-items:center;gap:12px;padding:12px 12px calc(env(safe-area-inset-bottom,0px) + 84px);width:max-content;min-width:100%;box-sizing:border-box}'
            + '.nfpdf-pages canvas,.nfpdf-pages img{display:block;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}'
            + '.nfpdf-msg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font-size:15px;line-height:1.45}'
            + '.nfpdf-msg[hidden]{display:none}'
            + '.nfpdf-spin{width:28px;height:28px;border:3px solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;animation:nfpdf-spin .8s linear infinite}'
            + '@keyframes nfpdf-spin{to{transform:rotate(360deg)}}'
            + '@media (prefers-reduced-motion:reduce){.nfpdf-spin{animation-duration:2.4s}}'
            + '.nfpdf-zoom{position:absolute;right:calc(env(safe-area-inset-right,0px) + 14px);bottom:calc(env(safe-area-inset-bottom,0px) + 16px);display:flex;align-items:center;'
            + 'background:#1f1f23;border-radius:999px;box-shadow:0 2px 10px rgba(0,0,0,.4)}'
            + '.nfpdf-zoom[hidden]{display:none}'
            + '.nfpdf-zoom button{width:44px;height:44px;display:grid;place-items:center;font-size:22px;line-height:1}'
            + '.nfpdf-zoom button:disabled{opacity:.35}'
            + '.nfpdf-zoom span{min-width:46px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums}'
            + 'html.nfpdf-on,html.nfpdf-on body{overflow:hidden}';
        var style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
    }

    var ICON = {
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/></svg>',
        share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4l4 4M6 12v7a1 1 0 001 1h10a1 1 0 001-1v-7"/></svg>'
    };

    // ---------- The viewer ----------
    function build() {
        if (view) return view;
        addStyles();
        var dlg = document.createElement('dialog');
        dlg.className = 'nfpdf';
        dlg.setAttribute('aria-labelledby', 'nfpdf-t');
        dlg.innerHTML = ''
            + '<div class="nfpdf-bar">'
            +   '<button type="button" class="nfpdf-x" data-nfpdf-close aria-label="Close">' + ICON.close + '</button>'
            +   '<span class="nfpdf-t" id="nfpdf-t"></span>'
            +   '<button type="button" class="nfpdf-act is-light" data-nfpdf-share hidden>' + ICON.share + '<span>Share</span></button>'
            +   '<button type="button" class="nfpdf-act is-main" data-nfpdf-save>' + ICON.save + '<span>Save</span></button>'
            + '</div>'
            + '<div class="nfpdf-body">'
            +   '<div class="nfpdf-pages" data-nfpdf-pages></div>'
            +   '<div class="nfpdf-msg" data-nfpdf-msg role="status" aria-live="polite"></div>'
            +   '<div class="nfpdf-zoom" data-nfpdf-zoom hidden>'
            +     '<button type="button" data-nfpdf-zoom-by="-1" aria-label="Make it smaller">−</button>'
            +     '<span data-nfpdf-zoom-at>100%</span>'
            +     '<button type="button" data-nfpdf-zoom-by="1" aria-label="Make it bigger">+</button>'
            +   '</div>'
            + '</div>';
        document.body.appendChild(dlg);
        view = {
            dlg: dlg,
            title: dlg.querySelector('#nfpdf-t'),
            body: dlg.querySelector('.nfpdf-body'),
            pages: dlg.querySelector('[data-nfpdf-pages]'),
            msg: dlg.querySelector('[data-nfpdf-msg]'),
            zoom: dlg.querySelector('[data-nfpdf-zoom]'),
            zoomAt: dlg.querySelector('[data-nfpdf-zoom-at]'),
            save: dlg.querySelector('[data-nfpdf-save]'),
            share: dlg.querySelector('[data-nfpdf-share]')
        };
        dlg.querySelector('[data-nfpdf-close]').addEventListener('click', function () { close(); });
        // Escape, and Android's Back where it closes a dialog: close properly.
        dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
        view.save.addEventListener('click', save);
        view.share.addEventListener('click', function () { shareFile().catch(failedShare); });
        dlg.querySelectorAll('[data-nfpdf-zoom-by]').forEach(function (b) {
            b.addEventListener('click', function () { zoomBy(Number(b.getAttribute('data-nfpdf-zoom-by'))); });
        });
        var resizeTimer = null;
        window.addEventListener('resize', function () {
            if (!state || !state.pdf) return;
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(function () { if (state && state.pdf && view.body.clientWidth !== state.width) draw(); }, 200);
        });
        return view;
    }

    function message(html) {
        view.msg.innerHTML = html;
        view.msg.hidden = !html;
    }

    function toast(text) {
        if (window.nfToast) window.nfToast(text, 'error'); else message('<p>' + text + '</p>');
    }

    function open(src, opts) {
        opts = opts || {};
        build();
        if (state) teardown();
        state = {
            src: src,
            name: cleanName(opts.name || (typeof src === 'string' ? nameFromUrl(src) : '') || 'document.pdf'),
            title: opts.title || '',
            namedByCaller: !!opts.name,
            blob: null, file: null, url: null, pdf: null, zoom: 0, run: 0
        };
        view.title.textContent = state.title || state.name;
        view.pages.innerHTML = '';
        view.zoom.hidden = true;
        // On an iPhone, Save goes through the share sheet: one button does both.
        view.share.hidden = !canShareFiles || iOS;
        view.save.querySelector('span').textContent = iOS && canShareFiles ? 'Save or share' : 'Save';
        view.save.disabled = view.share.disabled = true;
        message('<span class="nfpdf-spin" aria-hidden="true"></span><p>Opening…</p>');

        document.documentElement.classList.add('nfpdf-on');
        if (!view.dlg.open) {
            if (typeof view.dlg.showModal === 'function') view.dlg.showModal(); else view.dlg.setAttribute('open', '');
            // Back (Android's button, a swipe) closes the viewer, not the page under it.
            history.pushState({ nfPdf: true }, '');
            state.pushed = true;
        }
        view.dlg.querySelector('[data-nfpdf-close]').focus({ preventScroll: true });
        load(state);
    }

    function load(s) {
        var got = typeof s.src === 'string'
            ? fetch(s.src, { credentials: 'same-origin' }).then(function (r) {
                if (!r.ok) throw new Error('status ' + r.status);
                var cd = r.headers.get('Content-Disposition') || '';
                var m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
                if (m && !s.namedByCaller) s.name = cleanName(decodeURIComponent(m[1]));
                return r.blob();
            })
            : Promise.resolve(s.src);
        got.then(function (blob) {
            if (s !== state) return;
            var type = (blob.type || '').toLowerCase();
            if (type.indexOf('image/') === 0) return showImage(s, blob);
            if (type && type !== 'application/pdf' && type !== 'application/octet-stream') throw new Error('not a PDF: ' + type);
            return blob.slice(0, 5).text().then(function (head) {
                if (head !== '%PDF-') throw new Error('not a PDF');
                return showPdf(s, blob);
            });
        }).catch(function (err) {
            if (s !== state) return;
            var offline = navigator.onLine === false || (err && err.name === 'TypeError');
            message('<p>' + (offline
                ? 'This needs a connection. Connect, then try again.'
                : 'This file could not be opened here.') + '</p>'
                + '<button type="button" class="nfpdf-act is-light" data-nfpdf-retry>Try again</button>');
            view.msg.querySelector('[data-nfpdf-retry]').addEventListener('click', function () {
                message('<span class="nfpdf-spin" aria-hidden="true"></span><p>Opening…</p>');
                load(s);
            });
            if (window.console) console.warn('nfPdf:', err && err.message);
        });
    }

    function ready(s, blob) {
        s.blob = blob;
        view.save.disabled = view.share.disabled = false;
        // Ready before the tap: some phones only share straight from it.
        try { s.file = new File([blob], s.name, { type: blob.type || 'application/pdf' }); } catch (e) {}
    }

    function showImage(s, blob) {
        if (!/\.(png|jpe?g|webp|gif)$/i.test(s.name)) s.name = s.name.replace(/\.pdf$/i, '') + '.' + (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
        ready(s, blob);
        s.url = URL.createObjectURL(blob);
        var img = new Image();
        img.alt = s.title || s.name;
        img.src = s.url;
        img.style.maxWidth = '100%';
        img.addEventListener('load', function () { if (s === state) message(''); });
        img.addEventListener('error', function () { if (s === state) message('<p>This picture could not be opened.</p>'); });
        view.pages.style.width = '100%';
        view.pages.appendChild(img);
    }

    function pdfjs() {
        if (lib) return Promise.resolve(lib);
        return import(vendor + 'pdf.min.js').then(function (m) {
            m.GlobalWorkerOptions.workerSrc = vendor + 'pdf.worker.min.js';
            lib = m;
            return m;
        });
    }

    function showPdf(s, blob) {
        ready(s, blob);
        return Promise.all([pdfjs(), blob.arrayBuffer()]).then(function (r) {
            if (s !== state) return;
            // Files come from customers too (payment proofs): no scripts, no eval.
            return r[0].getDocument({ data: new Uint8Array(r[1]), isEvalSupported: false, enableScripting: false, enableXfa: false }).promise;
        }).then(function (pdf) {
            if (!pdf) return;
            if (s !== state) { pdf.destroy(); return; }
            s.pdf = pdf;
            view.zoom.hidden = false;
            return draw();
        });
    }

    // Every page, as wide as the screen times the zoom, sharp on this screen.
    function draw() {
        var s = state;
        var run = ++s.run;
        var zoom = ZOOMS[s.zoom];
        s.width = view.body.clientWidth;
        var fit = Math.max(120, s.width - 24);
        view.zoomAt.textContent = Math.round(zoom * 100) + '%';
        view.zoom.querySelector('[data-nfpdf-zoom-by="-1"]').disabled = s.zoom === 0;
        view.zoom.querySelector('[data-nfpdf-zoom-by="1"]').disabled = s.zoom === ZOOMS.length - 1;
        var frag = document.createDocumentFragment();
        var canvases = [];
        var chain = Promise.resolve();
        for (var n = 1; n <= s.pdf.numPages; n++) {
            (function (n) {
                var canvas = document.createElement('canvas');
                canvas.setAttribute('role', 'img');
                canvas.setAttribute('aria-label', 'Page ' + n + ' of ' + s.pdf.numPages);
                frag.appendChild(canvas);
                canvases.push(canvas);
                chain = chain.then(function () {
                    if (run !== s.run || s !== state) return;
                    return s.pdf.getPage(n).then(function (page) {
                        if (run !== s.run || s !== state) return;
                        var base = page.getViewport({ scale: 1 });
                        var cssW = fit * zoom;
                        var scale = cssW / base.width;
                        // Phones refuse canvases past ~16 million pixels.
                        var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
                        var cssH = base.height * scale;
                        while (dpr > 1 && cssW * dpr * cssH * dpr > 1.6e7) dpr -= 0.25;
                        var vp = page.getViewport({ scale: scale * dpr });
                        canvas.width = Math.floor(vp.width);
                        canvas.height = Math.floor(vp.height);
                        canvas.style.width = Math.floor(cssW) + 'px';
                        canvas.style.height = Math.floor(cssH) + 'px';
                        return page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise.then(function () {
                            if (n === 1 && run === s.run && s === state) message('');
                        });
                    });
                });
            })(n);
        }
        // Keep the place on the page across a zoom.
        var body = view.body;
        var keepY = body.scrollHeight > body.clientHeight ? body.scrollTop / body.scrollHeight : 0;
        var keepX = body.scrollWidth > body.clientWidth ? (body.scrollLeft + body.clientWidth / 2) / body.scrollWidth : 0.5;
        view.pages.style.width = '';
        view.pages.innerHTML = '';
        view.pages.appendChild(frag);
        // Size the canvases first, so the place can be kept before they are drawn.
        var first = s.pdf.getPage(1).then(function (page) {
            var base = page.getViewport({ scale: 1 });
            canvases.forEach(function (c) {
                if (!c.style.width) { c.style.width = Math.floor(fit * zoom) + 'px'; c.style.height = Math.floor(base.height * fit * zoom / base.width) + 'px'; }
            });
            body.scrollTop = keepY * body.scrollHeight;
            body.scrollLeft = keepX * body.scrollWidth - body.clientWidth / 2;
        });
        return Promise.all([first, chain]).catch(function (err) {
            if (run !== s.run || s !== state) return;
            message('<p>This file could not be shown here. Save it to open it in another app.</p>');
            if (window.console) console.warn('nfPdf:', err && err.message);
        });
    }

    function zoomBy(step) {
        if (!state || !state.pdf) return;
        var next = Math.min(ZOOMS.length - 1, Math.max(0, state.zoom + step));
        if (next === state.zoom) return;
        state.zoom = next;
        draw();
    }

    function shareFile() {
        var s = state;
        if (!s || !s.file) return Promise.reject(new Error('not ready'));
        return navigator.share({ files: [s.file], title: s.title || s.name });
    }

    function failedShare(err) {
        if (err && err.name === 'AbortError') return;   // closed the share sheet
        toast(err && err.name === 'NotAllowedError'
            ? 'The file is ready. Tap again.'
            : 'The file could not be shared from here.');
    }

    function save() {
        var s = state;
        if (!s || !s.blob) return;
        // An iPhone's download opens the file over the app with no way back:
        // its share sheet has Save to Files instead.
        if (iOS && canShareFiles) { shareFile().catch(failedShare); return; }
        if (iOS && typeof s.src === 'string') { window.open(s.src, '_blank', 'noopener'); return; }
        var url = URL.createObjectURL(s.blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = s.name;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        if (window.nfToast) window.nfToast('Saved to your downloads.', 'success');
    }

    function teardown() {
        if (!state) return;
        state.run++;
        if (state.pdf) { try { state.pdf.destroy(); } catch (e) {} }
        if (state.url) URL.revokeObjectURL(state.url);
        var pushed = state.pushed;
        state = null;
        return pushed;
    }

    function close(fromHistory) {
        if (!view || !view.dlg.open) return;
        var pushed = teardown();
        view.pages.innerHTML = '';
        message('');
        if (typeof view.dlg.close === 'function') view.dlg.close(); else view.dlg.removeAttribute('open');
        document.documentElement.classList.remove('nfpdf-on');
        if (pushed && !fromHistory && history.state && history.state.nfPdf) history.back();
        var back = closeFocus;
        closeFocus = null;
        if (back && document.contains(back)) back.focus({ preventScroll: true });
    }

    window.addEventListener('popstate', function () {
        if (view && view.dlg.open) close(true);
    });

    // ---------- Names ----------
    function nameFromUrl(href) {
        try {
            var path = new URL(href, location.href).pathname.split('/').pop() || '';
            return /\.[a-z0-9]{2,4}$/i.test(path) ? decodeURIComponent(path) : '';
        } catch (e) { return ''; }
    }
    function cleanName(name) {
        name = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim();
        return name || 'document.pdf';
    }

    // ---------- Links ----------
    var LINKS = 'a[href*="format=pdf"], a[href*="/deed/download/"], a[data-nf-view]';
    var closeFocus = null;

    function relabel(scope) {
        (scope || document).querySelectorAll(LINKS + ', [data-nf-view-label]').forEach(function (el) {
            var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            var node;
            while ((node = walker.nextNode())) {
                if (/Download PDF/.test(node.nodeValue)) node.nodeValue = node.nodeValue.replace('Download PDF', 'View PDF');
            }
        });
    }

    if (inApp) {
        document.addEventListener('click', function (e) {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            var a = e.target.closest && e.target.closest(LINKS);
            if (!a || !a.href) return;
            var url;
            try { url = new URL(a.href, location.href); } catch (err) { return; }
            if (url.origin !== location.origin) return;
            e.preventDefault();
            closeFocus = a;
            var name = a.getAttribute('download') || a.getAttribute('data-nf-view-name') || '';
            open(url.href, { name: name, title: a.getAttribute('data-nf-view') || '' });
        });
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { relabel(); });
        else relabel();
    }

    window.nfPdf = { open: open, close: function () { close(); }, inApp: inApp };
})();
