#!/usr/bin/env node
/**
 * verify_answer_checkmarks_mobile.cjs — the «✓ Верно» exercise on real phones.
 *
 * The incident happened on a phone, so the fix is judged on one. Real Chrome,
 * real device emulation at 320 / 360 / 375 / 390 / 425 px (and a desktop
 * width), the real B1 page, the real topic 12 exercise 7. Every interaction
 * goes through Input.dispatchMouseEvent / Input.insertText — a hit-tested tap,
 * not element.click() — so a button covered by anything fails here.
 *
 * Per width:
 *   - no sideways scroll on the page or inside the exercise modal
 *   - every «✓ Верно» button is at least 44x44 and overlaps nothing
 *   - long sentences wrap inside their card
 *   - the footer (score, save status, buttons) stays below the content and
 *     its own parts do not overlap
 *   - tap = "✓" in the field and a pressed button; typing a correction
 *     releases it; the whole step then grades 10 / 10
 * Screenshots go to $SHOT_DIR when it is set (for a human to look at).
 * ONLY_W=360 runs a single phone width (a quick local look).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { launch, serveRepo, findChrome } = require('./_cdp_driver.cjs');
const { progressServer } = require('./_cdp_progress_server.cjs');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(Object.is(a, b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOT_DIR = process.env.SHOT_DIR || '';

console.log('\n=== ANSWER CHECK MARKS — real phones ===');

const WIDTHS = process.env.ONLY_W ? [[Number(process.env.ONLY_W), 700, true]] : [[320, 640, true], [360, 780, true], [375, 812, true], [390, 844, true], [425, 900, true], [1280, 860, false]];
const TOPIC = 12, GROUP = 'ex7';

/* Put the open session on exercise 7, as a learner who passed 1-6 would be. */
const JUMP = `
  var s = UzExerciseSession.current(); if (!s) return 'no session';
  var i = s.groups.findIndex(function(g){return g.id === '${GROUP}';}); if (i < 0) return 'no group';
  for (var k = 0; k < i; k++) { var g = s.groups[k]; s.checked[g.id] = { correct: g.items.length, total: g.items.length, passed: true }; }
  s.cursor = i; s._renderStep(); return 'ok';`;

const GEOMETRY = `
  var body = document.querySelector('.uz-body'), foot = document.querySelector('.uz-foot');
  var de = document.documentElement;
  var R = function (el) { var r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  var hit = function (a, b) { return a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5; };
  var items = Array.prototype.slice.call(body.querySelectorAll('.b2h-item'));
  var small = [], overlap = [], wide = [], outside = [];
  items.forEach(function (it, i) {
    var btn = it.querySelector('.b2h-verdict-btn'), inp = it.querySelector('.b2h-input'), txt = it.querySelector('.b2h-text');
    if (!btn || !inp) { small.push(i + ':missing'); return; }
    var b = R(btn), n = R(inp), c = R(it);
    if (b.w < 44 || b.h < 44) small.push(i + ':' + Math.round(b.w) + 'x' + Math.round(b.h));
    if (hit(b, n)) overlap.push(i);
    if (b.l < c.l - 0.5 || b.r > c.r + 0.5 || n.l < c.l - 0.5 || n.r > c.r + 0.5) outside.push(i);
    if (txt && txt.scrollWidth > txt.clientWidth + 1) wide.push(i);
  });
  var fparts = Array.prototype.slice.call(foot.children).map(R), fclash = 0;
  for (var a = 0; a < fparts.length; a++) for (var z = a + 1; z < fparts.length; z++) if (hit(fparts[a], fparts[z])) fclash++;
  var first = items[0] && items[0].querySelector('.b2h-verdict-btn'), firstIn = items[0] && items[0].querySelector('.b2h-input');
  return JSON.stringify({
    pageOverflow: Math.max(de.scrollWidth, document.body.scrollWidth) - de.clientWidth,
    bodyOverflow: body.scrollWidth - body.clientWidth,
    items: items.length, small: small, overlap: overlap, wide: wide, outside: outside,
    footBelow: R(foot).t >= R(body).b - 1, footClash: fclash,
    sameRow: first && firstIn ? Math.abs(R(first).t - R(firstIn).t) < 4 : null,
    fieldWidth: firstIn ? Math.round(R(firstIn).w) : 0,
    tip: !!body.querySelector('.b2h-verdict-tip'),
    footText: foot.textContent.replace(/\\s+/g, ' ').trim()
  });`;

