/* ====================================================================
   UZDARUS — GLOBAL NAVIGATION  (navigation/UX only)
   --------------------------------------------------------------------
   A reusable, collapsible sidebar drawer shared by every learning page,
   plus — on course pages, on phones — a bottom navigation bar.

   CLOSED  → a slim vertical tab pinned to the left edge, vertically
             centred and always visible (tiny footprint).
   OPEN    → a glass drawer slides in from the left (transform/translateX,
             ~300ms) with the contextual actions + a universal back button.
   PHONE   → (opt-in, UZN_NAV.bar) a bottom bar of at most four places and
             «Yana», which opens the same drawer. It replaces the edge tab
             there; tablets and desktops keep the tab and the page header.

   The page still drives everything through the same per-page config:

     <script>
       window.UZN_NAV = {
         back: "a1-course.html",                 // the parent page
         home: "../my.cabinet/dashboard.html",   // «Bosh sahifa» (bar only)
         bar: true,                              // phones get the bottom bar
         buttons: [
           { label: "Mavzular",        icon: "📚", href: "#topics" },
           { label: "Shaxsiy kabinet", icon: "🏠", href: "../my.cabinet/dashboard.html" }
         ]
       };
     </script>
     <script defer src="global-nav.js"></script>

   On a course page course-nav.js (window.UzCourseNav) says which topic is
   open; the drawer then offers that topic's neighbours and stages, and the
   bar that topic's stages. Every stage item taps the topic's own stage card
   and every neighbour item the topic's own grid card, so no item here can
   open anything the page itself would not.

   Self-contained, idempotent and fail-soft: it only ADDS UI and never
   touches auth, subscription, progress, exams, course or vocabulary logic.
   UzdaRus orange accents (#FF9800 / #F57C00) for a native, premium feel.
   ==================================================================== */
