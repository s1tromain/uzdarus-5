#!/usr/bin/env node
/**
 * verify_translate_guard.cjs — the Russian being taught is off-limits to the
 * browser's page translation, in every course, and nothing else is.
 *
 * THE INCIDENT. B1, lesson 1, exercise 1, on a phone that translates Uzbek pages
 * into Russian by itself. Question 9 offered "pokupala" / "kupila" instead of
 * «покупала» / «купила»; question 10 offered «Пирс» instead of «искал». The data
 * and the rendering were right: the translator had taken Russian for Uzbek.
 *
 * What this suite holds the platform to:
 *   1. every learning page loads translate-guard.js in time, and none of them
 *      switches translation off for the whole page;
 *   2. B1 lesson 1, questions 9 and 10: the exact words, the exact answers, and
 *      the marks, in the paid course and in the demo;
 *   3. every exercise of A1, A2, B1 and B2 is off-limits by its own markup —
 *      before, and without, the guard;
 *   4. exam questions and flashcards are off-limits by their own markup;
 *   5. all 64 grammar topics: no Russian exposed, plain Uzbek still translatable;
 *   6. the guard's rules, one by one — and that it only ever sets attributes;
 *   7. a sentence built from word cards is read from the data, not from the
 *      text on the cards, which a translator may have rewritten;
 *   8. no Russian word is typed with Latin letters in the material itself.
 *
 * "Off-limits" here means the attribute translate="no" on the nearest marked
 * ancestor. The class "notranslate" is not accepted as proof: Yandex Browser,
 * where the incident happened, ignores it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { materialOf } = require('./_grammar_material.cjs');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(Object.is(a, b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const tick = () => new Promise((r) => setTimeout(r, 0));

console.log('\n=== TRANSLATE GUARD — Russian is off-limits to page translation ===');

const LEVELS = ['a1', 'a2', 'b1', 'b2'];
const RUSSIAN = /[\u0400-\u04FF]/, LATIN = /[A-Za-z]/;

/** A window that runs the shipped files as a browser would. */
function page(body, files) {
    const quiet = new VirtualConsole();
    const dom = new JSDOM(`<!DOCTYPE html><html lang="uz"><head></head><body>${body || ''}</body></html>`,
        { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://course.test/', virtualConsole: quiet });
    (files || []).forEach((f) => dom.window.eval(read(f)));
    return dom.window;
}
const ENGINE = ['shared-normalizer.js', 'sentence-builder.js', 'course-exercise-ui.js', 'a1-host.js', 'b1-host.js'];
const GUARD = 'translate-guard.js';

const offLimits = (el) => { const m = el.closest('[translate]'); return !!m && m.getAttribute('translate') === 'no'; };

/** Every piece of text under `root`, with whether a translator may rewrite it. */
function texts(root) {
    const out = [];
    const w = root.ownerDocument.createTreeWalker(root, 4);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
        const t = n.nodeValue.trim();
        if (t && !/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName)) out.push({ t, el: n.parentElement, kept: offLimits(n.parentElement) });
    }
    return out;
}
const exposed = (root) => texts(root).filter((x) => RUSSIAN.test(x.t) && !x.kept).map((x) => x.t.slice(0, 50));

/** A page's own data literal, evaluated on its own. */
function literal(src, name) {
    const at = src.search(new RegExp('(?:const|let|var)\\s+' + name + '\\s*=\\s*\\{'));
    if (at < 0) return null;
    const from = src.indexOf('{', at);
    for (let k = from, depth = 0; k < src.length; k++) {
        if (src[k] === '{') depth++;
        else if (src[k] === '}' && --depth === 0) {
            return vm.runInNewContext('(' + src.slice(from, k + 1) + ')',
                { generateLockedTopics: () => [], icons: {}, lockedTopicNames: [] });
        }
    }
    return null;
}
const payloadOf = (t) => { const k = Object.keys(t).find((x) => /^topic\d+Exercises$/.test(x)); return k ? t[k].exercises || [] : []; };

/* ------------------------------------------------------- 1. the 23 pages */

