#!/usr/bin/env node
/**
 * verify_translate_guard_live.cjs — the Russian words against a REAL translator:
 * Chrome itself, set to translate Uzbek pages into Russian on its own.
 *
 * NOT PART OF `npm test`. Run it by hand, with the network up:
 *     node scripts/verify_translate_guard_live.cjs
 * The text of the pages it opens goes to Google Translate, so they are neutral
 * ones: the real exercises and grammar, taken from the real pages, without the
 * name of the site and without anything about a learner.
 *
 *   before   the exercises as they used to be, without the marks. The words
 *            MUST come out wrong here, or the run has proved nothing;
 *   after    the same as it is now. Every Russian word must be exact — first
 *            drawn, after an answer, drawn again — while the Uzbek text around
 *            it is translated.
 *
 * WHAT THIS DOES NOT PROVE: Yandex Browser has a translator of its own. Its
 * rules are modelled in verify_translate_guard_browser.cjs; the browser itself
 * still has to be looked at on a phone.
 *
 * Exit code: 0 passed, 1 failed, 2 could not run (no Chrome, no network, or the
 * translator never started). A run that could not be made is never a pass.
 */
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { launch, serveRepo, findChrome, sleep, ROOT } = require('./_cdp_driver.cjs');
const { kit } = require('./_nav_test_kit.cjs');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(Object.is(a, b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
class CannotRun extends Error {}

const NAME = /uzda\s*rus/i;
const SCRIPTS = { '/normalizer.js': 'shared-normalizer.js', '/cards.js': 'sentence-builder.js', '/ui.js': 'course-exercise-ui.js', '/guard.js': 'translate-guard.js' };
const UZBEK = Array.from({ length: 8 }, (_, i) => `<p class="uz">Fe'l turlari va ularning qo'llanilishi haqida batafsil ma'lumot olasiz. Har bir mashqni diqqat bilan bajaring, natijalar avtomatik saqlanadi va keyingi mavzu ochiladi. ${i + 1}-qism.</p>`).join('');
const unmark = (html) => html.replace(/ (?:translate|data-uz-keep|data-uz-lang)="[^"]*"/g, '').replace(/ lang="ru"/g, '').replace(/ ?\bnotranslate\b/g, '');

/** The real thing, read off the real pages in a Chrome that translates nothing. */
async function collect() {
    const site = await serveRepo();
    const browser = await launch();
    try {
        const p = await browser.newPage();
        const k = await kit(browser, p, `http://127.0.0.1:${site.port}/`).init();
        await p.setDevice(390, 844, true);
        const got = {};
        await k.fresh('b1-demo.html', {}, { signedIn: false });
        await p.evaluate('renderTopic1Exercises(1); return 1;');
        got.demo = await p.evaluate(`return document.querySelector('[data-t1-ex="ex1"]').outerHTML;`);
        const groups = async (url, pick) => {
            await k.fresh(url + '?topic=1&start=exercises', {});
            await k.until('!!(window.UzExerciseSession && UzExerciseSession.current())');
            return p.evaluate(`var gs = UzExerciseSession.current().groups; return JSON.stringify(gs.filter(function (g, i) { return ${pick}; })[0]);`).then(JSON.parse);
        };
        got.choice = await groups('paid-courses/b1-course.html', 'i === 0');
        got.cards = await groups('paid-courses/b2-course.html', 'g.type === "builder"');
        got.markup = await p.evaluate(`return UzExerciseUI.renderGroup(${JSON.stringify(got.choice)});`);
        await k.open('paid-courses/grammar-b1b2.html?course=B1&topic=1');
        await k.until(`document.querySelectorAll('.gr-body *').length > 5`);
        got.grammar = unmark(await p.evaluate(`return document.querySelector('.gr-body').innerHTML;`)).replace(/<img[^>]*>/g, '');
        return got;
    } finally { await browser.close(); await site.close(); }
}

const page = (head, body) => `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><title>Mashqlar</title>${head}</head><body><h1 id="ui">Mavzu mashqlari</h1>${UZBEK}${body}${UZBEK}</body></html>`;
const tag = (src) => `<script src="${src}"></script>`;

function pagesOf(got) {
    const draw = (id, group) => `<div id="${id}"></div><script>(function () { var at = document.getElementById('${id}'), g = ${JSON.stringify(group).replace(/</g, '\\u003c')};
      (window.draw = window.draw || {})['${id}'] = function () { at.innerHTML = UzExerciseUI.renderGroup(g); }; draw['${id}'](); UzExerciseUI.bindGroup(at); (window.G = window.G || {})['${id}'] = g; })();</script>`;
    return {
        '/before': page('', `<div id="demo">${unmark(got.demo)}</div><div id="course">${unmark(got.markup)}</div>`),
        '/after': page(Object.keys(SCRIPTS).reverse().map(tag).join(''),
            `<div id="demo">${got.demo}</div>${draw('course', got.choice)}${draw('cards', got.cards)}<div id="grammar">${got.grammar}</div>
             <script>window.WAS = [];
               (function () { var w = document.createTreeWalker(document.body, 4), n; while ((n = w.nextNode())) {
                 if (/[\\u0400-\\u04FF]/.test(n.nodeValue) && !/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName)) WAS.push([n.parentElement, n.parentElement.textContent]); } })();</script>`)
    };
}

const WORDS = { 8: ['покупала', 'купила'], 9: ['искал', 'нашёл'] };
const SENTENCE = { 8: 'Вчера мама ___ хлеб.', 9: 'Я долго ___ эту информацию.' };
const DONE = { 8: 'Вчера мама купила хлеб.', 9: 'Я долго искал эту информацию.' };
const ITEM = { demo: (i) => `#demo .t1-item:has([data-t1-row="ex1-${i}"])`, course: (i) => `#course [data-b2h-item="ex1-${i}"]` };
const read = (p, at, i) => p.evaluate(`var it = document.querySelector(${JSON.stringify(ITEM[at](i))});
  return { q: it.querySelector('.t1-q-text,.b2h-text').textContent.replace(/_{3,}/g, '___').trim(),
           options: Array.from(it.querySelectorAll('[data-value]')).map(function (b) { return (b.querySelector('span:last-child') || b).textContent.trim(); }) };`);

/** Open a page and wait until Chrome has really translated it. In a new profile
    the first page only sets the translator up, so the page is opened again. */
async function translated(p, url) {
    for (let attempt = 0; attempt < 4; attempt++) {
        await p.goto(url, { waitMs: 0 });
        for (let i = 0; i < 32; i++) {
            await sleep(250);
            if (await p.evaluate(`return /translated/.test(document.documentElement.className) && /[\\u0400-\\u04FF]/.test(document.getElementById('ui').textContent);`).catch(() => false)) {
                await sleep(3000);
                return;
            }
        }
    }
    throw new CannotRun('Chrome did not translate the page in four attempts (no network, or its translator is off)');
}

async function main() {
    if (!findChrome()) throw new CannotRun('no Chrome/Chromium binary found');
    const got = await collect();
    const pages = pagesOf(got);
    for (const html of Object.values(pages)) if (NAME.test(html)) throw new Error('the neutral page names the site — not sending it anywhere');
    const server = http.createServer((q, s) => {
        const body = pages[q.url] || (SCRIPTS[q.url] && fs.readFileSync(path.join(ROOT, SCRIPTS[q.url]), 'utf8'));
        s.writeHead(body ? 200 : 404, { 'content-type': (SCRIPTS[q.url] ? 'text/javascript' : 'text/html') + '; charset=utf-8' });
        s.end(body || '');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await launch({ translate: { from: 'uz', to: 'ru' } });
    console.log(`  driver: ${browser.version}, translating Uzbek into Russian by itself`);
    try {
        const p = await browser.newPage();
        await p.setDevice(390, 844, true);

        await translated(p, base + '/before');
        for (const at of ['demo', 'course']) {
            let wrong = 0;
            for (const i of [8, 9]) {
                const r = await read(p, at, i);
                console.log(`  before, ${at}, question ${+i + 1}: ${WORDS[i].join(' / ')}  →  ${r.options.join(' / ')}   «${r.q}»`);
                wrong += r.options.filter((o, n) => o !== WORDS[i][n]).length;
            }
            ok(wrong > 0, `before, ${at}: the translator garbles questions 9 and 10 (the defect is reproduced)`);
        }

        await translated(p, base + '/after');
        for (const at of ['demo', 'course']) for (const i of [8, 9]) {
            const r = await read(p, at, i);
            console.log(`  after,  ${at}, question ${+i + 1}: ${WORDS[i].join(' / ')}  →  ${r.options.join(' / ')}   «${r.q}»`);
            eq(`after, ${at}: question ${+i + 1}, the options`, r.options.join(' / '), WORDS[i].join(' / '));
            eq(`after, ${at}: question ${+i + 1}, the sentence`, r.q, SENTENCE[i]);
        }
        const kept = await p.evaluate(`var lost = WAS.filter(function (w) { return w[0].isConnected && w[0].textContent !== w[1]; });
          return { all: WAS.length, lost: lost.slice(0, 5).map(function (w) { return w[1].slice(0, 50) + ' → ' + w[0].textContent.slice(0, 50); }).join(' | ') };`);
        ok(kept.all > 100, `after: there is plenty of Russian on the page (${kept.all} fragments)`);
        eq(`after: every Russian fragment, grammar included, reads as before`, kept.lost, '');
        const uz = await p.evaluate(`var ps = Array.from(document.querySelectorAll('p.uz')), g = document.querySelectorAll('#grammar font').length;
          return { total: ps.length, done: ps.filter(function (e) { return /[\\u0400-\\u04FF]/.test(e.textContent); }).length, grammar: g, sample: ps[0].textContent.slice(0, 70) };`);
        eq(`after: the Uzbek text is translated ("${uz.sample}…")`, uz.done, uz.total);
        ok(uz.grammar > 10, `after: so are the Uzbek explanations of the grammar (${uz.grammar} pieces)`);

        /* answering, and drawing the exercise again, with the translator watching */
        await p.evaluate(`[['8', 'купила'], ['9', 'искал']].forEach(function (a) { document.querySelector('#course [data-b2h-item="ex1-' + a[0] + '"] .b2h-opt[data-value="' + a[1] + '"]').click(); }); return 1;`);
        await sleep(2500);
        for (const i of [8, 9]) eq(`after the choice: question ${+i + 1} reads`, (await read(p, 'course', i)).q, DONE[i]);
        await p.evaluate(`draw.course(); return 1;`);
        await sleep(3000);
        for (const i of [8, 9]) eq(`drawn again: question ${+i + 1}, the options`, (await read(p, 'course', i)).options.join(' / '), WORDS[i].join(' / '));
        const built = await p.evaluate(`
          var g = G.cards, at = document.getElementById('cards');
          var bad = Array.from(at.querySelectorAll('.uzb-tok')).filter(function (c) { return c.textContent.trim() !== c.getAttribute('data-word'); }).length;
          var want = Array.isArray(g.items[0].answer) ? g.items[0].answer[0] : g.items[0].answer;
          UzSentenceBuilder.split(want, g.glue).forEach(function (word) {
            var t = Array.from(at.querySelectorAll('[data-uzb="' + g.id + '-0"] .uzb-bank .uzb-tok')).filter(function (c) { return UzNormalize(c.textContent) === UzNormalize(word); })[0];
            if (t) t.click(); });
          return { bad: bad, cards: at.querySelectorAll('.uzb-tok').length, right: UzExerciseUI.matchItem(g.items[0], UzExerciseUI.readAnswer(at, g.id + '-0', g)) };`);
        ok(built.cards > 10 && built.bad === 0, `after: the word cards are exact (${built.cards} cards, ${built.bad} changed)`);
        ok(built.right, 'after: a sentence built from the cards is accepted');
        eq('after: no script failed', p.exceptions.slice(0, 2).join(' | '), '');
    } finally {
        await browser.close();
        await new Promise((r) => server.close(r));
    }
}

console.log('\n=== TRANSLATE GUARD, LIVE — real Chrome, real automatic translation ===');
main().then(() => {
    console.log(`\n${fail ? '❌' : '✅'} TRANSLATE GUARD, LIVE: ${pass}/${pass + fail} passed`);
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(fail ? 1 : 0);
}).catch((e) => {
    console.log(e instanceof CannotRun ? `\n⚠️  NOT RUN: ${e.message}` : `\n❌ HARNESS ERROR: ${e.stack}`);
    process.exit(e instanceof CannotRun ? 2 : 1);
});
