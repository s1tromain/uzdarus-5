#!/usr/bin/env node
/**
 * verify_answer_checkmarks.cjs — "✔" is not "✓", and the learner cannot see why.
 *
 * THE INCIDENT. B1 topic 12, exercise 7 of 8 ("Yozma javob"): write "✓" if the
 * sentence is correct, otherwise the corrected word. A learner on a phone typed
 * "✔" from the emoji panel. The panel inserts U+2714 followed by an invisible
 * VARIATION SELECTOR-16 (U+FE0F); the key held a bare U+2714 and the
 * comparison was code unit for code unit. Six "correct" sentences scored 0,
 * the step capped at 4/10, the 80 % gate never opened, and the results screen
 * showed "✔ → ✓" — two characters the learner could not tell apart.
 *
 * What this suite holds the platform to:
 *   1. the normaliser folds what a KEYBOARD adds (selectors, zero-width
 *      characters, smart punctuation, composition) and nothing a LEARNER
 *      chooses — different words stay different;
 *   2. every check mark a phone can type is the answer where — and only where —
 *      the key is a check mark;
 *   3. course-exercise-ui.js's fallback is the same rule as shared-normalizer.js
 *      (the B1 test harness and the B2 pages ran on the fallback);
 *   4. the «✓ Верно» button: on every item of a mark-or-correct exercise and on
 *      no other, one field as the single answer, restorable from a draft;
 *   5. end to end through the real engine and the real B1 data: the incident's
 *      exact input now scores 10/10, "✓" on every sentence still fails, the
 *      review agrees with the grade, and the draft round-trips.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./_b1_page_harness.cjs');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(Object.is(a, b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const cp = (...c) => String.fromCodePoint(...c);
const show = (s) => JSON.stringify(s) + ' [' + [...String(s)].map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).join(' ') + ']';

console.log('\n=== ANSWER CHECK MARKS — one rule, every keyboard ===');

const NORMALIZER_SRC = fs.readFileSync(path.join(H.ROOT, 'shared-normalizer.js'), 'utf8');

/** A page as it really loads: the normaliser first, then the engine. */
function realPage(opts) {
    const ctx = H.makePage(opts || {});
    new Function('window', NORMALIZER_SRC)(ctx.window);
    if (typeof ctx.window.UzNormalize !== 'function') throw new Error('normaliser did not load');
    return ctx;
}
/** The B1 harness as it always ran: the UI module's fallback rule only. */
const fallbackPage = () => H.makePage({});

const real = realPage();
const N = real.window.UzNormalize;
const U = real.window.UzExerciseUI;
const UF = fallbackPage().window.UzExerciseUI;
const B1 = real.window.B1Host;
/* The harness runs modules with window/document/localStorage only; the audio
   branch of renderGroup also reads `location`, as it may in a browser. */
if (typeof globalThis.location === 'undefined') globalThis.location = real.window.location;

/* ------------------------------------------------------------------ data */

const CHECKS = [
    cp(0x2713), cp(0x2714), cp(0x2714, 0xFE0F), cp(0x2714, 0xFE0E), cp(0x2713, 0xFE0F),
    cp(0x2705), cp(0x2705, 0xFE0F), cp(0x2611), cp(0x2611, 0xFE0F), cp(0x221A),
    cp(0x1F5F8), cp(0x1F5F9), ' ' + cp(0x2713) + ' ', cp(0x200B, 0x2713), cp(0x2713, 0x200D),
    cp(0xA0, 0x2713, 0xA0), cp(0xFEFF, 0x2713), cp(0x2713) + '.', '«' + cp(0x2713) + '»',
    cp(0x2714, 0xFE0F, 0x200B), cp(0x2714, 0xFE0F) + '\n'
];
const NOT_CHECKS = [
    cp(0x2713, 0x2713), cp(0x2713) + ' ' + cp(0x2713), cp(0x2717), cp(0x2718), cp(0x274C),
    'x', 'v', '+', '', '   ', cp(0xFE0F), cp(0x200B), cp(0x2713) + ' отправлено', 'отправлено ' + cp(0x2713)
];