const DEMO_PAGES = fs.readdirSync(ROOT).filter((f) => /-demo.*\.html$/.test(f));
const PAID_PAGES = fs.readdirSync(path.join(ROOT, 'paid-courses')).filter((f) => /\.html$/.test(f)).map((f) => 'paid-courses/' + f);
{
    eq('nine demo learning pages', DEMO_PAGES.length, 9);
    eq('fourteen paid learning pages', PAID_PAGES.length, 14);
    for (const p of DEMO_PAGES.concat(PAID_PAGES)) {
        const html = read(p).replace(/<!--[\s\S]*?-->/g, '');
        const src = (p.startsWith('paid-courses/') ? '../' : '') + GUARD;
        const tags = html.match(/<script[^>]*translate-guard\.js[^>]*>/g) || [];
        eq(`${p}: loads the guard once, plainly (no defer, async or module)`, tags.join(), `<script src="${src}">`);
        const before = (html.slice(0, html.indexOf(tags[0])).match(/<script[^>]*>/g) || []).map((s) => s.replace(/.*src="(?:\.\.\/)?([^"]*)".*/, '$1'));
        eq(`${p}: only the maintenance gate runs earlier`, before.join(), 'maintenance-gate.js');
        ok(html.indexOf(tags[0]) < html.indexOf('</head>'), `${p}: the guard is in <head>`);
        const root = (html.match(/<html[^>]*>/) || [''])[0] + (html.match(/<body[^>]*>/) || [''])[0];
        ok(/<html lang="uz">/.test(root), `${p}: the page still says it is Uzbek`);
        ok(!/translate/.test(root) && !/<meta[^>]*(notranslate|name="google")/i.test(html), `${p}: the page as a whole stays translatable`);
    }
}

/* --------------------------------------- 2–3. the exercises, every course */

const COURSE = {};
for (const l of LEVELS) {
    COURSE[l + '/paid'] = literal(read(`paid-courses/${l}-course.html`), 'courseData');
    COURSE[l + '/demo'] = literal(read(`${l}-demo.html`), 'courseData');
}
const b2 = page('', ['b2-lesson-data.js']).B2_LESSON_DATA;

const plain = page('', ENGINE);                         /* no guard: the markup on its own */
const guarded = page('', [GUARD].concat(ENGINE));       /* the guard first, as the pages load it */

/** Every exercise the shared engine draws, and how many there are at least.
 *  B2's course and demo draw from the same lesson file. */
const SURFACES = [
    ['A1 course', 68, COURSE['a1/paid'].topics.flatMap((t) => plain.A1Host.groupsOf(t))],
    ['A2 course', 180, COURSE['a2/paid'].topics.flatMap(payloadOf)],
    ['A2 demo', 30, COURSE['a2/demo'].topics.flatMap(payloadOf)],
    ['B1 course', 150, COURSE['b1/paid'].topics.flatMap((t) => plain.B1Host.groupsOf(t))],
    ['B2 course and demo', 170, b2.topics.flatMap((t) => t.exercises || [])]
];

/** The B1 demo draws its exercises with functions of its own. */
const b1demo = (() => {
    const src = read('b1-demo.html');
    const lift = (name) => {
        const i = src.search(new RegExp('function ' + name + '\\('));
        for (let k = src.indexOf('{', i), d = 0; k < src.length; k++) {
            if (src[k] === '{') d++;
            else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1);
        }
        throw new Error('missing ' + name);
    };
    const w = page('');
    w.eval(['t1EscHtml', 't1EscAttr', 't1RenderQ', 't1Lang', 'renderT1Group'].map(lift).join('\n') + '\nwindow.renderT1Group = renderT1Group;');
    return w;
})();