(function () {
    'use strict';

    // Idempotent — safe even if the script is included twice.
    if (window.__uznNavInit) return;
    window.__uznNavInit = true;

    var CFG = window.UZN_NAV || {};
    var PHONE = 640;                    // px: the bar's breakpoint, the engine's mobile breakpoint
    var STAGES = [['grammar', '📖', 'Grammatika'], ['vocabulary', '🔤', 'Lug‘at'],
                  ['exercises', '✍️', 'Mashqlar']];

    function courseNav() { return window.UzCourseNav || null; }

    function injectStyles() {
        if (document.getElementById('uzn-nav-style')) return;
        var css =
            "#uznNavRoot{font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;}" +

            /* ---- CLOSED: slim edge tab ---- */
            '.uzn-tab{position:fixed;left:0;top:50%;transform:translateY(-50%);z-index:9000;' +
            'width:30px;height:62px;border:none;cursor:pointer;padding:0;' +
            'background:linear-gradient(135deg,#FF9800,#F57C00);color:#fff;' +
            'border-radius:0 14px 14px 0;box-shadow:2px 3px 14px rgba(0,0,0,.28);' +
            'display:flex;align-items:center;justify-content:center;' +
            'transition:transform .3s cubic-bezier(.4,0,.2,1),opacity .3s ease,width .2s ease;}' +
            '.uzn-tab:hover{filter:brightness(1.07);width:34px;}' +
            '.uzn-tab:focus-visible{outline:3px solid rgba(245,124,0,.6);outline-offset:2px;}' +
            '.uzn-tab svg{width:16px;height:16px;display:block;}' +

            /* ---- Backdrop scrim (tap to close); the open drawer is a dialog: above the 12000 toast ---- */
            '.uzn-scrim{position:fixed;inset:0;z-index:12001;background:rgba(15,23,42,.45);' +
            '-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);' +
            'opacity:0;visibility:hidden;transition:opacity .3s ease,visibility .3s ease;}' +

            /* ---- OPEN: glass drawer ---- */
            '.uzn-drawer{position:fixed;top:0;left:0;height:100%;width:248px;max-width:82vw;' +
            'z-index:12002;transform:translateX(-100%);' +
            'transition:transform .3s cubic-bezier(.4,0,.2,1);' +
            'background:linear-gradient(160deg,rgba(255,255,255,.92),rgba(255,248,225,.94));' +
            '-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);' +
            'border-right:1px solid rgba(245,124,0,.25);border-radius:0 22px 22px 0;' +
            'box-shadow:8px 0 44px rgba(0,0,0,.28);' +
            'display:flex;flex-direction:column;padding:16px 14px;' +
            'padding-bottom:calc(16px + env(safe-area-inset-bottom,0px));box-sizing:border-box;}' +

            /* open-state toggles */
            '#uznNavRoot.open .uzn-drawer{transform:translateX(0);}' +
            '#uznNavRoot.open .uzn-scrim{opacity:1;visibility:visible;}' +
            '#uznNavRoot.open .uzn-tab{transform:translateY(-50%) translateX(-130%);opacity:0;pointer-events:none;}' +
            'body.uzn-open #uzScrollTopBtn{visibility:hidden;}' +   /* nothing floats over the open dialog */

            /* drawer header */
            '.uzn-head{display:flex;align-items:center;justify-content:space-between;' +
            'margin:2px 4px 14px;}' +
            '.uzn-title{font-weight:800;font-size:1.02rem;color:#F57C00;letter-spacing:.02em;}' +
            '.uzn-close{width:44px;height:44px;border:none;border-radius:50%;cursor:pointer;' +
            'background:rgba(245,124,0,.12);color:#F57C00;font-size:17px;line-height:1;' +
            'display:flex;align-items:center;justify-content:center;' +
            'transition:background .2s ease,transform .25s ease;}' +
            '.uzn-close:hover{background:rgba(245,124,0,.22);transform:rotate(90deg);}' +
            '.uzn-close:focus-visible{outline:3px solid rgba(245,124,0,.6);outline-offset:2px;}' +

            /* menu items */
            '.uzn-menu{display:flex;flex-direction:column;gap:8px;margin-top:4px;flex:1;' +
            'min-height:0;overflow-y:auto;}' +
            '.uzn-ctx{display:flex;flex-direction:column;gap:8px;padding-bottom:8px;' +
            'border-bottom:1px solid rgba(245,124,0,.18);}' +
            '.uzn-ctx[hidden]{display:none;}' +
            '.uzn-item{display:flex;align-items:center;gap:12px;text-decoration:none;cursor:pointer;' +
            'background:transparent;border:none;width:100%;text-align:left;box-sizing:border-box;' +
            'padding:14px 14px;border-radius:14px;font-size:1rem;font-weight:600;font-family:inherit;' +
            'color:#3a2f25;transition:background .2s ease,transform .15s ease,color .2s ease;}' +
            '.uzn-item:hover{background:rgba(245,124,0,.12);transform:translateX(3px);color:#E65100;}' +
            '.uzn-item:active{transform:translateX(1px) scale(.99);}' +
            '.uzn-item:focus-visible{outline:3px solid rgba(245,124,0,.55);outline-offset:2px;}' +
            '.uzn-item .uzn-ic{font-size:1.18rem;width:26px;text-align:center;flex:none;}' +
            '.uzn-item-back{margin-top:auto;background:linear-gradient(135deg,#FF9800,#F57C00);' +
            'color:#fff;justify-content:center;box-shadow:0 6px 16px rgba(245,124,0,.32);}' +
            '.uzn-item-back:hover{filter:brightness(1.06);transform:translateX(0);' +
            'background:linear-gradient(135deg,#FF9800,#F57C00);color:#fff;}' +

            /* ---- PHONE: bottom bar (only course pages create it) ---- */
            '.uzn-bar{display:none;}' +
            '@media(max-width:' + PHONE + 'px){' +
            'body.uzn-has-bar{padding-bottom:calc(64px + env(safe-area-inset-bottom,0px));}' +
            'body.uzn-has-bar .uzn-tab{display:none;}' +
            'body.uzn-has-bar .uzn-dup{display:none;}' +
            'body.uzn-has-bar .pro-toast{bottom:calc(76px + env(safe-area-inset-bottom,0px));}' +
            'body.uzn-has-bar #uzScrollTopBtn{bottom:calc(76px + env(safe-area-inset-bottom,0px));}' +
            '.uzn-bar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:990;' +
            'box-sizing:border-box;gap:0;padding:4px 2px calc(4px + env(safe-area-inset-bottom,0px));' +
            'background:#fff;border-top:1px solid rgba(245,124,0,.22);' +
            'box-shadow:0 -4px 18px rgba(15,23,42,.08);' +
            "font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;}" +
            'body.uzn-kb .uzn-bar{display:none;}' +
            '.uzn-bar-item{flex:1 1 0;min-width:0;min-height:54px;box-sizing:border-box;margin:0;' +
            'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;' +
            'padding:4px 1px;border:none;border-radius:12px;background:transparent;cursor:pointer;' +
            'color:#5b5348;text-decoration:none;font-family:inherit;font-size:.7rem;font-weight:700;' +
            'line-height:1.15;-webkit-tap-highlight-color:transparent;}' +
            '.uzn-bar-ic{font-size:1.25rem;line-height:1;}' +
            '.uzn-bar-tx{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
            '.uzn-bar-item[aria-current]{color:#E65100;background:rgba(245,124,0,.12);}' +
            '.uzn-bar-item:active{background:rgba(245,124,0,.18);}' +
            '.uzn-bar-item:focus-visible{outline:3px solid rgba(245,124,0,.55);outline-offset:-3px;}' +
            '}' +

            /* narrow phones */
            '@media(max-width:380px){.uzn-drawer{width:230px;}.uzn-item{padding:13px 12px;}' +
            '.uzn-bar-item{font-size:.64rem;letter-spacing:-.01em;}}' +
            '@media(max-width:340px){.uzn-bar-item{font-size:.6rem;}}' +

            /* respect reduced-motion + print */
            '@media(prefers-reduced-motion:reduce){' +
            '.uzn-tab,.uzn-scrim,.uzn-drawer,.uzn-item,.uzn-close{transition:none!important;}}' +
            '@media print{#uznNavRoot,.uzn-bar{display:none!important;}}';
        var s = document.createElement('style');
        s.id = 'uzn-nav-style';
        s.textContent = css;
        (document.head || document.documentElement).appendChild(s);
    }

    /* «Orqaga» goes UP one level, to a page the config names — never
       history.back(): the entry before this page may be the login screen,
       a payment page or another site, and a fresh tab has none at all.
         course page, topic open  → that course's topic list
         course page, topic list  → the parent (the cabinet)
         vocabulary for topic N   → the course, reopened at topic N
           … opened from an exercise → back into that exercise
         anything else            → the configured parent, or the site root */
    function backHref() {
        var href = CFG.back || '/';
        if (/-course\.html$/.test(href)) {
            var q = window.location.search || '';
            var m = /[?&]topic=(\d+)/.exec(q);
            /* came from an exercise's quick link: back INTO that exercise */
            if (m) href += '?topic=' + m[1] + (/[?&]from=exercises(?:&|$)/.test(q) ? '&start=exercises&resume=1' : '');
        }
        return href;
    }

    function goBack() {
        var n = courseNav();
        if (n && typeof n.back === 'function') { n.back(); return; }
        window.location.href = backHref();
    }

    function keyFor(href) {
        if (href === '#topics') return 'topics';
        if (href === '#progress') return 'progress';
        if (/dashboard\.html/.test(href)) return 'home';
        return '';
    }

    function homeHref() {
        if (CFG.home) return CFG.home;
        var b = (CFG.buttons || []).filter(function (x) { return x && keyFor(x.href) === 'home'; })[0];
        return b ? b.href : '';
    }

    function stageButton(stage) {
        return document.querySelector('#lessonContent [data-uzr-open="' + stage + '"]');
    }

    function openTopicNow() {
        var n = courseNav();
        var cur = n && typeof n.current === 'function' ? n.current() : null;
        return cur && cur.topicId ? cur : null;
    }

    function scrollToId(id) {
        var el = document.getElementById(id);
        if (!el) return;
        try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        catch (e) { el.scrollIntoView(); }
    }

    /** The open topic's neighbours and stages, for the drawer. */
    function contextItems() {
        var cur = openTopicNow();
        if (!cur) return [];
        var n = courseNav(), id = cur.topicId, out = [];
        if (!n.isLocked(id - 1)) {
            out.push({ key: 'prev', icon: '&#8592;', label: 'Oldingi mavzu (' + (id - 1) + ')',
                       run: function () { n.openTopic(id - 1); } });
        }
        if (!n.isLocked(id + 1)) {
            out.push({ key: 'next', icon: '&#8594;', label: 'Keyingi mavzu (' + (id + 1) + ')',
                       run: function () { n.openTopic(id + 1); } });
        }
        return out.concat(stageItems());
    }

    function stageItems() {
        var out = [];
        STAGES.forEach(function (s) {
            if (!stageButton(s[0])) return;          /* the page did not offer it: neither do we */
            out.push({ key: s[0], icon: s[1], label: s[2],
                       run: function () { var b = stageButton(s[0]); if (b) b.click(); } });
        });
        return out;
    }

    /** At most four places, then «Yana» when the drawer holds something the
        bar does not (the open topic's neighbours, the cabinet, «Orqaga»). On
        the topic list the bar already is the whole menu, so it has no «Yana». */
    function barItems(openDrawer) {
        var cur = openTopicNow(), items = [];
        if (cur) {
            items.push({ key: 'topics', icon: '📚', label: 'Mavzular', href: '#topics',
                         active: cur.stage !== 'exercises' });
            stageItems().forEach(function (it) {
                if (it.key === 'exercises') it.active = cur.stage === 'exercises';
                items.push(it);
            });
            items.push({ key: 'more', icon: '&#9776;', label: 'Yana', run: openDrawer });
        } else {
            var home = homeHref();
            if (home) items.push({ key: 'home', icon: '🏠', label: 'Bosh sahifa', href: home });
            if (document.getElementById('topics')) {
                items.push({ key: 'topics', icon: '📚', label: 'Mavzular', href: '#topics', active: true });
            }
            if (document.getElementById('progress')) {
                items.push({ key: 'progress', icon: '📊', label: 'Natijalar', href: '#progress' });
            }
        }
        return items;
    }

    function isEditable(t) {
        if (!t || !t.tagName) return false;
        if (t.isContentEditable) return true;
        if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
        return t.tagName === 'INPUT' &&
            !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(t.type || '');
    }

    var CHEVRON =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" ' +
        'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    function itemHtml(it, i, cls) {
        return '<button type="button" class="' + cls + '" data-key="' + it.key + '" data-i="' + i + '">' +
            '<span class="uzn-ic" aria-hidden="true">' + it.icon + '</span>' +
            '<span class="uzn-tx">' + it.label + '</span></button>';
    }

    function build() {
        if (!document.body || document.getElementById('uznNavRoot')) return;
        injectStyles();

        var root = document.createElement('div');
        root.id = 'uznNavRoot';

        /* slim edge tab (closed state) */
        var tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'uzn-tab';
        tab.id = 'uznTab';
        tab.setAttribute('aria-label', 'Navigatsiyani ochish');
        tab.setAttribute('aria-expanded', 'false');
        tab.setAttribute('aria-controls', 'uznDrawer');
        tab.innerHTML = CHEVRON;

        /* scrim */
        var scrim = document.createElement('div');
        scrim.className = 'uzn-scrim';
        scrim.id = 'uznScrim';

        /* drawer (open state) */
        var drawer = document.createElement('aside');
        drawer.className = 'uzn-drawer';
        drawer.id = 'uznDrawer';
        drawer.setAttribute('role', 'dialog');
        drawer.setAttribute('aria-modal', 'true');
        drawer.setAttribute('aria-label', 'Navigatsiya');
        drawer.setAttribute('aria-hidden', 'true');

        var head = document.createElement('div');
        head.className = 'uzn-head';
        var title = document.createElement('span');
        title.className = 'uzn-title';
        title.textContent = 'Navigatsiya';
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'uzn-close';
        closeBtn.id = 'uznClose';
        closeBtn.setAttribute('aria-label', 'Yopish');
        closeBtn.innerHTML = '&#10005;'; // ✕
        head.appendChild(title);
        head.appendChild(closeBtn);

        var menu = document.createElement('nav');
        menu.className = 'uzn-menu';
        menu.setAttribute('aria-label', 'Sahifa navigatsiyasi');

        /* the open topic's neighbours and stages (course pages only) */
        var ctx = document.createElement('div');
        ctx.className = 'uzn-ctx';
        ctx.hidden = true;
        menu.appendChild(ctx);
        var ctxModel = [], ctxHtml = null;

        // Contextual actions from the per-page config (e.g. Mavzular, Shaxsiy kabinet).
        (CFG.buttons || []).forEach(function (b) {
            if (!b || !b.href) return;
            var a = document.createElement('a');
            a.className = 'uzn-item';
            a.href = b.href;
            a.setAttribute('data-key', keyFor(b.href));
            a.innerHTML = '<span class="uzn-ic">' + (b.icon || '') + '</span>' +
                '<span class="uzn-tx">' + (b.label || '') + '</span>';
            // Hash links (e.g. #topics) don't unload the page, so close after click.
            a.addEventListener('click', closeSidebar);
            menu.appendChild(a);
        });

        // Universal back button — pinned to the bottom of the drawer.
        var back = document.createElement('button');
        back.type = 'button';
        back.className = 'uzn-item uzn-item-back';
        back.setAttribute('aria-label', 'Orqaga qaytish');
        back.innerHTML = '<span class="uzn-ic">&#8592;</span><span class="uzn-tx">Orqaga</span>';
        back.addEventListener('click', function () { closeSidebar(); goBack(); });
        menu.appendChild(back);

        drawer.appendChild(head);
        drawer.appendChild(menu);

        root.appendChild(tab);
        root.appendChild(scrim);
        root.appendChild(drawer);
        document.body.appendChild(root);

        var opener = tab;
        function openSidebar(from) {
            renderCtx();
            opener = from && from.focus ? from : tab;
            root.classList.add('open'); document.body.classList.add('uzn-open');
            drawer.setAttribute('aria-hidden', 'false');
            tab.setAttribute('aria-expanded', 'true');
            if (bar) bar.querySelectorAll('[data-key="more"]').forEach(function (m) { m.setAttribute('aria-expanded', 'true'); });
            try { closeBtn.focus(); } catch (e) { /* ignore */ }
        }
        function closeSidebar() {
            if (!root.classList.contains('open')) return;
            root.classList.remove('open'); document.body.classList.remove('uzn-open');
            drawer.setAttribute('aria-hidden', 'true');
            tab.setAttribute('aria-expanded', 'false');
            if (bar) bar.querySelectorAll('[data-key="more"]').forEach(function (m) { m.setAttribute('aria-expanded', 'false'); });
            /* the bar may have been redrawn while the drawer was open */
            var returnTo = document.body.contains(opener) ? opener
                : (bar && bar.querySelector('[data-key="more"]')) || tab;
            try { returnTo.focus(); } catch (e) { /* ignore */ }
        }

        function renderCtx() {
            ctxModel = contextItems();
            /* unchanged items are left alone: a redraw under a finger or a focused item loses it */
            var html = ctxModel.map(function (it, i) { return itemHtml(it, i, 'uzn-item'); }).join('');
            if (html !== ctxHtml) { ctx.innerHTML = html; ctxHtml = html; }
            ctx.hidden = !ctxModel.length;
            markDups();
        }
        ctx.addEventListener('click', function (e) {
            var b = e.target.closest('[data-i]');
            var it = b && ctxModel[Number(b.getAttribute('data-i'))];
            if (!it) return;
            closeSidebar();
            it.run();
        });

        /* ---- the phone bar ---- */
        var bar = null, barModel = [], barHtml = null;
        function markDups() {
            var keys = barModel.map(function (it) { return it.key; });
            menu.querySelectorAll('[data-key]').forEach(function (el) {
                var k = el.getAttribute('data-key');
                el.classList.toggle('uzn-dup', !!k && keys.indexOf(k) !== -1);
            });
        }
        function renderBar() {
            if (!bar) return;
            barModel = barItems(function () { openSidebar(bar.querySelector('[data-key="more"]')); });
            var html = barModel.map(function (it, i) {
                var inner = '<span class="uzn-bar-ic" aria-hidden="true">' + it.icon + '</span>' +
                            '<span class="uzn-bar-tx">' + it.label + '</span>';
                var attrs = ' class="uzn-bar-item" data-key="' + it.key + '" data-i="' + i + '"' +
                            (it.active ? ' aria-current="page"' : '');
                if (it.href) return '<a href="' + it.href + '"' + attrs + '>' + inner + '</a>';
                return '<button type="button"' + attrs +
                       (it.key === 'more' ? ' aria-haspopup="dialog" aria-controls="uznDrawer" aria-expanded="' +
                        (root.classList.contains('open') ? 'true' : 'false') + '"' : '') +
                       '>' + inner + '</button>';
            }).join('');
            if (html !== barHtml) { bar.innerHTML = html; barHtml = html; }
            markDups();
        }
        if (CFG.bar) {
            bar = document.createElement('nav');
            bar.className = 'uzn-bar';
            bar.setAttribute('aria-label', 'Asosiy navigatsiya');
            bar.addEventListener('click', function (e) {
                var el = e.target.closest('[data-i]');
                var it = el && barModel[Number(el.getAttribute('data-i'))];
                if (!it) return;
                if (it.href && it.href.charAt(0) === '#') { e.preventDefault(); scrollToId(it.href.slice(1)); return; }
                if (it.run) { e.preventDefault(); it.run(); }
            });
            document.body.appendChild(bar);
            document.body.classList.add('uzn-has-bar');
            renderBar();

            /* the virtual keyboard owns the bottom of the screen while typing */
            var kbTimer = null;
            document.addEventListener('focusin', function (e) {
                if (!isEditable(e.target)) return;
                window.clearTimeout(kbTimer);
                document.body.classList.add('uzn-kb');
            });
            document.addEventListener('focusout', function () {
                window.clearTimeout(kbTimer);
                kbTimer = window.setTimeout(function () {
                    if (!isEditable(document.activeElement)) document.body.classList.remove('uzn-kb');
                }, 120);
            });
        }

        /* the page reports topic changes; its stage cards come and go */
        var redraw = null;
        function refresh() {
            window.clearTimeout(redraw);
            redraw = window.setTimeout(function () {
                renderBar();
                if (root.classList.contains('open')) renderCtx();
            }, 60);
        }
        document.addEventListener('uz:nav', refresh);
        var lesson = document.getElementById('lessonContent');
        if (lesson && courseNav() && typeof MutationObserver === 'function') {
            new MutationObserver(refresh).observe(lesson, { childList: true, subtree: true });
        }

        tab.addEventListener('click', function () { openSidebar(tab); });
        closeBtn.addEventListener('click', closeSidebar);
        scrim.addEventListener('click', closeSidebar);
        document.addEventListener('keydown', function (e) {
            if ((e.key === 'Escape' || e.keyCode === 27) && root.classList.contains('open')) {
                closeSidebar();
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', build);
    } else {
        build();
    }
})();
