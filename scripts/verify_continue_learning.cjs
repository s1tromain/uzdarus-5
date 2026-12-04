#!/usr/bin/env node
/**
 * verify_continue_learning.cjs — the cabinet's «O‘qishni davom ettirish» rule.
 *
 * my.cabinet/continue-learning.js picks where a learner left off. It must:
 *   - prefer the last topic opened on this device (course-nav.js's pointer),
 *     but only for a course the cabinet's own access rule opens;
 *   - move on when the server says that topic is done;
 *   - fall back to the server's record (first topic not done in the most
 *     advanced course in progress) when this device has no pointer;
 *   - never read another learner's pointer or draft, never trust a malformed
 *     or out-of-range pointer, never offer a finished course;
 *   - describe an exercise draft as kept on THIS device, not on a server;
 *   - write the title as text, never as markup.
 */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

function memory(seed) {
    const m = new Map(Object.entries(seed || {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const TOTALS = { A1: 12, A2: 16, B1: 20, B2: 16 };
const ptr = (uid, o) => ({ ['uzdarus:last-topic:' + uid]: Object.assign({ v: 1, at: 1 }, o) });
const draftKey = (uid, c, t) => `uzdarus:exercise-draft:${uid}:${c}:${t}:v2`;

(async () => {
    const M = await import(pathToFileURL(path.join(__dirname, '..', 'my.cabinet', 'continue-learning.js')).href);
    console.log('\n=== CONTINUE LEARNING (cabinet) ===');

    const pick = (o) => M.pickContinueTarget(Object.assign({
        uid: 'u1', totals: TOTALS, storage: memory(),
        completed: () => null, canOpen: () => true
    }, o));

    /* 1. the device pointer wins */
    let t = pick({ storage: memory(ptr('u1', { course: 'B1', topicId: 5, title: 'Muammolar', stage: 'exercises' })),
                   completed: (c) => (c === 'B1' ? [1, 2, 3, 4] : null) });
    eq('pointer → its topic', t && [t.course, t.topicId, t.stage, t.source, t.title], ['B1', 5, 'exercises', 'device', 'Muammolar']);
    eq('pointer → exercises link', t && M.continueHref('../paid-courses/b1-course.html', t), '../paid-courses/b1-course.html?topic=5&start=exercises');

    /* 2. another learner's pointer is not this learner's */
    t = pick({ uid: 'u2', storage: memory(ptr('u1', { course: 'B1', topicId: 5 })) });
    eq('someone else\'s pointer is ignored', t, null);
    eq('no uid, no block', pick({ uid: '', storage: memory(ptr('', { course: 'B1', topicId: 5 })) }), null);

    /* 3. access: the cabinet's rule, not the pointer's say-so */
    t = pick({ storage: memory(ptr('u1', { course: 'B2', topicId: 3 })), canOpen: (c) => c !== 'B2',
               completed: (c) => (c === 'A2' ? [1, 2] : null) });
    eq('a course the cabinet refuses falls back to the server record', t && [t.course, t.topicId, t.source], ['A2', 3, 'server']);
    t = pick({ storage: memory(ptr('u1', { course: 'B2', topicId: 3 })), canOpen: () => false,
               completed: () => [1, 2] });
    eq('nothing openable → no block', t, null);

    /* 4. malformed / out-of-range pointers */
    for (const bad of [{ course: 'C1', topicId: 2 }, { course: 'B1', topicId: 21 }, { course: 'B1', topicId: 0 },
                       { course: 'B1', topicId: 2.5 }, { course: 'B1', topicId: '5x' }, { v: 2, course: 'B1', topicId: 5 }]) {
        eq('rejects pointer ' + JSON.stringify(bad), pick({ storage: memory(ptr('u1', bad)) }), null);
    }
    eq('rejects unparsable pointer', pick({ storage: memory({ 'uzdarus:last-topic:u1': '{oops' }) }), null);
    eq('survives a storage that throws', pick({ storage: { getItem() { throw new Error('denied'); } } }), null);

    /* 5. the server says the pointer topic is done: carry on */
    t = pick({ storage: memory(ptr('u1', { course: 'B1', topicId: 5, title: 'Old' })),
               completed: (c) => (c === 'B1' ? [1, 2, 3, 4, 5] : null) });
    eq('done topic → the first one not done', t && [t.course, t.topicId, t.title, t.source], ['B1', 6, '', 'server']);
    t = pick({ storage: memory(ptr('u1', { course: 'A1', topicId: 2 })),
               completed: (c) => (c === 'A1' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : c === 'A2' ? [1] : null) });
    eq('finished course → the next course in progress', t && [t.course, t.topicId], ['A2', 2]);
    t = pick({ storage: memory(ptr('u1', { course: 'B1', topicId: 2 })), completed: (c) => (c === 'B1' ? [1, 2, 3, 5] : null) });
    eq('a gap is the next topic', t && t.topicId, 4);

    /* 6. no pointer: the server record, most advanced course first */
    t = pick({ completed: (c) => ({ A1: [1, 2, 3], B1: [1, 2] })[c] || null });
    eq('fallback → most advanced course in progress', t && [t.course, t.topicId, t.source], ['B1', 3, 'server']);
    eq('fallback → overview link', t && M.continueHref('../paid-courses/b1-course.html', t), '../paid-courses/b1-course.html?topic=3');
    eq('nothing started → no block', pick({ completed: () => [] }), null);

    /* 7. drafts: this learner's, this topic's, and only when they hold something */
    const d = (o) => Object.assign({ v: 1, fingerprint: 'x', course: 'B1', topicId: 5, cursor: 2, answers: {}, checked: {} }, o);
    t = pick({ storage: memory(Object.assign(ptr('u1', { course: 'B1', topicId: 5 }),
                { [draftKey('u1', 'B1', 5)]: d({ checked: { ex1: { passed: true }, ex2: { passed: false } } }) })) });
    eq('draft → passed count', t && t.draft, { passed: 1 });
    eq('draft → exercises link even from the overview', t && M.continueHref('x.html', t), 'x.html?topic=5&start=exercises');
    t = pick({ storage: memory(Object.assign(ptr('u1', { course: 'B1', topicId: 5 }),
                { [draftKey('u1', 'B1', 5)]: d({ answers: { 'ex1-0': 'проверка' } }) })) });
    eq('typed-only draft counts as started', t && t.draft, { passed: 0 });
    t = pick({ storage: memory(Object.assign(ptr('u1', { course: 'B1', topicId: 5 }),
                { [draftKey('u1', 'B1', 5)]: d({ answers: { 'ex1-0': '  ' } }) })) });
    eq('empty draft is no draft', t && t.draft, null);
    t = pick({ storage: memory(Object.assign(ptr('u1', { course: 'B1', topicId: 5 }),
                { [draftKey('u2', 'B1', 5)]: d({ checked: { ex1: { passed: true } } }) })) });
    eq('another learner\'s draft is not read', t && t.draft, null);
    t = pick({ storage: memory(Object.assign(ptr('u1', { course: 'B1', topicId: 5 }),
                { [draftKey('u1', 'B1', 5)]: d({ course: 'A1', checked: { ex1: { passed: true } } }) })) });
    eq('a draft for another course is not read', t && t.draft, null);

    /* 8. completedTopicIds reads every shape cabinet.js counts */
    eq('ids: array', M.completedTopicIds({ completedTopics: [1, 3] }), [1, 3]);
    eq('ids: map', M.completedTopicIds({ completedTopics: { 1: true, 2: false, 3: { completed: true } } }), [1, 3]);
    eq('ids: userProgress', M.completedTopicIds({ userProgress: { 4: { completed: true }, 5: {} } }), [4]);
    eq('ids: bare array', M.completedTopicIds([2, 7]), [2, 7]);
    eq('ids: nothing', M.completedTopicIds(null), null);

    /* 9. rendering: text only, honest about where a draft lives */
    const dom = new JSDOM('<!DOCTYPE html><main><h3 id="coursesSection">Mening kurslarim</h3></main>');
    global.document = dom.window.document;
    const before = dom.window.document.getElementById('coursesSection');
    const card = M.renderContinueLearning(before,
        { course: 'B1', topicId: 5, title: '<img src=x onerror=alert(1)>', stage: 'overview', source: 'device', draft: { passed: 2 } },
        { coursePage: '../paid-courses/b1-course.html', progress: { completedTopics: 4, totalTopics: 20 } });
    ok(card && card.nextElementSibling === before, 'the block sits just above «Mening kurslarim»');
    eq('title is text', card.querySelector('.continue-title').textContent, 'B1 · 5-mavzu: <img src=x onerror=alert(1)>');
    eq('no markup injected', card.querySelectorAll('img').length, 0);
    eq('meta says where the draft is', card.querySelector('.continue-meta').textContent,
       'Mashqlar: 2 ta mashq bajarilgan (shu qurilmada saqlangan) · Kurs: 4/20 mavzu');
    eq('button', [card.querySelector('a.btn').textContent, card.querySelector('a.btn').getAttribute('href')],
       ['Davom ettirish', '../paid-courses/b1-course.html?topic=5&start=exercises']);
    M.renderContinueLearning(before, { course: 'B1', topicId: 6, title: '', stage: 'overview', source: 'server', draft: null },
                             { coursePage: 'b1.html' });
    eq('re-render replaces, never duplicates', dom.window.document.querySelectorAll('#continueLearning').length, 1);
    eq('server fallback wording', dom.window.document.querySelector('.continue-meta').textContent, 'Navbatdagi mavzu');
    M.renderContinueLearning(before, null, null);
    eq('no target → no block', dom.window.document.querySelectorAll('#continueLearning').length, 0);

    console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
    failures.forEach((f) => console.log('  ❌ ' + f));
    process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