const QUESTIONS = [
    { n: 9, i: 8, q: 'Вчера мама ___ хлеб.', options: ['покупала', 'купила'], answer: 'купила' },
    { n: 10, i: 9, q: 'Я долго ___ эту информацию.', options: ['искал', 'нашёл'], answer: 'искал' }
];
function verifyQuestions(where, w, html, group, itemSel, textSel, optSel) {
    const host = w.document.createElement('div');
    host.innerHTML = html;
    for (const Q of QUESTIONS) {
        const tag = `${where}, question ${Q.n}`;
        const it = group.items[Q.i], el = host.querySelectorAll(itemSel)[Q.i];
        eq(`${tag}: the sentence`, it.q, Q.q);
        eq(`${tag}: the options`, it.options.join(' / '), Q.options.join(' / '));
        eq(`${tag}: the answer key`, it.answer, Q.answer);
        ok(it.options.every((o) => /^[\u0400-\u04FF]+$/.test(o)), `${tag}: the options are pure Cyrillic`);
        const text = el.querySelector(textSel), opts = Array.from(el.querySelectorAll(optSel));
        eq(`${tag}: the sentence on screen`, text.textContent.replace(/_+/, '___'), Q.q);
        eq(`${tag}: the options on screen`, opts.map((o) => o.textContent).join(' / '), Q.options.join(' / '));
        eq(`${tag}: the options as graded`, opts.map((o) => o.getAttribute('data-value')).join(' / '), Q.options.join(' / '));
        eq(`${tag}: translate="no" on the question`, el.getAttribute('translate'), 'no');
        ok(el.classList.contains('notranslate'), `${tag}: and the older class for Google`);
        eq(`${tag}: nothing in it is exposed`, exposed(el).join(' | '), '');
        ok(text.closest('[lang]').lang === 'ru' && opts.every((o) => (o.matches('[lang="ru"]') || !!o.querySelector('[lang="ru"]'))), `${tag}: named as Russian`);
    }
}
{
    const paid = plain.B1Host.groupsOf(COURSE['b1/paid'].topics[0])[0];
    verifyQuestions('B1 course', plain, plain.UzExerciseUI.renderGroup(paid), paid, '.b2h-item', '.b2h-text', '.b2h-opt');
    const demo = payloadOf(COURSE['b1/demo'].topics[0])[0];
    verifyQuestions('B1 demo', b1demo, b1demo.renderT1Group(demo), demo, '.t1-item', '.t1-q-text', '.t1-opt');
}

async function verifyExercises() {
    for (const [where, least, groups] of SURFACES) {
        let items = 0, loose = [], wrong = 0, after = [], uzbek = 0, uzbekKept = 0;
        for (const g of groups) {
            const host = plain.document.createElement('div');
            host.innerHTML = plain.UzExerciseUI.renderGroup(g);
            host.querySelectorAll('.b2h-item').forEach((el) => { items++; if (el.getAttribute('translate') !== 'no') wrong++; loose = loose.concat(exposed(el)); });
            host.querySelectorAll('.b2h-passage').forEach((el) => { loose = loose.concat(exposed(el)); });

            const live = guarded.document.createElement('div');
            live.innerHTML = guarded.UzExerciseUI.renderGroup(g);
            guarded.document.body.appendChild(live);
            await tick();
            after = after.concat(exposed(live));
            live.querySelectorAll('.b2h-howto > *').forEach((line) => {
                if (RUSSIAN.test(line.textContent)) return;
                uzbek++; if (offLimits(line)) uzbekKept++;
            });
            live.remove();
        }
        ok(groups.length >= least && items >= least * 5, `${where}: all of it was drawn (${groups.length} exercises, ${items} questions)`);
        eq(`${where}: every question is off-limits by its own markup`, wrong, 0);
        eq(`${where}: no Russian word in a question is exposed`, [...new Set(loose)].slice(0, 5).join(' | '), '');
        eq(`${where}: with the guard, none in the headings either`, [...new Set(after)].slice(0, 5).join(' | '), '');
        ok(uzbek > 20 && uzbekKept === 0, `${where}: the ${uzbek} Uzbek instructions stay translatable (${uzbekKept} blocked)`);
        console.log(`  ${where}: ${groups.length} exercises, ${items} questions, ${uzbek} Uzbek instruction lines`);
    }
    let rows = 0, bad = [];
    for (const g of COURSE['b1/demo'].topics.flatMap(payloadOf)) {
        const host = b1demo.document.createElement('div');
        host.innerHTML = b1demo.renderT1Group(g);
        host.querySelectorAll('.t1-item').forEach((el) => { rows++; bad = bad.concat(exposed(el)); });
    }
    ok(rows > 100, `B1 demo: its exercises were drawn (${rows} questions)`);
    eq('B1 demo: no Russian word in a question is exposed', bad.slice(0, 5).join(' | '), '');
}

