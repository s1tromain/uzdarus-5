#!/usr/bin/env node
/**
 * verify_course_navigation.cjs — the navigation scenarios, in real Chrome.
 *
 * The real pages, a progress server that models the real completion rule,
 * and hit-tested taps wherever a learner taps (a covered button fails here).
 *   1  cabinet → course → topic → exercise
 *   2  exercise → vocabulary → «Orqaga» → the same exercise, same answer
 *   3  exercise → grammar → browser Back, and → «Mashqlarga o‘tish»
 *   4  exercise → previous topic
 *   5  exercise → the next topic, and only an unlocked one
 *   6  a half-done exercise → page reload → answers restored
 *   7  answers → another section (the cabinet) → «O‘qishni davom ettirish»
 *   8  saved progress → tab closed → a new tab → resumed; the server's
 *      record untouched by any draft
 *  10  no way around a lock: locked or unknown ?topic=, a locked topic's
 *      resume link, no exam links, no quick links on exam pages
 *  +   «Orqaga» goes up one level and never uses history.back(); the
 *      last-topic pointer is per learner; A1, A2, B2 are wired the same way
 * (9 — phones — is verify_course_navigation_mobile.cjs.)
 */
'use strict';
const { launch, serveRepo, findChrome, sleep } = require('./_cdp_driver.cjs');
const { UID, B1_4, titleIs, FIELD, MODAL_OPEN, SETTLED, kit } = require('./_nav_test_kit.cjs');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

const PRACTICE = `!!document.querySelector('#quizSection .uz-practice-btn')`;
const ASK = `!!document.querySelector('.uz-ask .uz-btn-primary')`;
const STEP_AT = (n) => `${MODAL_OPEN} && UzExerciseSession.current().cursor === ${n}`;
const FIELD_VALUE = `var f = document.querySelector('${FIELD}'); return f ? f.value : null;`;