const courseData = H.courseData();
const topic = (id) => courseData.topics.find((t) => t.id === id);
const groupOf = (tid, gid) => B1.groupsOf(topic(tid)).find((g) => g.id === gid);
const VERDICT_GROUPS = [[12, 'ex7'], [14, 'ex9'], [20, 'ex7']];
const keysOf = (it) => (Array.isArray(it.answer) ? it.answer : [it.answer]);
const isCheckKey = (it) => keysOf(it).some((a) => N.isCheckmark(a));

/* ---------------------------------------------------- 1. the normaliser */
{
    eq('the normaliser is v2', N.VERSION, 2);
    eq('the canonical mark is U+2713', N.CHECK, cp(0x2713));
    const KEYS = [
        ['✓', '✔', 'верно', 'нет ошибки', 'правильно', 'ok'],
        ['Верно', '✓', '✔', 'Correct', 'Rost', "To'g'ri"],
        ['✓'], ['✔']
    ];
    for (const key of KEYS) for (const v of CHECKS) {
        ok(N.matchAny(v, key), `${show(v)} must match ${JSON.stringify(key)}`);
    }
    for (const v of CHECKS) ok(N.isCheckmark(v), `${show(v)} is a check mark`);
    for (const v of NOT_CHECKS) {
        ok(!N.matchAny(v, KEYS[0]), `${show(v)} must NOT match a check-mark key`);
        ok(!N.isCheckmark(v), `${show(v)} is not a single check mark`);
    }
    /* the rule cannot leak: a check mark is plain text where the key is not one */
    for (const v of CHECKS) {
        ok(!N.matchAny(v, ['продаются']), `${show(v)} must not answer a word`);
        ok(!N.matchAny(v, ['верно']), `${show(v)} must not answer "верно" outside a check-mark key`);
        ok(!N.matchAny(v, ['']), `${show(v)} must not answer an empty key`);
    }
    ok(!N.matchAny('', ['']), 'a blank answer never matches, even a blank key');
    ok(!N.matchAny(cp(0xFE0F, 0x200B), ['✓']), 'invisible characters alone are a blank answer');

    const SAME = [
        ['Продаются', 'продаются'], ['продаются.', 'продаются'], ['  продаются  ', 'продаются'],
        ['про' + cp(0x200B) + 'даются', 'продаются'], ['продаются' + cp(0xA0), 'продаются'],
        ['Отправле' + cp(0x301) + 'но', 'отправлено'], ['ёлка', 'елка'], ['ЁЛКА', 'елка'],
        ['мои' + cp(0x306), 'мой'], ['To' + cp(0x2019) + 'g' + cp(0x2019) + 'ri', "To'g'ri"],
        ['Tog' + cp(0x2018) + 'ri', "Tog'ri"], ['To' + cp(0x2BB) + 'g' + cp(0x2BC) + 'ri', "To'g'ri"],
        [cp(0x201C) + 'Верно' + cp(0x201D), 'Верно'], ['Мы будем  работать вместе!', 'Мы будем работать вместе'],
        [cp(0xFF2F, 0xFF2B), 'ok'], ['Я ' + cp(0x2014) + ' был', 'я был'], ['Я ' + cp(0x2012) + ' был', 'я был'],
        ['Я ' + cp(0x2212) + ' был', 'я был'], ['Онлайн' + cp(0x2011) + 'курс', 'онлайн-курс'],
        ['отправлено' + cp(0x2026), 'отправлено']
    ];
    for (const [a, b] of SAME) ok(N.matches(a, b), `${show(a)} must equal ${JSON.stringify(b)}`);
    const DIFFERENT = [
        ['отправлено', 'отправлен'], ['был', 'была'], ['продаются', 'продается'], ['мой', 'мои'],
        ['используются', 'используется'], ['ok', 'ок'], ['Мы будем работаем вместе', 'Мы будем работать вместе']
    ];
    for (const [a, b] of DIFFERENT) ok(!N.matches(a, b), `${JSON.stringify(a)} must stay different from ${JSON.stringify(b)}`);
}