/* --------------------------------------------- 4. exams and flashcards */
{
    for (const l of LEVELS) {
        const src = read(`paid-courses/${l}-final-exam.html`);
        const made = (cls) => (src.match(new RegExp(`<div class="${cls}[ "][^>]*>`, 'g')) || []).concat(src.match(new RegExp(`'<div class="${cls}[ "][^']*'`, 'g')) || []);
        for (const cls of ['exam-q-row', 'exam-detail-item'].concat(l === 'a1' ? [] : ['exam-passage'])) {
            const t = made(cls);
            ok(t.length > 0 && t.every((x) => / translate="no"/.test(x) && /notranslate/.test(x)), `${l} exam: .${cls} is off-limits (${t.length} template)`);
        }
        for (const p of [`${l}-demo-vocabulary.html`, `paid-courses/${l}-vocabulary.html`]) {
            const w = page(read(p).match(/<div class="flashcard[ "][\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<\/div>/)[0]);
            const card = w.document.getElementById('flashcard');
            eq(`${p}: the whole flashcard is off-limits`, card.getAttribute('translate'), 'no');
            ok(offLimits(w.document.getElementById('wordUzbek')) && offLimits(w.document.getElementById('wordRussian')), `${p}: both sides of it`);
            eq(`${p}: the Russian side is named as Russian`, w.document.getElementById('wordRussian').lang, 'ru');
            ok(card.classList.contains('flashcard') && card.getAttribute('onclick') === 'flipCard()', `${p}: the card still flips`);
        }
    }
}

/* ------------------------------------------------- 5. the grammar, 64 topics */
async function verifyGrammar() {
    const w = page('<main id="host"></main>', [GUARD, 'grammar-reader.js']);
    const host = w.document.getElementById('host');
    let topics = 0, russian = 0, uzbek = 0, blocked = [];
    for (const [c, n] of [['A1', 12], ['A2', 16], ['B1', 20], ['B2', 16]]) {
        let loose = [];
        for (let id = 1; id <= n; id++) {
            w.UzGrammarReader.render(host, materialOf(c, id), { course: c, topic: id });
            await tick();
            topics++;
            loose = loose.concat(exposed(host));
            russian += texts(host).filter((x) => RUSSIAN.test(x.t)).length;
            /* a paragraph or a heading with no Russian in it must stay free,
               unless it is the gloss of a Russian example beside it */
            host.querySelectorAll('p, h1, h2, h3, h4, li').forEach((e) => {
                if (RUSSIAN.test(e.textContent) || !LATIN.test(e.textContent) || e.closest('tr, .t1g-ex, .t1g-use, .b2g-ex, .b2g-list-item')) return;
                uzbek++; if (offLimits(e)) blocked.push(e.textContent.trim().slice(0, 50));
            });
        }
        eq(`${c} grammar: no Russian is exposed`, [...new Set(loose)].slice(0, 5).join(' | '), '');
    }
    eq('all 64 grammar topics were drawn', topics, 64);
    ok(russian > 5000, `the grammar does teach in Russian (${russian} fragments)`);
    ok(uzbek > 300, `and explains in Uzbek (${uzbek} plain Uzbek paragraphs)`);
    eq('no plain Uzbek paragraph is blocked', blocked.slice(0, 5).join(' | '), '');
}