(async () => {
    if (!findChrome()) { console.log('  ❌ BLOCKER — no Chrome/Chromium binary found.'); process.exit(1); }
    const site = await serveRepo();
    const browser = await launch();
    const base = `http://127.0.0.1:${site.port}/`;
    console.log('\n=== COURSE NAVIGATION — real Chrome ===');
    console.log(`  driver: ${browser.version}`);
    try {
        let p = await browser.newPage();
        await p.setDevice(375, 812, true);
        let k = await kit(browser, p, base).init();
        let t;

        /* 1 — cabinet → course → topic → exercise, by taps */
        await k.fresh('my.cabinet/dashboard.html', B1_4);
        ok(await k.until(`!!document.querySelector('#courseProgressGrid a.btn[href*="b1-course"]')`, 8000), '1: the cabinet offers the course');
        t = await k.tap('#courseProgressGrid a.btn[href*="b1-course"]');
        ok(t.found && t.mine, '1: «Kursni ochish» is reachable');
        ok(await k.until(`/b1-course\\.html$/.test(location.pathname) && !!document.querySelector('[data-topic-id="5"]:not(.sequence-locked)')`, 12000),
           '1: the course opens on its topic list');
        await k.until(SETTLED, 10000);
        t = await k.tap('[data-topic-id="5"]');
        ok(t.found && t.mine, '1: the topic card is reachable');
        ok(await k.until(titleIs(5), 4000), '1: the topic opens');
        eq('1: the address says where', await k.search(), '?topic=5');
        t = await k.tap('#lessonContent [data-uzr-open="exercises"]');
        ok(t.found && t.mine && await k.until(PRACTICE, 8000), '1: the exercises stage opens');
        t = await k.tap('#quizSection .uz-practice-btn');
        ok(t.found && t.mine && await k.until(MODAL_OPEN, 5000), '1: the exercise opens');
        const p1 = await k.pointer();
        eq('1: the learner\'s pointer', p1 && [p1.course, p1.topicId, p1.stage], ['B1', 5, 'exercises']);

        /* 2 — exercise → vocabulary → «Orqaga» → the same exercise */
        const step = await p.evaluate(`var s = UzExerciseSession.current(); if (!s || !s.dom) return -2;
            for (var i = 0; i < s.groups.length; i++) { s.cursor = i; s._renderStep(); if (document.querySelector('${FIELD}')) return i; } return -1;`);
        ok(step >= 0, `2: an exercise with a text field (${step})`);
        await k.tap(FIELD);
        await p.send('Input.insertText', { text: 'проверка' });
        ok(await k.until(`/Saqlandi \\(shu qurilmada\\)/.test((document.querySelector('.uz-foot .uz-save') || {}).textContent || '')`, 2000),
           '2: the answer is saved — on this device, and it says so');
        const ql = JSON.parse(await p.evaluate(`return JSON.stringify([].map.call(document.querySelectorAll('.uz-modal .uz-quick-link'),
            function (a) { return { h: a.getAttribute('href'), hh: Math.round(a.getBoundingClientRect().height) }; }));`));
        eq('2: quick links of THIS topic', ql.map((l) => l.h),
           ['grammar-b1b2.html?course=B1&topic=5&from=exercises', 'b1-vocabulary.html?topic=5&from=exercises']);
        ok(ql.length === 2 && ql.every((l) => l.hh >= 44), '2: quick links are 44px tall');
        t = await k.tap('.uz-modal .uz-quick-link[href^="b1-vocabulary"]');
        ok(t.found && t.mine, '2: «Lug‘at» is reachable');
        ok(await k.until(`/b1-vocabulary\\.html$/.test(location.pathname) && !!document.getElementById('uznTab')`, 8000), '2: the vocabulary opens');
        await sleep(600);
        await k.tap('#uznTab');
        await sleep(450);
        t = await k.tap('.uzn-item-back');
        ok(t.found && t.mine, '2: the vocabulary\'s «Orqaga» is reachable');
        ok(await k.until(STEP_AT(step), 15000), '2: «Orqaga» goes back into the same exercise');
        eq('2: with the answer', await p.evaluate(FIELD_VALUE), 'проверка');
        ok(await k.until(`!/resume=1/.test(location.search)`, 3000), '2: the one-shot return flag is dropped');

        /* 3 — exercise → grammar → Back; grammar → «Mashqlarga o‘tish» */
        await k.until(SETTLED, 8000);
        t = await k.tap('.uz-modal .uz-quick-link[href^="grammar"]');
        ok(t.found && t.mine, '3: «Grammatika» is reachable');
        ok(await k.until(`/grammar-b1b2\\.html$/.test(location.pathname) && /course=B1/.test(location.search) && /topic=5/.test(location.search)`, 8000),
           '3: this topic\'s grammar opens');
        const hist = await p.send('Page.getNavigationHistory');
        const prev = hist.entries[hist.currentIndex - 1];
        ok(prev && /[?&]resume=1/.test(prev.url), '3: leaving marked the exercise for return');
        await p.send('Page.navigateToHistoryEntry', { entryId: prev.id });
        ok(await k.until(STEP_AT(step), 15000), '3: browser Back reopens the same exercise');
        eq('3: with the answer', await p.evaluate(FIELD_VALUE), 'проверка');
        await k.until(SETTLED, 8000);
        await k.tap('.uz-modal .uz-quick-link[href^="grammar"]');
        ok(await k.until(`!!document.querySelector('[data-gr="exercises"]')`, 10000), '3: the grammar offers «Mashqlarga o‘tish»');
        t = await k.tap('[data-gr="exercises"]');
        ok(t.found && t.mine, '3: «Mashqlarga o‘tish» is reachable');
        ok(await k.until(STEP_AT(step), 15000), '3: «Mashqlarga o‘tish» goes back into the same exercise');
        eq('3: with the answer', await p.evaluate(FIELD_VALUE), 'проверка');

        /* 4 — exercise → previous topic */
        await k.until(SETTLED, 8000);
        t = await k.tap('.uz-modal .uz-close');
        ok(t.found && t.mine, '4: the exercise closes');
        await sleep(300);
        t = await k.tap('.uzc-pager [data-uzc="prev"]');
        ok(t.found && t.mine, '4: «Oldingi mavzu» is reachable');
        ok(await k.until(titleIs(4), 4000), '4: topic 4 opens');
        eq('4: the address follows', await k.search(), '?topic=4');

        /* 5 — exercise → the next topic (an unlocked one) */
        await k.tap('#lessonContent [data-uzr-open="exercises"]');
        if (await k.until(PRACTICE, 6000)) {
            await k.tap('#quizSection .uz-practice-btn');
            if (await k.until(ASK, 1500)) await k.tap('.uz-ask .uz-btn-primary');
            ok(await k.until(MODAL_OPEN, 4000), '5: topic 4\'s exercise opens');
            await k.tap('.uz-modal .uz-close');
            await sleep(300);
        }
        t = await k.tap('.uzc-pager [data-uzc="next"]');
        ok(t.found && t.mine, '5: «Keyingi mavzu» is reachable');
        ok(await k.until(titleIs(5), 4000), '5: topic 5 opens');
        const nx = JSON.parse(await p.evaluate(`var b = document.querySelector('.uzc-pager [data-uzc="next"]');
            return JSON.stringify({ off: !!b && b.disabled, why: (document.getElementById('uzcNextWhy') || {}).textContent || '' });`));
        ok(nx.off && /5-mavzu tugagach/.test(nx.why), '5: topic 6 stays shut until topic 5 is done, and says why');
        t = await k.tap('.uzc-pager [data-uzc="next"]');
        await sleep(400);
        ok(await p.evaluate(`return ${titleIs(5)};`) && (await k.alerts()) === 0, '5: tapping the shut «Keyingi mavzu» does nothing');

        /* 6 — a half-done exercise survives a reload */
        await k.tap('#lessonContent [data-uzr-open="exercises"]');
        ok(await k.until(PRACTICE, 8000), '6: the exercises stage');
        await k.tap('#quizSection .uz-practice-btn');
        ok(await k.until(ASK, 4000), '6: the session offers to continue');
        await k.tap('.uz-ask .uz-btn-primary');
        ok(await k.until(STEP_AT(step), 4000), '6: at the same exercise');
        await p.evaluate(`var f = document.querySelector('${FIELD}'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
        await k.tap(FIELD);
        await p.send('Input.insertText', { text: 'перезагрузка' });
        await sleep(250);
        await p.send('Page.reload', {});
        await p.waitForLoad();
        await k.until(SETTLED, 10000);
        eq('6: the address survives the reload', await k.search(), '?topic=5&start=exercises');
        ok(await k.until(PRACTICE, 12000), '6: back on the exercises stage');
        ok(/Продолжить/.test(await p.evaluate(`return document.querySelector('#quizSection .uz-practice-btn').textContent;`)), '6: the card offers to continue');
        await k.tap('#quizSection .uz-practice-btn');
        ok(await k.until(ASK, 4000), '6: and asks');
        await k.tap('.uz-ask .uz-btn-primary');
        ok(await k.until(STEP_AT(step), 4000), '6: the same exercise after a reload');
        eq('6: with the answer typed before it', await p.evaluate(FIELD_VALUE), 'перезагрузка');

        /* 7 — answers → another section → back */
        await k.tap('.uz-modal .uz-close');
        await sleep(300);
        t = await k.tap('.uzn-bar-item[data-key="more"]');
        ok(t.found && t.mine, '7: «Yana» is reachable');
        await sleep(450);
        t = await k.tap('#uznNavRoot a.uzn-item[data-key="home"]');
        ok(t.found && t.mine, '7: «Shaxsiy kabinet» is reachable');
        ok(await k.until(`!!document.getElementById('continueLearning')`, 10000), '7: the cabinet shows «O‘qishni davom ettirish»');
        const cl = JSON.parse(await p.evaluate(`var c = document.getElementById('continueLearning');
            return JSON.stringify({ t: c.querySelector('.continue-title').textContent, m: c.querySelector('.continue-meta').textContent,
              h: c.querySelector('a.btn').getAttribute('href'), next: c.nextElementSibling && c.nextElementSibling.id });`));
        eq('7: it names the topic', cl.t, 'B1 · 5-mavzu: Muammolar va hissiyotlar');
        ok(/javoblar shu qurilmada saqlangan/.test(cl.m) && /Kurs: 4\/20 mavzu/.test(cl.m), `7: honest about where the answers are (${cl.m})`);
        eq('7: it leads to the exercises', cl.h, '../paid-courses/b1-course.html?topic=5&start=exercises');
        eq('7: first thing under the profile', cl.next, 'subscriptionCard');
        await k.shot('nav-cabinet');
        t = await k.tap('#continueLearning a.btn');
        ok(t.found && t.mine, '7: «Davom ettirish» is reachable');
        ok(await k.until(`${PRACTICE} && ${titleIs(5)}`, 14000), '7: lands on topic 5\'s exercises');
        await k.until(SETTLED, 8000);
        await k.tap('#quizSection .uz-practice-btn');
        if (await k.until(ASK, 4000)) await k.tap('.uz-ask .uz-btn-primary');
        ok(await k.until(STEP_AT(step), 4000), '7: the same exercise');
        eq('7: with the answer', await p.evaluate(FIELD_VALUE), 'перезагрузка');

        /* 8 — tab closed, a new tab */
        await p.close();
        p = await browser.newPage();
        await p.setDevice(375, 812, true);
        k = await kit(browser, p, base).init();
        await k.open('my.cabinet/dashboard.html');
        ok(await k.until(`!!document.getElementById('continueLearning')`, 10000), '8: a new tab: the cabinet still knows the place');
        await k.tap('#continueLearning a.btn');
        ok(await k.until(`${PRACTICE} && ${titleIs(5)}`, 14000), '8: back on topic 5\'s exercises');
        await k.until(SETTLED, 8000);
        await k.tap('#quizSection .uz-practice-btn');
        if (await k.until(ASK, 4000)) await k.tap('.uz-ask .uz-btn-primary');
        ok(await k.until(STEP_AT(step), 4000), '8: the same exercise');
        eq('8: with the answer', await p.evaluate(FIELD_VALUE), 'перезагрузка');
        const srv = await p.evaluate(`return JSON.parse(localStorage.getItem('__cdp_server_state__') || 'null');`);
        eq('8: no draft completed anything on the server', srv && srv.B1 && srv.B1.completedTopics, [1, 2, 3, 4]);

        /* 10 — no way around a lock */
        await k.fresh('paid-courses/b1-course.html?topic=9', B1_4, { waitMs: 2000 });
        eq('10: a locked topic does not open', await p.evaluate('return ' + titleIs(9) + ';'), false);
        eq('10: nothing locked is tapped (no alert)', await k.alerts(), 0);
        ok(await k.until(`location.search === ''`, 14000), '10: the address lets go of it');
        await k.fresh('paid-courses/b1-course.html?topic=6&start=exercises&resume=1', B1_4, { waitMs: 2000 });
        await sleep(1500);
        eq('10: a locked topic\'s exercises cannot be resumed by link',
           await p.evaluate(`return ${titleIs(6)} || !!document.querySelector('.uz-modal') || ${PRACTICE};`), false);
        eq('10: no alert', await k.alerts(), 0);
        await k.fresh('paid-courses/b1-course.html?topic=99', B1_4);
        ok(await k.until(`location.search === ''`, 4000), '10: an unknown topic is dropped at once');
        await k.fresh('paid-courses/b1-course.html?topic=5', B1_4);
        ok(await k.until(titleIs(5), 12000), '10: topic 5 open');
        eq('10: no navigation item leads to an exam', await p.evaluate(`return [].filter.call(
            document.querySelectorAll('.uzn-bar a, #uznNavRoot a, .uzc-pager a'), function (a) { return /exam/i.test(a.getAttribute('href') || ''); }).length;`), 0);
        for (const page of ['paid-courses/b1-final-exam.html', 'paid-courses/a1-final-exam.html']) {
            await k.fresh(page, B1_4, { waitMs: 800 });
            eq(`10: ${page} gets no quick links and no course navigation`,
               await p.evaluate('return typeof window.UzQuickLinks + "/" + typeof window.UzCourseNav;'), 'undefined/undefined');
        }

        /* + «Orqaga»: up one level, never history.back() */
        await k.fresh('paid-courses/grammar-b1b2.html?course=B1&topic=5', B1_4, { waitMs: 400 });
        await p.send('Page.navigate', { url: base + 'paid-courses/b1-course.html',
                                        referrer: base + 'paid-courses/grammar-b1b2.html?course=B1&topic=5' });
        await p.waitForLoad();
        ok(await k.until(`!!document.querySelector('[data-topic-id="5"]:not(.sequence-locked)')`, 12000), '+: the grid is ready');
        await p.evaluate('UzCourseNav.openTopic(5); return 1;');
        ok(await k.until(titleIs(5), 4000), '+: topic 5 open');
        await p.evaluate(`document.querySelector('.uzn-item-back').click(); return 1;`);
        ok(await k.until(`location.search === '' && /b1-course\\.html$/.test(location.pathname) && !UzCourseNav.current().topicId`, 3000),
           '+: «Orqaga» in a topic returns to this course\'s topic list');
        k.docs.length = 0;
        await p.evaluate(`document.querySelector('.uzn-item-back').click(); return 1;`);
        await sleep(1500);
        ok(k.docs.some((u) => /\/my\.cabinet\/dashboard\.html/.test(u)), '+: «Orqaga» on the list goes to the cabinet');
        ok(!/grammar-b1b2/.test(await p.evaluate('return location.href;')), '+: never back to whatever page came before');

        /* + the pointer belongs to a learner; a pointer to a course without access is not offered */
        await k.fresh('paid-courses/b1-course.html?topic=1', B1_4, { signedIn: false });
        ok(await k.until(titleIs(1), 12000), '+: a guest can open topic 1');
        eq('+: no pointer is written for a guest', await p.evaluate(`return Object.keys(localStorage).filter(function (k) {
            return k.indexOf('uzdarus:last-topic:') === 0; }).length;`), 0);
        await k.fresh('my.cabinet/dashboard.html', B1_4);
        await p.evaluate(`localStorage.setItem('uzdarus:last-topic:${UID}', JSON.stringify({ v: 1, course: 'A1', topicId: 3, title: 'x', stage: 'overview' })); return 1;`);
        await k.open('my.cabinet/dashboard.html');
        ok(await k.until(`!!document.getElementById('continueLearning')`, 8000), '+: a pointer to a course without access…');
        eq('+: …gives way to the server record of a course the learner can open',
           await p.evaluate(`return document.querySelector('#continueLearning a.btn').getAttribute('href');`), '../paid-courses/b1-course.html?topic=5');

        /* + the other courses */
        await p.setDevice(1280, 860, false);
        for (const [c, n] of [['a1', 12], ['a2', 16], ['b2', 16]]) {
            await k.fresh(`paid-courses/${c}-course.html?topic=1`, {});
            ok(await k.until(titleIs(1), 12000), `+ ${c}: ?topic=1 opens topic 1`);
            eq(`+ ${c}: every grid card is addressable`, await p.evaluate(`return document.querySelectorAll('[data-topic-id]').length;`), n);
            ok(await k.until(`!!document.querySelector('.uzc-pager [data-uzc="list"]')`, 3000), `+ ${c}: the pager is drawn`);
            eq(`+ ${c}: the address`, await k.search(), '?topic=1');
            eq(`+ ${c}: quick links`, await p.evaluate(`return UzQuickLinks('${c.toUpperCase()}', 1).map(function (l) { return l.href; });`),
               [`grammar-${c[0] === 'a' ? 'a1a2' : 'b1b2'}.html?course=${c.toUpperCase()}&topic=1&from=exercises`, `${c}-vocabulary.html?topic=1&from=exercises`]);
        }
        await k.fresh('b2-demo.html', {}, { waitMs: 800 });
        eq('+ b2-demo: no quick links', await p.evaluate('return typeof window.UzQuickLinks;'), 'undefined');
    } finally {
        await browser.close();
        await site.close();
    }
    console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
    failures.forEach((f) => console.log('  ❌ ' + f));
    process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
