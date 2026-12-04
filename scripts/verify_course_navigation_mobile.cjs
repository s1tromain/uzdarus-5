#!/usr/bin/env node
/**
 * verify_course_navigation_mobile.cjs — the course navigation on phones.
 *
 * Real Chrome with device emulation (touch, DPR 3, a phone's user agent) at
 * 320 / 360 (Android) / 375 / 390 (iPhone) / 425 px, and a desktop. This is
 * Chromium emulating those phones — not WebKit on a real iPhone.
 * Per phone:
 *   - the bar: pinned to the bottom, every item at least 44x44, labels fit,
 *     nothing covers it, no sideways scroll, the end of the page scrolls
 *     clear of it, the edge tab yields to it
 *   - it steps aside while the keyboard is up, and comes back
 *   - «Yana» opens the drawer, which holds only what the bar does not
 *   - «Mashqlar» opens the stage; the exercise modal then covers the bar,
 *     and the exercise's own buttons stay reachable
 * Desktop: no bar, the edge tab stays, the drawer offers the topic's
 * neighbours and stages. UI_SUITE_FAST=1 checks one phone; ONLY_W=320 picks it.
 */
'use strict';
const { launch, serveRepo, findChrome, sleep } = require('./_cdp_driver.cjs');
const { B1_4, titleIs, MODAL_OPEN, kit } = require('./_nav_test_kit.cjs');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ALL = [[320, 640, 'phone', ANDROID], [360, 780, 'Android', ANDROID], [375, 812, 'phone', IPHONE],
             [390, 844, 'iPhone', IPHONE], [425, 900, 'phone', ANDROID]];
const PHONES = process.env.ONLY_W ? ALL.filter((d) => d[0] === Number(process.env.ONLY_W))
    : process.env.UI_SUITE_FAST ? [ALL[1]] : ALL;

const BAR = `
  var bar = document.querySelector('.uzn-bar'), de = document.documentElement;
  var tab = document.querySelector('.uzn-tab');
  var out = { shown: !!bar && getComputedStyle(bar).display !== 'none', tab: tab ? getComputedStyle(tab).display : 'none',
              overflow: Math.max(de.scrollWidth, document.body.scrollWidth) - de.clientWidth };
  if (!out.shown) return JSON.stringify(out);
  var r = bar.getBoundingClientRect(), items = [].slice.call(bar.querySelectorAll('.uzn-bar-item'));
  out.keys = items.map(function (i) { return i.getAttribute('data-key'); });
  out.current = items.filter(function (i) { return i.hasAttribute('aria-current'); }).map(function (i) { return i.getAttribute('data-key'); });
  out.atBottom = Math.abs(r.bottom - window.innerHeight) < 1.5;
  out.small = []; out.cut = []; out.covered = [];
  items.forEach(function (it) {
    var q = it.getBoundingClientRect(), k = it.getAttribute('data-key');
    if (q.width < 44 || q.height < 44) out.small.push(k + ':' + Math.round(q.width) + 'x' + Math.round(q.height));
    var tx = it.querySelector('.uzn-bar-tx');
    if (tx && (tx.scrollWidth > tx.clientWidth || tx.getBoundingClientRect().width > q.width)) out.cut.push(k + ':' + tx.scrollWidth + '/' + tx.clientWidth);
    var top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    if (!top || !(top === it || it.contains(top))) out.covered.push(k + ':' + (top ? top.tagName + '.' + top.className : 'none'));
  });
  var pager = document.querySelector('.uzc-pager');
  out.pagerSmall = pager ? [].slice.call(pager.querySelectorAll('.uzc-btn')).filter(function (b) {
      return b.getBoundingClientRect().height < 44; }).length : -1;
  window.scrollTo(0, de.scrollHeight);
  var blocks = [].slice.call(document.body.children).filter(function (e) {
      var s = getComputedStyle(e); return s.display !== 'none' && s.position !== 'fixed' && s.position !== 'absolute' &&
          !/^(SCRIPT|STYLE|LINK)$/.test(e.tagName) && e.getBoundingClientRect().height > 0; });
  var last = blocks[blocks.length - 1];
  out.lastClear = !last || last.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + 1;
  window.scrollTo(0, 0);
  return JSON.stringify(out);`;

const VISIBLE_DRAWER = `return JSON.stringify([].slice.call(document.querySelectorAll('#uznNavRoot .uzn-menu [data-key], #uznNavRoot .uzn-item-back'))
    .filter(function (e) { return e.getBoundingClientRect().height > 0; }).map(function (e) { return e.getAttribute('data-key') || 'back'; }));`;

