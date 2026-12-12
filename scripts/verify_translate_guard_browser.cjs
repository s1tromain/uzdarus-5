#!/usr/bin/env node
/**
 * verify_translate_guard_browser.cjs — the real pages, in a real Chrome, with a
 * page translator running over them.
 *
 * THE TRANSLATOR IS A MODEL OF THE STRICTEST ONE WE KNOW, Yandex Browser: it
 * rewrites every piece of text it meets, Cyrillic included — «покупала» turns
 * into "pokupala", as on the customer's screenshot — it starts with the page,
 * follows every change, and obeys translate="no" and nothing else: not the
 * class "notranslate", not lang. No text leaves the machine. (What a real
 * translator does is checked by verify_translate_guard_live.cjs, on request.)
 *
 * What must hold while it runs:
 *   1. B1 lesson 1, questions 9 and 10, demo and course, reached and answered
 *      with real taps on a phone: the exact words before and after the choice;
 *   2. grading, the answer review, the saved draft, "continue where I stopped"
 *      and the word-card sentences work as without a translator;
 *   3. every exercise of A1, A2, B1 and B2 shows exactly what its data says;
 *   4. exams, flashcards and grammar lose no Russian word either;
 *   5. the Uzbek interface IS translated — the page was not just switched off;
 *   6. nothing scrolls sideways at 320 / 360 / 375 / 390 / 425 px;
 *   7. the control: a translator that ignores the marks does garble questions 9
 *      and 10, so the checks above can see the defect when it is there.
 * Screenshots go to $SHOT_DIR when it is set. ONLY=b1 runs one part (see PARTS).
 */
'use strict';
const { launch, serveRepo, findChrome, sleep } = require('./_cdp_driver.cjs');
const { kit, UID } = require('./_nav_test_kit.cjs');