/* ------------------------------------- 2. the fallback is the same rule */
{
    const corpus = [].concat(CHECKS, NOT_CHECKS, ['Верно', "To'g'ri", 'Мы будем работать вместе']);
    courseData.topics.forEach((t) => B1.groupsOf(t).forEach((g) => (g.items || []).forEach((it) => {
        keysOf(it).forEach((a) => corpus.push(String(a == null ? '' : a)));
    })));
    let diverged = 0;
    for (const s of corpus) if (UF.norm(s) !== U.norm(s) || U.norm(s) !== N(s)) { diverged++; if (diverged < 4) ok(false, 'norm diverges on ' + show(s)); }
    eq(`fallback norm() == shared normaliser over ${corpus.length} strings`, diverged, 0);
    const item = { answer: ['✓', '✔', 'верно'] }, word = { answer: ['продаются'] };
    for (const v of CHECKS.concat(NOT_CHECKS)) {
        eq('fallback matchItem agrees on ' + show(v) + ' (check key)', UF.matchItem(item, v), U.matchItem(item, v));
        eq('fallback matchItem agrees on ' + show(v) + ' (word key)', UF.matchItem(word, v), U.matchItem(word, v));
        eq('fallback isCheckmark agrees on ' + show(v), UF.isCheckmark(v), U.isCheckmark(v));
    }
}

/* ------------------------------------------ 3. the real B1 material */
{
    const found = [];
    courseData.topics.forEach((t) => B1.groupsOf(t).forEach((g) => {
        if (U.isVerdictGroup(g)) found.push(t.id + ':' + g.id);
        eq(`fallback detects ${t.id}:${g.id} the same way`, UF.isVerdictGroup(g), U.isVerdictGroup(g));
    }));
    eq('exactly the three mark-or-correct exercises get the button', found.join(','), '12:ex7,14:ex9,20:ex7');
    for (const [tid, gid] of VERDICT_GROUPS) {
        const g = groupOf(tid, gid);
        const correctOnes = g.items.filter(isCheckKey);
        const wrongOnes = g.items.filter((it) => !isCheckKey(it));
        ok(correctOnes.length > 0 && wrongOnes.length > 0, `B1 ${tid}:${gid} has both kinds of sentence`);
        for (const it of correctOnes) for (const v of CHECKS) {
            ok(U.matchItem(it, v, g), `B1 ${tid}:${gid} "${it.q}" accepts ${show(v)}`);
        }
        for (const it of wrongOnes) {
            ok(!U.matchItem(it, '✓', g), `B1 ${tid}:${gid} "${it.q}" is not correct — ✓ must fail`);
            ok(!U.matchItem(it, cp(0x2714, 0xFE0F), g), `B1 ${tid}:${gid} "${it.q}" — ✔️ must fail`);
            ok(U.matchItem(it, keysOf(it)[0], g), `B1 ${tid}:${gid} "${it.q}" accepts its correction`);
        }
    }
    /* regression guard: every non-open B1 item still accepts every one of its keys */
    let broken = 0, checked = 0;
    courseData.topics.forEach((t) => B1.groupsOf(t).forEach((g) => (g.items || []).forEach((it) => {
        if (B1.isOpen(it)) return;
        keysOf(it).forEach((a) => { if (String(a).trim() === '') return; checked++; if (!U.matchItem(it, a, g)) { broken++; ok(false, `${t.id}:${g.id} rejects its own key ${show(a)}`); } });
    })));
    eq(`all ${checked} B1 answer keys typed exactly are still accepted`, broken, 0);
}