(async () => {
    if (!findChrome()) { console.log('  ❌ BLOCKER — no Chrome/Chromium binary found.'); process.exit(1); }
    const site = await serveRepo();
    const browser = await launch();
    const base = `http://127.0.0.1:${site.port}/`;
    console.log('\n=== COURSE NAVIGATION — phones (Chromium device emulation) ===');
    console.log(`  driver: ${browser.version}`);
    try {
        const p = await browser.newPage();
        const k = await kit(browser, p, base).init();
        for (const [w, h, name, ua] of PHONES) {
            const tag = `${w}px ${name}`;
            await p.send('Emulation.setUserAgentOverride', { userAgent: ua });
            await p.setDevice(w, h, true);
            await k.fresh('paid-courses/b1-course.html?topic=5', B1_4);
            ok(await k.until(titleIs(5), 12000), `${tag}: topic 5 open`);
            eq(`${tag}: the emulated screen`, await p.evaluate('return window.innerWidth + "/" + (navigator.maxTouchPoints > 0);'), `${w}/true`);
            await sleep(300);
            const g = JSON.parse(await p.evaluate(BAR));
            eq(`${tag}: the bar is shown`, g.shown, true);
            eq(`${tag}: a topic's items`, g.keys, ['topics', 'grammar', 'vocabulary', 'exercises', 'more']);
            eq(`${tag}: the current item`, g.current, ['topics']);
            ok(g.atBottom, `${tag}: pinned to the bottom`);
            eq(`${tag}: every item at least 44x44`, g.small, []);
            eq(`${tag}: labels fit`, g.cut, []);
            eq(`${tag}: nothing covers the bar`, g.covered, []);
            ok(g.overflow <= 0, `${tag}: no sideways scroll (${g.overflow})`);
            eq(`${tag}: the edge tab yields to the bar`, g.tab, 'none');
            eq(`${tag}: pager buttons are 44px tall`, g.pagerSmall, 0);
            ok(g.lastClear, `${tag}: the end of the page scrolls clear of the bar`);
            await k.shot(`nav-${w}`);

            const kb = await p.evaluate(`var i = document.createElement('input'); i.type = 'text'; i.id = '__kb';
                document.getElementById('lessonContent').appendChild(i); i.focus();
                return getComputedStyle(document.querySelector('.uzn-bar')).display;`);
            eq(`${tag}: the bar steps aside while typing`, kb, 'none');
            await p.evaluate(`document.getElementById('__kb').blur(); return 1;`);
            await sleep(250);
            eq(`${tag}: and comes back`, await p.evaluate(`var i = document.getElementById('__kb'); i.parentNode.removeChild(i);
                return getComputedStyle(document.querySelector('.uzn-bar')).display;`), 'flex');

            const more = await k.tap('.uzn-bar-item[data-key="more"]');
            ok(more.found && more.mine, `${tag}: «Yana» is reachable`);
            await sleep(400);
            eq(`${tag}: «Yana» opens the drawer`, await p.evaluate(`return [document.getElementById('uznNavRoot').classList.contains('open'),
                document.querySelector('.uzn-bar-item[data-key="more"]').getAttribute('aria-expanded')];`), [true, 'true']);
            eq(`${tag}: the drawer holds only what the bar does not`, JSON.parse(await p.evaluate(VISIBLE_DRAWER)), ['prev', 'home', 'back']);
            await k.shot(`nav-${w}-drawer`);
            await k.tap('#uznClose');
            await sleep(400);
            eq(`${tag}: the drawer closes`, await p.evaluate(`return document.getElementById('uznNavRoot').classList.contains('open');`), false);

            const ex = await k.tap('.uzn-bar-item[data-key="exercises"]');
            ok(ex.found && ex.mine, `${tag}: «Mashqlar» is reachable`);
            ok(await k.until(`!!document.querySelector('#quizSection .uz-practice-btn')`, 8000), `${tag}: «Mashqlar» opens the stage`);
            ok(await k.until(`!!document.querySelector('.uzn-bar-item[data-key="exercises"][aria-current]')`, 2000), `${tag}: and becomes the current item`);
            await k.tap('#quizSection .uz-practice-btn');
            ok(await k.until(MODAL_OPEN, 5000), `${tag}: the exercise opens`);
            eq(`${tag}: the exercise modal covers the bar`, await p.evaluate(`var it = document.querySelector('.uzn-bar-item'); var q = it.getBoundingClientRect();
                var top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!top && !!top.closest('.uz-modal');`), true);
            eq(`${tag}: the exercise's own buttons stay reachable`, await p.evaluate(`var b = document.querySelector('.uz-foot .uz-btn'); if (!b) return false;
                var q = b.getBoundingClientRect(); var top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
                return !!top && (top === b || b.contains(top));`), true);
            const quick = JSON.parse(await p.evaluate(`var de = document.querySelector('.uz-body'); return JSON.stringify({
                n: document.querySelectorAll('.uz-modal .uz-quick-link').length,
                over: de ? de.scrollWidth - de.clientWidth : -1 });`));
            eq(`${tag}: quick links present, no sideways scroll in the exercise`, [quick.n, quick.over <= 0], [2, true]);
            await k.shot(`nav-${w}-exercise`);
        }

        await p.send('Emulation.setUserAgentOverride', { userAgent: '' });
        await p.setDevice(1280, 860, false);
        await k.fresh('paid-courses/b1-course.html?topic=5', B1_4);
        ok(await k.until(titleIs(5), 12000), 'desktop: topic 5 open');
        const dg = JSON.parse(await p.evaluate(BAR));
        eq('desktop: no bar', dg.shown, false);
        eq('desktop: the edge tab stays', dg.tab, 'flex');
        await k.tap('#uznTab');
        await sleep(400);
        eq('desktop: the drawer offers the topic\'s neighbours and stages', JSON.parse(await p.evaluate(VISIBLE_DRAWER)),
           ['prev', 'grammar', 'vocabulary', 'exercises', 'topics', 'home', 'back']);
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await sleep(400);
        eq('desktop: Escape closes it and gives focus back to the tab', await p.evaluate(`return [document.getElementById('uznNavRoot').classList.contains('open'),
            document.activeElement && document.activeElement.id];`), [false, 'uznTab']);
    } finally {
        await browser.close();
        await site.close();
    }
    console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
    failures.forEach((f) => console.log('  ❌ ' + f));
    process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