let pass = 0, fail = 0;
const failures = [];
const ok = (c, l) => { if (c) pass++; else { fail++; failures.push(l); } };
const eq = (l, a, b) => ok(Object.is(a, b), `${l} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

console.log('\n=== TRANSLATE GUARD — real pages with a page translator running ===');

/* Cyrillic is spelled in Latin letters, as the customer saw it; Uzbek becomes
   Cyrillic, as any translation into Russian does. `ruined` lists every Russian
   word it got hold of — on a guarded page that list stays empty. */
const translator = (obeysMarks) => `(function () {
  var RU = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'j',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'x',ц:'ts',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'i',ь:'',э:'e',ю:'yu',я:'ya' };
  var UZ = { a:'а',b:'б',c:'с',d:'д',e:'е',f:'ф',g:'г',h:'х',i:'и',j:'ж',k:'к',l:'л',m:'м',n:'н',o:'о',p:'п',q:'к',r:'р',s:'с',t:'т',u:'у',v:'в',w:'в',x:'х',y:'й',z:'з' };
  var CYR = /[\\u0400-\\u04FF]/, WORD = /[A-Za-z\\u0400-\\u04FF]/, SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|TITLE)$/;
  var T = window.__tr = { translated: 0, ruined: [] };
  var say = function (s) { return s.replace(/[A-Za-z\\u0400-\\u04FF]/g, function (ch) {
    var low = ch.toLowerCase(), to = RU[low] !== undefined ? RU[low] : (UZ[low] || ch);
    return ch === low ? to : to.charAt(0).toUpperCase() + to.slice(1); }); };
  var blocked = function (el) { var m = el.closest('[translate]'); return ${obeysMarks} && !!m && m.getAttribute('translate') === 'no'; };
  var text = function (n) {
    var el = n.parentElement, s = n.nodeValue;
    if (!el || !WORD.test(s) || SKIP.test(el.tagName) || el.closest('ya-tr-span') || blocked(el)) return;
    if (CYR.test(s)) T.ruined.push(s.trim().slice(0, 60)); else T.translated++;
    var span = document.createElement('ya-tr-span');
    span.setAttribute('data-translated', 'true');
    span.textContent = say(s);
    n.replaceWith(span);
  };
  var label = function (el) {
    ['placeholder', 'title', 'alt'].forEach(function (a) {
      var v = el.getAttribute(a);
      if (!v || !WORD.test(v) || el.__tr === v || blocked(el)) return;
      if (CYR.test(v)) T.ruined.push(a + ': ' + v.slice(0, 60));
      el.__tr = say(v); el.setAttribute(a, el.__tr);
    });
  };
  var run = function (root) {
    if (root.nodeType === 3) { text(root); return; }
    if (root.nodeType !== 1) return;
    var w = document.createTreeWalker(root, 4), n, all = [];
    while ((n = w.nextNode())) all.push(n);
    all.forEach(text);
    [root].concat(Array.from(root.querySelectorAll('[placeholder],[title],[alt]'))).forEach(label);
  };
  document.addEventListener('DOMContentLoaded', function () {
    run(document.body);
    new MutationObserver(function (list) {
      list.forEach(function (m) { if (m.type === 'characterData') run(m.target); else m.addedNodes.forEach(run); });
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
})();`;

const Q9 = { i: 8, n: 9, q: 'Вчера мама ___ хлеб.', options: 'покупала / купила', answer: 'купила', done: 'Вчера мама купила хлеб.' };
const Q10 = { i: 9, n: 10, q: 'Я долго ___ эту информацию.', options: 'искал / нашёл', answer: 'искал', done: 'Я долго искал эту информацию.' };
const DEMO = { item: (i) => `.t1-item:has([data-t1-row="ex1-${i}"])`, text: '.t1-q-text', opt: '.t1-opt' };
const PAID = { item: (i) => `[data-b2h-item="ex1-${i}"]`, text: '.b2h-text', opt: '.b2h-opt' };

const all = (n) => ({ completedTopics: Array.from({ length: n }, (_, i) => i + 1) });
const EVERYTHING = { A1: all(12), A2: all(16), B1: all(20), B2: all(16) };

/** What the learner reads in one question. */
const readItem = (p, L, i) => p.evaluate(`
  var it = document.querySelector(${JSON.stringify(L.item(i))}); if (!it) return { q: 'NO ITEM', options: '' };
  return { q: it.querySelector('${L.text}').textContent.replace(/_{3,}/g, '___').trim(),
           options: Array.from(it.querySelectorAll('${L.opt}')).map(function (o) { return o.textContent.trim(); }).join(' / ') };`);
const ruined = (p) => p.evaluate('return __tr.ruined.slice(0, 6).join(" | ");');
const sideways = (p) => p.evaluate(`
  var d = document.documentElement, b = document.querySelector('.uz-body');
  return Math.max(0, Math.max(d.scrollWidth, document.body.scrollWidth) - d.clientWidth) + (b ? Math.max(0, b.scrollWidth - b.clientWidth) : 0);`);
/** Uzbek interface text the translator was free to take, and did not. */
const leftInUzbek = (p) => p.evaluate(`
  var w = document.createTreeWalker(document.body, 4), n, left = [];
  while ((n = w.nextNode())) { var e = n.parentElement;
    if (!/[A-Za-z]/.test(n.nodeValue) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(e.tagName) || e.closest('ya-tr-span,[translate="no"]')) continue;
    left.push(n.nodeValue.trim().slice(0, 40)); }
  return left.slice(0, 5).join(' | ');`);

async function openDemo(k) {
    await k.fresh('b1-demo.html', {}, { signedIn: false });
    await k.tap('.topic-btn');
    await k.until(`!!document.querySelector('[data-uzr-open="exercises"]')`);
    await k.tap('[data-uzr-open="exercises"]');
    return k.until(`document.querySelectorAll('.t1-item').length > 9`);
}
async function openPaid(k, url, progress) {
    await k.fresh(url + '?topic=1&start=exercises', progress || {});
    await k.until(`!!document.querySelector('.uz-practice-btn')`);
    await k.tap('.uz-practice-btn');
    return k.until(`!!document.querySelector('.uz-modal .b2h-item')`);
}

/* --------------------------------------------- 1, 6. questions 9 and 10 */
async function incident(k) {
    const { p } = k;
    for (const w of [320, 360, 375, 390, 425]) {
        await p.setDevice(w, 780, true);
        for (const [name, open, L] of [['demo', () => openDemo(k), DEMO], ['course', () => openPaid(k, 'paid-courses/b1-course.html'), PAID]]) {
            const tag = `B1 ${name} at ${w}px`;
            ok(await open(), `${tag}: exercise 1 opened by tapping`);
            for (const Q of [Q9, Q10]) {
                const r = await readItem(p, L, Q.i);
                eq(`${tag}: question ${Q.n}`, r.q, Q.q);
                eq(`${tag}: question ${Q.n}, the options`, r.options, Q.options);
                const t = await k.tap(`${L.item(Q.i)} ${L.opt}[data-value="${Q.answer}"]`);
                ok(t.found && t.mine, `${tag}: question ${Q.n}, the right option can be tapped`);
                const after = await readItem(p, L, Q.i);
                eq(`${tag}: question ${Q.n}, the options after the choice`, after.options, Q.options);
                if (name === 'course') eq(`${tag}: question ${Q.n}, the finished sentence`, after.q, Q.done);
                ok(await p.evaluate(`return !!document.querySelector(${JSON.stringify(`${L.item(Q.i)} ${L.opt}.selected[data-value="${Q.answer}"]`)});`), `${tag}: question ${Q.n}, the choice is taken`);
            }
            eq(`${tag}: no Russian word was rewritten`, await ruined(p), '');
            ok(await p.evaluate('return __tr.translated > 40;'), `${tag}: the translator was at work`);
            eq(`${tag}: nothing scrolls sideways`, await sideways(p), 0);
            if (w === 360) await k.shot(`translated-b1-${name}`);
        }
    }
}

/* ------------------------ 2. grading, review, drafts, resuming, word cards */
async function learning(k) {
    const { p } = k;
    await p.setDevice(360, 780, true);
    const press = (act) => k.tap(`.uz-foot [data-uz-act="${act}"]`);
    const choose = (wrong) => p.evaluate(`
      var g = UzExerciseSession.current()._group();
      g.items.forEach(function (it, i) { var pick = it.options.filter(function (o) { return ${wrong} ? o !== it.answer : o === it.answer; })[0];
        document.querySelector('[data-b2h-row="' + g.id + '-' + i + '"] .b2h-opt[data-value="' + pick + '"]').click(); });
      return g.items.length;`);
    const verdict = () => k.until(`(document.querySelector('.uz-verdict') || { textContent: '' }).textContent.replace(/\\s+/g, ' ')`, 4000);

    /* the demo, graded by its own checker: it wants every question answered */
    await openDemo(k);
    const total = await p.evaluate(`
      var n = 0;
      getT1ExData(courseData.topics[0]).exercises.forEach(function (g) { (g.items || []).forEach(function (it, i) {
        var key = g.id + '-' + i, a = Array.isArray(it.answer) ? it.answer[0] : it.answer; n++;
        var row = document.querySelector('[data-t1-row="' + key + '"]'), field = document.querySelector('[data-t1-input="' + key + '"]');
        if (row) row.querySelector('.t1-opt[data-value="' + a + '"]').click();
        else { field.value = a; field.dispatchEvent(new Event('input', { bubbles: true })); } }); });
      return n;`);
    await k.tap('.check-topic-btn');
    await k.until(`!!document.querySelector('.t1-opt.t1-reveal')`, 5000);
    for (const Q of [Q9, Q10]) ok(await p.evaluate(`return !!document.querySelector('[data-t1-row="ex1-${Q.i}"] .t1-opt.t1-ok[data-value="${Q.answer}"]');`), `demo: question ${Q.n} is graded correct`);
    eq('demo: every right answer counts', await p.evaluate(`return document.querySelectorAll('.t1-opt.t1-ok, .t1-input.correct').length;`), total);
    eq('demo: still no Russian word rewritten', await ruined(p), '');

    /* the course: wrong answers, the review, then the right ones */
    await openPaid(k, 'paid-courses/b1-course.html');
    await choose(true); await press('check');
    ok(/0 \/ 10/.test(await verdict()), `course: wrong answers score nothing (${await verdict()})`);
    await press('reveal');
    await k.until(`!!document.querySelector('.uz-ask [data-uz-act="confirm"]')`);
    await k.tap('.uz-ask [data-uz-act="confirm"]');
    await k.until(`!!document.querySelector('.uz-answers')`);
    const review = await p.evaluate(`var l = document.querySelectorAll('.uz-answers li'); return [l[8], l[9]].map(function (e) { return e.textContent.replace(/\\s+/g, ' ').trim(); }).join(' | ');`);
    eq('course: the review names the right words', review, '№9: покупала → купила | №10: нашёл → искал');
    await k.tap('.uz-foot [data-uz-act="restart"], .uz-foot [data-uz-act="retry"]');
    await k.until(`!document.querySelector('.uz-verdict')`);
    await choose(false); await press('check');
    ok(/10 \/ 10/.test(await verdict()), `course: the right answers score in full (${await verdict()})`);
    await press('next');
    ok(await k.until(`UzExerciseSession.current().cursor === 1`), 'course: the next exercise opens');
    await k.until(`!!document.querySelector('.b2h-input')`);
    await k.tap('.uz-body .b2h-item .b2h-input');
    await p.send('Input.insertText', { text: 'Я учил русский язык 3 года.' });
    await sleep(700);

    /* the draft holds the data, and the link from the grammar page resumes it */
    const draft = await p.evaluate(`return Object.keys(localStorage).map(function (key) { return localStorage.getItem(key); }).filter(function (v) { return /ex1-8/.test(v); }).join(' ');`);
    ok(/"ex1-8":"купила"/.test(draft) && /"ex1-9":"искал"/.test(draft), 'the saved draft keeps the exact words');
    await k.open('paid-courses/b1-course.html?topic=1&start=exercises&resume=1');
    ok(await k.until(`(function () { var m = document.querySelector('.uz-modal'), s = UzExerciseSession.current(); return !!m && !m.hidden && !document.querySelector('.uz-ask') && s.cursor === 1; })()`, 15000),
        'coming back by a link reopens the same exercise, though "Davom ettirish" reads differently');
    eq('what was typed is still there', await p.evaluate(`var f = document.querySelector('.uz-body .b2h-input'); return f ? f.value : null;`), 'Я учил русский язык 3 года.');
    await p.evaluate(`var s = UzExerciseSession.current(); s.cursor = 0; s._renderStep(); return 1;`);
    for (const Q of [Q9, Q10]) eq(`question ${Q.n} comes back answered`, (await readItem(p, PAID, Q.i)).q, Q.done);
    await k.open('paid-courses/b1-course.html?topic=1&start=exercises');
    await k.tap('.uz-practice-btn');
    await k.until(`!!document.querySelector('.uz-ask-card')`);
    ok(await p.evaluate(`return document.querySelectorAll('.uz-ask ya-tr-span').length > 4;`), 'the Uzbek question "continue or start again?" is translated');
    await k.shot('translated-resume-dialog');
    eq('and still no Russian word rewritten', await ruined(p), '');

    /* a sentence built from word cards */
    await openPaid(k, 'paid-courses/b2-course.html', { B2: { completedTopics: [] } });
    const cards = await p.evaluate(`
      var s = UzExerciseSession.current(), at = s.groups.findIndex(function (g) { return g.type === 'builder'; });
      s.cursor = at; s._renderStep();
      var g = s.groups[at];
      g.items.forEach(function (it, i) { var a = Array.isArray(it.answer) ? it.answer[0] : it.answer;
        UzSentenceBuilder.split(a, g.glue).forEach(function (word) {
          var t = Array.from(document.querySelectorAll('[data-uzb="' + g.id + '-' + i + '"] .uzb-bank .uzb-tok')).filter(function (c) { return UzNormalize(c.textContent) === UzNormalize(word); })[0];
          if (t) t.click(); }); });
      return g.items.length;`);
    await press('check');
    ok(cards > 0 && new RegExp(`${cards} / ${cards}`).test(await verdict()), `sentences built from word cards are graded correct (${await verdict()})`);
    eq('the word cards were not rewritten', await ruined(p), '');
}

/* ------------------------------------------- 3. every exercise there is */
async function courses(k) {
    const { p } = k;
    await p.setDevice(390, 844, true);
    /* the A1 demo opens three topics of 6 question blocks; the third adds 4 × 25 items */
    const ENOUGH = { 'a1-demo.html': 118 };
    for (const l of ['a1', 'a2', 'b1', 'b2']) for (const url of [`${l}-demo.html`, `paid-courses/${l}-course.html`]) {
        await k.fresh(url, EVERYTHING);
        const r = await p.evaluate(`
          var tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); };
          var flat = function (s) { return String(s == null ? '' : s).replace(/_{3,}/g, '___').replace(/\\s+/g, ' ').trim(); };
          var R = { topics: 0, exercises: 0, questions: 0, wrong: [] };
          var bad = function (where, want, got) { if (flat(want) !== flat(got)) R.wrong.push(where + ': ' + flat(want).slice(0, 50) + ' → ' + flat(got).slice(0, 50)); };
          var seen = [], session = function () { var s = window.UzExerciseSession && UzExerciseSession.current(); return s && seen.indexOf(s) < 0 ? s : null; };
          return (async function () {
            for (var t of courseData.topics) {
              try { completedTopics = []; } catch (e) {} try { userProgress = {}; } catch (e) {} try { currentTopicId = t.id; } catch (e) {}
              (typeof loadLesson === 'function' ? loadLesson : loadTopic)(t.id);
              var b = document.querySelector('[data-uzr-open="exercises"]');
              if (b) b.click();
              await tick(b ? 180 : 20);   /* the A1 pages draw their exercises 100 ms later */
              for (var w = 0; b && window.UzExerciseSession && !session() && w < 60; w++) await tick(50);
              R.topics++;
              document.querySelectorAll('.quiz-question, .t1-item, .exercise-item').forEach(function (q) {
                if (q.__seen || (!q.closest('.exercise-content') && !q.offsetParent)) return;
                q.__seen = true;
                R.questions++; if (/[A-Za-z]{3}/.test(q.textContent) && q.querySelector('ya-tr-span')) R.wrong.push('rewritten: ' + flat(q.textContent).slice(0, 60)); });
              var s = session();
              if (!s) continue;
              seen.push(s); s.open();
              for (var i = 0; i < s.total(); i++) {
                s.cursor = i; s._renderStep(); await tick();
                var g = s.groups[i]; R.exercises++;
                (g.items || []).forEach(function (it, n) {
                  var el = document.querySelector('.uz-body [data-b2h-item="' + g.id + '-' + n + '"]'); R.questions++;
                  bad(g.id + ' question', it.q, Array.from(el.querySelector('.b2h-text').childNodes).map(function (c) { return c.nodeName === 'BR' ? ' ' : c.textContent; }).join(''));
                  (g.type === 'choice' ? it.options : []).forEach(function (o, x) { bad(g.id + ' option', o, el.querySelectorAll('.b2h-opt > span:last-child')[x].textContent); });
                  el.querySelectorAll('.uzb-tok').forEach(function (c) { bad(g.id + ' card', c.getAttribute('data-word'), c.textContent); });
                  if (it.hint) bad(g.id + ' hint', it.hint, el.querySelector('.b2h-hint').textContent);
                });
              }
              s.close();
            }
            R.ruined = __tr.ruined.slice(0, 5); R.translated = __tr.translated; R.wrongs = R.wrong.length; R.wrong = R.wrong.slice(0, 5);
            return R;
          })();`);
        console.log(`  ${url}: ${r.topics} topics, ${r.exercises} exercises, ${r.questions} questions, ${r.translated} Uzbek texts translated`);
        ok(r.questions >= (ENOUGH[url] || 180), `${url}: its questions were drawn (${r.questions})`);
        eq(`${url}: every question, option, card and hint reads as in the data`, r.wrong.join(' | '), '');
        eq(`${url}: no Russian word was rewritten anywhere`, r.ruined.join(' | '), '');
        eq(`${url}: the Uzbek interface was translated`, await leftInUzbek(p), '');
        eq(`${url}: no script failed`, p.exceptions.slice(0, 2).join(' | '), '');
    }
}

/* ------------------------------------ 4. exams, flashcards, the grammar */
async function otherPages(k) {
    const { p } = k;
    for (const l of ['a1', 'a2', 'b1', 'b2']) {
        const exam = `paid-courses/${l}-final-exam.html`;
        await k.fresh(exam, EVERYTHING);
        const rows = await k.until(`document.querySelectorAll('.exam-q-row').length`, 8000);
        ok(rows >= 100, `${exam}: the exam was drawn (${rows} questions)`);
        ok(await p.evaluate(`var o = document.querySelectorAll('.exam-q-chip'); o.forEach(function (c) { c.click(); });
          return o.length > 50 && Array.from(o).every(function (c) { return c.textContent === c.getAttribute('data-value'); });`), `${exam}: every option reads as it is graded`);
        await p.evaluate(`window.confirm = function () { return true; }; document.getElementById('examSubmitBtn').click(); return 1;`);
        ok(await k.until(`document.querySelectorAll('.exam-detail-item').length >= 100`, 8000), `${exam}: the review after the exam was drawn`);
        eq(`${exam}: the review gives back the answers that were chosen`, await p.evaluate(`
          var shown = document.querySelectorAll('.exam-detail-item em');
          return Array.from(document.querySelectorAll('.exam-q-row')).map(function (row, i) {
            var c = row.querySelector('.exam-q-chip.selected');
            return !c || (shown[i] && shown[i].textContent === c.getAttribute('data-value')) ? '' : c.getAttribute('data-value') + ' → ' + (shown[i] || {}).textContent;
          }).filter(Boolean).slice(0, 3).join(' | ');`), '');
        eq(`${exam}: no Russian word was rewritten`, await ruined(p), '');
        eq(`${exam}: its instructions were translated`, await leftInUzbek(p), '');
        for (const deck of [`${l}-demo-vocabulary.html`, `paid-courses/${l}-vocabulary.html`]) {
            await k.fresh(deck, EVERYTHING);
            const cards = await p.evaluate(`
              (typeof startTopic === 'function' ? startTopic : openTopic)(1);
              var words = vocabularyData.topics[0].words, out = [];
              return (async function () {
                await new Promise(function (r) { setTimeout(r, 300); });
                for (var i = 0; i < 4; i++) {
                  flipCard(); await new Promise(function (r) { setTimeout(r, 30); });
                  if (document.getElementById('wordUzbek').textContent !== words[i].uz || document.getElementById('wordRussian').textContent !== words[i].ru) out.push(words[i].ru);
                  nextCard(); await new Promise(function (r) { setTimeout(r, 30); });
                }
                return out.join(' | ');
              })();`);
            eq(`${deck}: both sides of every card read as in the data`, cards, '');
            eq(`${deck}: no Russian word was rewritten`, await ruined(p), '');
            eq(`${deck}: the Uzbek interface was translated`, await leftInUzbek(p), '');
        }
        const C = l.toUpperCase(), page = /a/.test(l) ? 'grammar-a1a2' : 'grammar-b1b2';
        for (const g of [`paid-courses/${page}.html?course=${C}&topic=2`, `grammar-demo.html?course=${C}&topic=1&demo=1`]) {
            await k.open(g);
            ok(await k.until(`document.querySelectorAll('.gr-body *').length > 5`, 6000), `${g}: the grammar was drawn`);
            eq(`${g}: no Russian word was rewritten`, await ruined(p), '');
            ok(await p.evaluate('return __tr.translated > 5;'), `${g}: the Uzbek explanations were translated`);
        }
    }
}

/* ------------------------------------------------------- 7. the control */
async function control(k) {
    const { p } = k;
    await p.setDevice(360, 780, true);
    await openDemo(k);
    eq('control, demo: question 9 is garbled when the marks are ignored', (await readItem(p, DEMO, 8)).options, 'pokupala / kupila');
    await openPaid(k, 'paid-courses/b1-course.html');
    eq('control, course: so is question 9', (await readItem(p, PAID, 8)).options, 'pokupala / kupila');
    eq('control, course: and question 10', (await readItem(p, PAID, 9)).options, 'iskal / nashyol');
    ok(/покупала/.test(await p.evaluate('return __tr.ruined.join(" ");')), 'control: the translator reports the Russian words it took');
    await k.shot('control-marks-ignored');
}

const PARTS = { b1: incident, learning, courses, pages: otherPages };
(async () => {
    if (!findChrome()) { console.log('  ❌ BLOCKER — no Chrome/Chromium binary found.'); process.exit(1); }
    const site = await serveRepo();
    const browser = await launch();
    const only = process.env.ONLY;
    console.log(`  driver: ${browser.version} · learner ${UID}`);
    try {
        const tab = async (obeysMarks) => {
            const p = await browser.newPage();
            const k = await kit(browser, p, `http://127.0.0.1:${site.port}/`).init();
            await p.onNewDocument(translator(obeysMarks));
            return k;
        };
        const k = await tab(true);
        for (const [name, run] of Object.entries(PARTS)) if (!only || only === name) await run(k);
        if (!only || only === 'control') await control(await tab(false));
    } finally {
        await browser.close();
        await site.close();
    }
    console.log(`\n${fail ? '❌' : '✅'} TRANSLATE GUARD IN A BROWSER: ${pass}/${pass + fail} passed`);
    if (fail) { failures.slice(0, 40).forEach((f) => console.log('  - ' + f)); process.exit(1); }
})().catch((e) => { console.error('TRANSLATE GUARD BROWSER HARNESS ERROR', e); process.exit(1); });