const CENTER = (sel) => `
  var el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  var r = el.getBoundingClientRect(); var x = r.left + r.width / 2, y = r.top + r.height / 2;
  var top = document.elementFromPoint(x, y);
  return JSON.stringify({ x: x, y: y, mine: !!top && (top === el || el.contains(top)) });`;

async function tap(p, sel) {
    const c = JSON.parse(await p.evaluate(CENTER(sel)) || 'null');
    if (!c) return { found: false };
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await sleep(60);
    return { found: true, mine: c.mine };
}
const state = (p, i) => p.evaluate(`return JSON.stringify({
    v: document.querySelector('[data-b2h-input="${GROUP}-${i}"]').value,
    pressed: document.querySelector('[data-b2h-verdict="${GROUP}-${i}"]').getAttribute('aria-pressed') });`).then(JSON.parse);

(async () => {
    if (!findChrome()) { console.log('  ❌ BLOCKER — no Chrome/Chromium binary found.'); process.exit(1); }
    const site = await serveRepo();
    const browser = await launch();
    console.log(`  driver: ${browser.version} · real taps and typing on the real B1 page`);
    try {
        const p = await browser.newPage();
        const seed = { B1: { completedTopics: Array.from({ length: TOPIC - 1 }, (_, i) => i + 1),
                             topicComponents: { [TOPIC]: { vocabularyCompleted: true } } } };
        /* two boundaries are substituted: identity (paid-platform.js) and the
           maintenance status, which the static test server cannot answer — left
           unanswered, the gate covers the page with "Holatni tekshirib bo‘lmadi"
           and every hit-tested tap lands on that screen instead */
        await p.route((u) => {
            if (/paid-platform\.js/.test(u)) return progressServer({ progress: seed, latencyMs: 30 });
            if (/\/api\/maintenance\?action=status/.test(u)) return JSON.stringify({ ok: true, maintenance: { active: false } });
            return null;
        });
        await p.onNewDocument(`try{localStorage.setItem('currentUser',JSON.stringify({id:'u-cm',email:'c@t.uz',role:'student'}));}catch(e){}`);
        const url = `http://127.0.0.1:${site.port}/paid-courses/b1-course.html`;

        for (const [w, h, mobile] of WIDTHS) {
            const tag = `${w}px`;
            await p.setDevice(w, h, mobile);
            await p.goto(url, { waitMs: 400 });
            await p.evaluate(`try{localStorage.clear();localStorage.setItem('currentUser',JSON.stringify({id:'u-cm',email:'c@t.uz',role:'student'}));}catch(e){} return 1;`);
            await p.goto(url, { waitMs: 1600 });
            await p.evaluate(`try{ mountB1Practice(${TOPIC}); }catch(e){} return 1;`);
            await sleep(500);
            await p.evaluate(`var s=document.querySelector('[data-uzr-open="exercises"]'); if(s)s.click(); return 1;`);
            await sleep(900);
            await p.evaluate(`var b=document.querySelector('.uz-practice-btn'); if(b)b.click(); return 1;`);
            await sleep(700);
            eq(`${tag}: reached exercise 7`, await p.evaluate(JUMP), 'ok');
            await sleep(250);
            eq(`${tag}: the screen width is real`, await p.evaluate('return window.innerWidth;'), w);

            const g = JSON.parse(await p.evaluate(GEOMETRY));
            eq(`${tag}: ten items`, g.items, 10);
            eq(`${tag}: no sideways scroll on the page`, g.pageOverflow <= 0, true);
            eq(`${tag}: no sideways scroll inside the exercise`, g.bodyOverflow <= 0, true);
            eq(`${tag}: every «✓ Верно» is at least 44x44`, g.small.join(','), '');
            eq(`${tag}: no button overlaps its field`, g.overlap.join(','), '');
            eq(`${tag}: button and field stay inside the card`, g.outside.join(','), '');
            eq(`${tag}: long sentences wrap`, g.wide.join(','), '');
            ok(g.footBelow, `${tag}: the footer never covers the exercise`);
            eq(`${tag}: footer parts do not overlap`, g.footClash, 0);
            ok(g.tip, `${tag}: the button is explained once`);
            /* the row wraps when it is too narrow for both — every common phone */
            if (w <= 390) eq(`${tag}: on a phone the button sits above the field`, g.sameRow, false);
            if (w >= 1024) eq(`${tag}: on a desktop the button sits beside the field`, g.sameRow, true);
            ok(g.fieldWidth >= 200, `${tag}: the field stays wide enough to type a sentence (${g.fieldWidth}px)`);

            /* a real tap on «✓ Верно» */
            const t0 = await tap(p, `[data-b2h-verdict="${GROUP}-0"]`);
            ok(t0.found && t0.mine, `${tag}: nothing covers the first button`);
            let s0 = await state(p, 0);
            eq(`${tag}: a tap writes ✓`, s0.v, '✓');
            eq(`${tag}: a tap presses the button`, s0.pressed, 'true');

            /* a real tap into the field and real typing */
            await tap(p, `[data-b2h-input="${GROUP}-1"]`);
            await p.send('Input.insertText', { text: 'продаются' });
            await sleep(60);
            let s1 = await state(p, 1);
            eq(`${tag}: typing reaches the field`, s1.v, 'продаются');
            eq(`${tag}: a typed correction leaves the button off`, s1.pressed, 'false');
            await tap(p, `[data-b2h-verdict="${GROUP}-1"]`);
            await tap(p, `[data-b2h-verdict="${GROUP}-1"]`);
            s1 = await state(p, 1);
            eq(`${tag}: press + release gives the correction back`, s1.v, 'продаются');

            /* the rest of the step, the way a learner would answer it */
            const keys = JSON.parse(await p.evaluate(`
              var g = UzExerciseSession.current().groups.find(function(x){return x.id==='${GROUP}';});
              return JSON.stringify(g.items.map(function(it){ var a = Array.isArray(it.answer)?it.answer:[it.answer];
                return UzNormalize.isCheckmark(a[0]) ? null : a[0]; }));`));
            for (let i = 2; i < keys.length; i++) {
                if (keys[i] == null) { await tap(p, `[data-b2h-verdict="${GROUP}-${i}"]`); continue; }
                await tap(p, `[data-b2h-input="${GROUP}-${i}"]`);
                await p.send('Input.insertText', { text: keys[i] });
            }
            await sleep(120);
            const chk = await tap(p, '.uz-foot [data-uz-act="check"]');
            ok(chk.found && chk.mine, `${tag}: the check button is reachable`);
            await sleep(400);
            const verdict = await p.evaluate(`var v=document.querySelector('.uz-verdict');return v?v.textContent.replace(/\\s+/g,' '):null;`);
            ok(verdict && /10 \/ 10/.test(verdict), `${tag}: the step grades 10 / 10 (${verdict && verdict.slice(0, 60)})`);
            const after = JSON.parse(await p.evaluate(GEOMETRY));
            eq(`${tag}: no sideways scroll after grading`, after.bodyOverflow <= 0 && after.pageOverflow <= 0, true);
            ok(/Пройдено: 7 \/ 8/.test(after.footText), `${tag}: the footer counts passed exercises (${after.footText})`);
            ok(/Saqlandi \(shu qurilmada\)/.test(after.footText), `${tag}: the save status is shown honestly`);

            if (SHOT_DIR) {
                await p.evaluate(`var b=document.querySelector('.uz-body'); if(b) b.scrollTop=0; return 1;`);
                const shot = await p.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(SHOT_DIR, `checkmarks-${w}.png`), Buffer.from(shot.data, 'base64'));
                await p.evaluate(`var it=document.querySelectorAll('.uz-body .b2h-item')[0]; if(it) it.scrollIntoView({block:'start'}); return 1;`);
                const shot2 = await p.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(SHOT_DIR, `checkmarks-${w}-items.png`), Buffer.from(shot2.data, 'base64'));
            }
            await p.evaluate(`try{UzExerciseSession.destroy();}catch(e){} return 1;`);
        }
    } finally {
        await browser.close();
        await site.close();
    }
    console.log(`\n${fail ? '❌' : '✅'} ANSWER CHECK MARKS MOBILE: ${pass}/${pass + fail} passed`);
    if (fail) { failures.slice(0, 40).forEach((f) => console.log('  - ' + f)); process.exit(1); }
})().catch((e) => { console.error('CHECKMARKS MOBILE HARNESS ERROR', e); process.exit(1); });