/* ------------------------------------------------------ 6. the guard's rules */
async function verifyRules() {
    const w = page('', [GUARD]);
    const d = w.document, body = d.body;
    const put = async (html) => { body.innerHTML = html; await tick(); return body; };
    const no = (sel) => offLimits(body.querySelector(sel));

    await put('<button id="a">Boshlash</button><p id="b">Mashqni bajaring.</p><h2 id="c">Ko‘rsatma</h2>');
    ok(!no('#a') && !no('#b') && !no('#c') && !body.querySelector('[translate],[data-uz-keep],[lang]'), 'Uzbek text is left alone');
    await put('<p id="a">Вчера мама купила хлеб.</p>');
    ok(no('#a') && body.querySelector('#a').lang === 'ru' && body.querySelector('#a').classList.contains('notranslate'), 'a Russian sentence is kept and named');
    await put('<p id="a">Bu yerda <b id="b">купила</b> natijani bildiradi.</p>');
    eq('a mixed sentence is kept as one phrase', body.querySelector('#a').getAttribute('translate') + '/' + body.querySelector('#b').hasAttribute('translate'), 'no/false');
    ok(!body.querySelector('#a').hasAttribute('lang') && body.querySelector('#b').lang === 'ru', 'only the Russian word in it is named as Russian');
    await put('<table><tr id="r"><td>купить</td><td id="g">sotib olmoq</td></tr><tr id="s"><td>Fe’l</td></tr></table>');
    ok(no('#g') && !no('#s'), 'a gloss stays with its example, the next row does not');
    await put('<section id="s"><h3 id="h">Mavzu</h3><p id="p">Я читал.</p><p id="u">Tushuntirish</p></section>');
    ok(no('#p') && !no('#h') && !no('#u') && !no('#s'), 'one Russian paragraph does not block its section');
    await put('<div class="quiz-question"><p id="u">Tarjima qiling: kitob</p><div id="o">книга</div></div>');
    ok(no('#u') && no('#o'), 'a task is kept whole, its Uzbek half too');
    await put('<p id="c">Сифатнинг қиёсий шакли</p>');
    ok(no('#c') && !body.querySelector('#c').hasAttribute('lang'), 'Uzbek in Cyrillic is kept but never called Russian');
    await put('<input id="i" placeholder="Где / Куда"><input id="j" placeholder="Javobingiz"><img id="k" alt="Кот"><button id="x" aria-label="Закрыть">×</button>');
    ok(no('#i') && !no('#j') && no('#k') && no('#x'), 'Russian placeholders and labels are kept');
    await put('<div translate="no" id="o"><p id="y" translate="yes">Davom etish</p><p id="z">слово</p></div>');
    ok(body.querySelector('#y').getAttribute('translate') === 'yes' && !body.querySelector('#z').hasAttribute('data-uz-keep'), 'marks written by the page itself are respected');

    /* the page goes on living */
    await put('<p id="a">Savol</p><p id="b">Я читал.</p><p id="c">Bu <b id="e">слово</b></p>');
    body.querySelector('#a').textContent = 'Он писал.';
    body.querySelector('#b').textContent = 'Javobingiz qabul qilindi';
    body.querySelector('#e').firstChild.nodeValue = 'gap';
    await tick();
    ok(no('#a') && body.querySelector('#a').lang === 'ru', 'text that becomes Russian becomes kept');
    ok(!no('#b') && !body.querySelector('#b').hasAttribute('lang') && !body.querySelector('#b').classList.contains('notranslate'), 'text that becomes Uzbek becomes translatable again');
    ok(!no('#c') && !no('#e'), 'and so does a phrase whose Russian word is gone');
    await put('<p id="p"><b id="b">купить</b></p>');
    body.querySelector('#p').appendChild(d.createTextNode(' — sotib olmoq'));
    await tick();
    eq('a phrase that arrives in pieces ends up as one', body.querySelector('#p').getAttribute('translate') + '/' + body.querySelector('#b').hasAttribute('translate'), 'no/false');

    /* a translator at work */
    await put('<p id="a">Davom etish</p><p id="b">Davom etish</p>');
    body.querySelector('#a').innerHTML = '<font><font>Продолжить</font></font>';
    body.querySelector('#b').innerHTML = '<ya-tr-span data-translated="true">Продолжить</ya-tr-span>';
    await tick();
    ok(!no('#a') && !no('#b') && !body.querySelector('[lang]'), 'a translation is not taken for the page’s own Russian');

    /* attributes, and nothing but attributes */
    const sample = materialOf('B1', 3).body + '<div class="quiz-question">Вопрос <b>savol</b><input placeholder="слово"></div>';
    const bare = (root) => { const c = root.cloneNode(true); c.querySelectorAll('*').forEach((e) => [...e.attributes].forEach((a) => e.removeAttribute(a.name))); return c.innerHTML; };
    const untouched = page(sample);
    await put(sample);
    ok(body.querySelectorAll('[data-uz-keep]').length > 10, 'the sample was marked');
    eq('no text changed, no node added or moved', bare(body) === bare(untouched.document.body), true);
    ok(!d.documentElement.hasAttribute('translate') && !body.hasAttribute('translate') && !d.head.hasAttribute('translate'), 'the page itself is never marked');
    eq('nothing is stored on the device', w.localStorage.length + w.sessionStorage.length, 0);
    const api = w.UzTranslateGuard;
    w.eval(read(GUARD));
    ok(w.UzTranslateGuard === api, 'loading it twice changes nothing');
}