/* ------------------------------------------- 4. the «✓ Верно» button */
const KEY = (g, i) => g.id + '-' + i;
function stage(g) {
    const doc = real.window.document;
    const root = doc.createElement('div');
    root.innerHTML = U.renderGroup(g);
    doc.body.appendChild(root);
    U.bindGroup(root, g);
    const input = (i) => root.querySelector(`[data-b2h-input="${KEY(g, i)}"]`);
    const btn = (i) => root.querySelector(`[data-b2h-verdict="${KEY(g, i)}"]`);
    const type = (i, v) => { input(i).value = v; input(i).dispatchEvent(new real.window.Event('input', { bubbles: true })); };
    return { root, input, btn, type, pressed: (i) => btn(i).getAttribute('aria-pressed') };
}
{
    const g = groupOf(12, 'ex7');
    const s = stage(g);
    eq('a button on EVERY item, the wrong sentences included', s.root.querySelectorAll('.b2h-verdict-btn').length, g.items.length);
    eq('the instruction for the button is shown once', s.root.querySelectorAll('.b2h-verdict-tip').length, 1);
    ok(/Верно/.test(s.btn(0).textContent) && /✓/.test(s.btn(0).textContent), 'the button reads «✓ Верно»');
    eq('it is a real button, not a submit', s.btn(0).getAttribute('type'), 'button');
    eq('it starts unpressed', s.pressed(0), 'false');

    s.btn(0).click();
    eq('pressing writes the canonical mark', s.input(0).value, '✓');
    eq('pressed state is announced', s.pressed(0), 'true');
    ok(s.input(0).classList.contains('is-verdict'), 'the field shows the mark as the answer');
    ok(s.root.querySelector(`[data-b2h-item="${KEY(g, 0)}"]`).classList.contains('is-filled'), 'the card counts as answered');
    eq('readAnswer reads the mark', U.readAnswer(s.root, KEY(g, 0), g), '✓');
    ok(U.matchItem(g.items[0], U.readAnswer(s.root, KEY(g, 0), g), g), 'and it is graded correct');

    s.type(1, 'продаются');
    eq('a typed correction leaves the button off', s.pressed(1), 'false');
    s.btn(1).click();
    eq('pressing over a correction replaces it — one answer, never both', s.input(1).value, '✓');
    s.btn(1).click();
    eq('pressing again restores the correction', s.input(1).value, 'продаются');
    eq('…and releases the button', s.pressed(1), 'false');
    s.btn(1).click(); s.type(1, '✓ продаются');
    eq('typing over the mark releases the button', s.pressed(1), 'false');
    s.type(1, ''); s.btn(1).click(); s.btn(1).click();
    eq('nothing set aside survives typing', s.input(1).value, '');

    s.type(2, cp(0x2714, 0xFE0F));
    eq('a check mark typed on the keyboard presses the button too', s.pressed(2), 'true');
    ok(U.matchItem(g.items[2], s.input(2).value, g), 'and is graded correct');
    s.btn(2).click();
    eq('pressing a typed mark clears it', s.input(2).value, '');

    U.writeAnswer(s.root, KEY(g, 4), '✓', g);
    eq('a restored draft presses the button', s.pressed(4), 'true');
    U.writeAnswer(s.root, KEY(g, 4), 'загружен', g);
    eq('a restored correction does not', s.pressed(4), 'false');
    s.btn(4).click(); s.btn(4).click();
    eq('press + release returns the field to what it held', s.input(4).value, 'загружен');
    s.type(5, 'abc'); s.btn(5).click();
    U.writeAnswer(s.root, KEY(g, 5), '✓', g);
    s.btn(5).click();
    eq('a draft restore drops anything set aside before it', s.input(5).value, '');

    s.btn(1).click();
    ok(!U.matchItem(g.items[1], s.input(1).value, g), 'the button on a WRONG sentence is graded wrong');
}
{
    /* every other exercise renders exactly as before: no button, no tip */
    let leaked = 0, groups = 0;
    courseData.topics.forEach((t) => B1.groupsOf(t).forEach((g) => {
        if (VERDICT_GROUPS.some(([tid, gid]) => tid === t.id && gid === g.id)) return;
        groups++;
        if (/b2h-verdict/.test(U.renderGroup(g))) { leaked++; ok(false, `${t.id}:${g.id} grew a verdict button`); }
    }));
    eq(`none of the other ${groups} B1 exercises shows the button`, leaked, 0);
    const choice = { id: 'c', type: 'choice', items: [{ q: 'Верно?', options: ['✓', '✗'], answer: '✓' }] };
    ok(!U.isVerdictGroup(choice), 'a choice exercise with a ✓ option is not a mark-or-correct exercise');
    const off = { id: 'o', type: 'input', verdict: false, items: [{ q: 'x', answer: ['✓'] }] };
    ok(!U.isVerdictGroup(off), '`verdict: false` switches the button off');
}