/* ------------------------------------------------- 7. the word-card answer */
{
    const w = page('<div id="step"></div>', ENGINE);
    const root = w.document.getElementById('step');
    const group = { id: 'ex2', type: 'builder', items: [{ q: 'Gap tuzing', answer: ['Я долго искал эту информацию'] }] };
    const ui = w.UzExerciseUI, words = group.items[0].answer[0].split(' ');
    root.innerHTML = ui.renderGroup(group);
    ui.bindGroup(root);
    const cards = () => Array.from(root.querySelectorAll('.uzb-bank .uzb-tok'));
    eq('every card names its word', cards().map((c) => c.getAttribute('data-word')).sort().join(), words.slice().sort().join());
    /* the worst case: a translator that respects no mark at all */
    cards().forEach((c, i) => { c.innerHTML = '<font>' + ['Men', 'uzoq', 'Pirs', 'bu', 'xabar'][i] + '</font>'; });
    words.forEach((x) => cards().find((c) => c.getAttribute('data-word') === x).click());
    const answer = ui.readAnswer(root, 'ex2-0', group);
    eq('a rewritten card still answers with its word', answer, group.items[0].answer[0]);
    ok(ui.matchItem(group.items[0], answer), 'and the sentence is graded correct');
    ui.afterCheck({ wrong: [] }, group, root);
    eq('the cards are marked right', root.querySelectorAll('.tok-ok').length, words.length);
    ui.writeAnswer(root, 'ex2-0', 'искал Я', group);
    eq('a saved answer is restored onto rewritten cards', ui.readAnswer(root, 'ex2-0', group), 'искал Я');
    ui.writeAnswer(root, 'ex2-0', '', group);
    eq('and cleared', ui.readAnswer(root, 'ex2-0', group), '');
}

/* ------------------------------------------ 8. the words, as they are typed */
{
    /* A Latin "p" in «пешком» shows the learner the same defect, and no mark can
       help it. A Russian term with an Uzbek ending («падежga») is as intended. */
    const files = DEMO_PAGES.concat(PAID_PAGES, 'b2-lesson-data.js',
        ...LEVELS.map((l) => fs.readdirSync(path.join(ROOT, 'grammar-data', l)).map((f) => `grammar-data/${l}/${f}`)));
    const MIXED = /[A-Za-z\u0400-\u04FF]*[A-Za-z][\u0400-\u04FF][A-Za-z\u0400-\u04FF]*/g;
    const bad = files.flatMap((f) => (read(f).replace(/\\[nrt]/g, ' ').match(MIXED) || [])
        .filter((x) => x.replace(/[A-Za-z]/g, '').length > x.replace(/[^A-Za-z]/g, '').length).map((x) => `${f}: ${x}`));
    ok(files.length >= 88, `the pages and the grammar were read (${files.length} files)`);
    eq('no Russian word is typed with Latin letters', bad.slice(0, 5).join(' | '), '');
}

(async () => {
    await verifyExercises();
    await verifyGrammar();
    await verifyRules();
    console.log(`\n${fail ? '❌' : '✅'} TRANSLATE GUARD: ${pass}/${pass + fail} passed`);
    if (fail) { failures.slice(0, 40).forEach((f) => console.log('  - ' + f)); process.exit(1); }
    process.exit(0);
})().catch((e) => { console.error('TRANSLATE GUARD HARNESS ERROR', e); process.exit(1); });