/* ------------------------------------- 5. end to end, through the engine */
function memStore() {
    const m = new Map();
    return { m, get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => { m.set(k, v); return true; }, remove: (k) => { m.delete(k); } };
}
function runStep(store, answerFor) {
    const ctx = realPage();
    const w = ctx.window;
    const g = groupOf(12, 'ex7');
    const mountEl = w.document.createElement('div');
    w.document.body.appendChild(mountEl);
    const session = w.B1Host.mountPractice({
        topic: { id: 12, topic12Exercises: { exercises: [g] } }, mountEl, uid: 'u-1', draftStore: store
    });
    mountEl.querySelector('.uz-practice-btn').click();
    const cont = Array.from(w.document.querySelectorAll('.uz-ask .uz-btn')).find((b) => /Davom/.test(b.textContent));
    if (cont) cont.click();
    const body = () => w.document.querySelector('.uz-body');
    const sel = (s) => body().querySelector(s);
    if (answerFor) g.items.forEach((it, i) => {
        const a = answerFor(it, i);
        if (a === 'BUTTON') { sel(`[data-b2h-verdict="${KEY(g, i)}"]`).click(); return; }
        const inp = sel(`[data-b2h-input="${KEY(g, i)}"]`);
        inp.value = a; inp.dispatchEvent(new w.Event('input', { bubbles: true }));
    });
    return { w, g, session, body, sel, foot: () => w.document.querySelector('.uz-foot'),
        check: () => w.document.querySelector('.uz-foot [data-uz-act="check"]').click() };
}
{
    /* the incident, exactly: "✔️" on every correct sentence, corrections typed */
    const r = runStep(memStore(), (it) => (isCheckKey(it) ? cp(0x2714, 0xFE0F) : keysOf(it)[0]));
    r.check();
    const v = r.w.document.querySelector('.uz-verdict');
    ok(v && /10 \/ 10/.test(v.textContent), 'the incident input now scores 10 / 10 (was 4 / 10)');
    ok(v && v.classList.contains('ok') && !v.classList.contains('uz-locked'), 'and passes the 80 % gate');
    ok(/Пройдено: 1 \/ 1/.test(r.foot().textContent), 'the footer says what its counter counts');
    ok(/Saqlandi \(shu qurilmada\)/.test(r.foot().textContent), 'the save status names the device, not an account');
}
{
    /* every way a phone can say "correct", mixed with the button */
    const ways = ['BUTTON', cp(0x2705), ' ' + cp(0x2611, 0xFE0F) + ' ', cp(0x221A), '«' + cp(0x2713) + '»', cp(0x2714, 0xFE0E)];
    let n = 0;
    const r = runStep(memStore(), (it) => (isCheckKey(it) ? ways[n++ % ways.length] : keysOf(it)[0]));
    r.check();
    ok(/10 \/ 10/.test(r.w.document.querySelector('.uz-verdict').textContent), 'button + ✅ + ☑️ + √ + «✓» + ✔︎ all score');
}
{
    /* "✓" on every sentence is still wrong where it is wrong */
    const r = runStep(memStore(), () => 'BUTTON');
    r.check();
    const v = r.w.document.querySelector('.uz-verdict');
    ok(v && /6 \/ 10/.test(v.textContent), '✓ on all ten scores exactly the six correct sentences');
    ok(v && v.classList.contains('uz-locked'), '…which stays below the gate');
}
{
    /* one mistake: the results line names it plainly */
    const r = runStep(memStore(), (it, i) => (i === 1 ? 'BUTTON' : (isCheckKey(it) ? 'BUTTON' : keysOf(it)[0])));
    r.check();
    const v = r.w.document.querySelector('.uz-verdict');
    ok(v && /9 \/ 10/.test(v.textContent), 'one wrong verdict scores 9 / 10');
    ok(v && /№2: ✓ → продаются/.test(v.textContent.replace(/\s+/g, ' ')), 'and the line shows "№2: ✓ → продаются"');
}
{
    /* the draft round-trip: the answer is saved, restored, and the button with it */
    const store = memStore();
    const r1 = runStep(store, (it, i) => (i === 0 ? 'BUTTON' : (i === 2 ? cp(0x2714, 0xFE0F) : (i === 1 ? 'продаются' : ''))));
    r1.session.close();
    const raw = [...store.m.values()][0];
    const saved = raw && JSON.parse(raw);
    ok(saved && saved.course === 'B1' && saved.topicId === 12, 'the draft is scoped to B1 topic 12');
    eq('the button answer is in the draft', saved && saved.answers['ex7-0'], '✓');
    eq('the typed mark is in the draft verbatim', saved && saved.answers['ex7-2'], cp(0x2714, 0xFE0F));
    ok(/вы на упражнении 1/.test(r1.w.document.querySelector('.uz-practice-meta').textContent), 'closing refreshes the practice card');
    const r2 = runStep(store, null);
    eq('restored: the button answer', r2.sel('[data-b2h-input="ex7-0"]').value, '✓');
    eq('restored: the button is pressed', r2.sel('[data-b2h-verdict="ex7-0"]').getAttribute('aria-pressed'), 'true');
    eq('restored: the typed mark presses its button', r2.sel('[data-b2h-verdict="ex7-2"]').getAttribute('aria-pressed'), 'true');
    eq('restored: the correction', r2.sel('[data-b2h-input="ex7-1"]').value, 'продаются');
    eq('restored: a correction leaves its button off', r2.sel('[data-b2h-verdict="ex7-1"]').getAttribute('aria-pressed'), 'false');
}
{
    /* a browser that refuses the write is told so, never "saved" */
    const refusing = memStore();
    refusing.set = () => { throw new Error('QuotaExceededError'); };
    const r = runStep(refusing, () => 'BUTTON');
    r.check();
    ok(/Saqlashda xatolik/.test(r.foot().textContent), 'a refused write shows «Saqlashda xatolik»');
    ok(!/Saqlandi/.test(r.foot().textContent), '…and never «Saqlandi»');
}
{
    /* the review agrees with the grade */
    const g = groupOf(12, 'ex7');
    const answers = {}, checked = { ex7: { correct: 10, total: 10, passed: true } };
    g.items.forEach((it, i) => { answers[KEY(g, i)] = isCheckKey(it) ? cp(0x2714, 0xFE0F) : keysOf(it)[0]; });
    const snap = B1.buildSnapshot(12, [g], { answers, checked });
    const review = B1.buildReview(snap, [g]);
    const items = review.groups[0].items;
    eq('the review marks every graded-correct answer correct', items.filter((x) => x.correct === true).length, 10);
}

console.log(`\n${fail ? '❌' : '✅'} ANSWER CHECK MARKS: ${pass}/${pass + fail} passed`);
if (fail) { failures.slice(0, 40).forEach((f) => console.log('  - ' + f)); process.exit(1); }
