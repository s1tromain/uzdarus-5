/* ============================================================================
 * translate-guard.js — the Russian on a learning page survives the browser's
 * automatic translation.
 *
 * WHAT HAPPENED. The pages are Uzbek (lang="uz", Latin letters) with Russian
 * material inside them. A browser set to translate Uzbek into Russian reads
 * every word as Uzbek, the Russian ones too: Yandex Browser showed «покупала»
 * as "pokupala", «искал» as «Пирс», «нашёл» as «Нэшвилл». The data was right,
 * the rendering was right — the exercise was rewritten on the learner's phone.
 *
 * THE RULE. The site writes Uzbek in Latin letters, so a Cyrillic word on a
 * learning page is Russian, and Russian is the subject being taught:
 *   1. a TASK — question, options, word cards, answer review — is off-limits
 *      whole: translating its Uzbek half would give the answer away;
 *   2. anywhere else, a phrase with Russian in it is off-limits as one phrase
 *      (a sentence translated around one kept word comes out garbled);
 *   3. text with no Russian — menus, buttons, instructions, explanations — is
 *      left alone and can still be translated.
 * Never <html> or <body>: the page as a whole stays translatable.
 *
 * translate="no" is the mark that works everywhere. The "notranslate" class is
 * Google's older one: Chrome honours both, Yandex Browser ignores the class.
 * lang="ru" says which language a fragment is in (screen readers pronounce it
 * right); on its own it stops no translator.
 *
 * The exercise, exam and flashcard templates carry these marks in their own
 * markup. This file covers everything else, whenever it is drawn. It only ever
 * sets attributes: no text is changed, no node added or moved, nothing stored.
 * Load it in <head>, not deferred: it must be watching before the page is
 * parsed and before any translator starts.
 * ==========================================================================*/
(function (global) {
    'use strict';

    var doc = global.document;
    if (!doc || !doc.documentElement || global.UzTranslateGuard) return;

    var RUSSIAN = /[\u0400-\u04FF]/;
    var LATIN = /[A-Za-z]/;
    var WORD = /[A-Za-z\u0400-\u04FF]/;
    var UZBEK_CYRILLIC = /[\u040E\u045E\u049A\u049B\u0492\u0493\u04B2\u04B3]/;      /* O‘, Q, G‘ and H in the old Cyrillic spelling */

    /* The older renderers' tasks; newer templates mark themselves. */
    var TASK = '.quiz-question,.t1-item,.exercise-item,.matching-item,.answer-item,' +
               '.fb-card-body,[class*="-review-item"]';
    /* An example and its gloss are read together, so they stay together. */
    var PAIR = 'tr,.t1g-ex,.t1g-use,.b2g-ex,.b2g-list-item';
    /* What a translator has put on the page itself is not our text. */
    var TRANSLATED = 'font,ya-tr-span';
    var LABELS = ['placeholder', 'alt', 'title', 'aria-label'];

    var INLINE = /^(A|ABBR|B|BDI|BR|CODE|EM|FONT|I|IMG|MARK|S|SMALL|SPAN|STRONG|SUB|SUP|U|WBR)$/;
    var SILENT = /^(HTML|HEAD|BODY|SCRIPT|STYLE|TITLE|TEMPLATE|NOSCRIPT|TEXTAREA)$/;

    /* What this file has set, so it can take it back: never an author's mark. */
    var KEPT = 'data-uz-keep', NAMED = 'data-uz-lang';

    /* ---------------------------------------------------------------- marks */

    /** Already off-limits? The nearest translate="…" decides, as in HTML. */
    function isProtected(el) {
        var m = el.closest('[translate]');
        return !!m && m.getAttribute('translate') === 'no';
    }

    function protect(el) {
        if (SILENT.test(el.tagName) || isProtected(el)) return;
        el.setAttribute('translate', 'no');
        el.setAttribute(KEPT, '');
        el.classList.add('notranslate');
    }

    function release(el) {
        el.removeAttribute('translate');
        el.removeAttribute(KEPT);
        el.classList.remove('notranslate');
    }

    /** lang="ru" for a fragment that is Russian through and through. */
    function nameLanguage(el) {
        var text = el.textContent;
        if (el.closest('[lang="ru"]') || LATIN.test(text) || UZBEK_CYRILLIC.test(text)) return;
        el.setAttribute('lang', 'ru');
        el.setAttribute(NAMED, '');
    }

    /* ------------------------------------------------------------- deciding */

    /** Words of its own, with nothing but inline elements among them. */
    function isPhrase(el) {
        var words = false;
        for (var n = el.firstChild; n; n = n.nextSibling) {
            if (n.nodeType === 3) words = words || WORD.test(n.nodeValue);
            else if (n.nodeType === 1 && !INLINE.test(n.tagName)) return false;
        }
        return words;
    }

    /** The whole phrase a word belongs to: <p>Uzbek <b>русский</b> Uzbek</p> is one. */
    function phraseOf(el) {
        var up = el.parentElement;
        while (up && INLINE.test(el.tagName) && isPhrase(up)) { el = up; up = el.parentElement; }
        return el.closest(PAIR) || el;
    }

    function keepText(node) {
        var el = node.parentElement;
        if (!el || !RUSSIAN.test(node.nodeValue) || SILENT.test(el.tagName) || el.closest(TRANSLATED)) return;
        if (!isProtected(el)) protect(phraseOf(el));
        nameLanguage(el);
    }

    /** Russian in a placeholder or a label: translators rewrite those too. */
    function keepLabel(el) {
        var label = LABELS.map(function (a) { return el.getAttribute(a) || ''; }).join(' ');
        if (RUSSIAN.test(label) && !LATIN.test(el.textContent)) protect(el);
    }

    /* ------------------------------------------------------------- watching */

    /** `root` itself and everything inside it that matches. */
    function each(root, selector, fn) {
        if (root.matches(selector)) fn(root);
        Array.prototype.forEach.call(root.querySelectorAll(selector), fn);
    }

    function scan(root) {
        if (root.nodeType === 3) { keepText(root); return; }
        if (root.nodeType !== 1) return;
        each(root, TASK, protect);
        each(root, '[' + LABELS.join('],[') + ']', keepLabel);
        var walker = doc.createTreeWalker(root, 4 /* text */, null, false), n;
        while ((n = walker.nextNode())) keepText(n);
    }

    /** `el` got new content: what this file decided around it is decided again. */
    function review(el) {
        var named = el.closest('[' + NAMED + ']');
        if (named) { named.removeAttribute('lang'); named.removeAttribute(NAMED); }
        var kept = el.closest('[' + KEPT + ']');
        /* a phrase can arrive in pieces: words written beside a word kept alone */
        if (!kept && isPhrase(el)) kept = el.querySelector(':scope > [' + KEPT + ']');
        if (kept && !kept.matches(TASK)) { release(kept); scan(kept); }
        if (named) scan(named);
    }

    function onChange(list) {
        var seen = new Set();
        list.forEach(function (m) {
            var el = m.type === 'characterData' ? m.target.parentElement : m.target;
            if (el && el.nodeType === 1 && !seen.has(el)) { seen.add(el); review(el); }
            if (m.type === 'characterData') keepText(m.target);
            else m.addedNodes.forEach(scan);
        });
    }

    scan(doc.documentElement);
    if (typeof global.MutationObserver === 'function') {
        new global.MutationObserver(onChange)
            .observe(doc.documentElement, { childList: true, characterData: true, subtree: true });
    }

    global.UzTranslateGuard = { VERSION: 1, scan: scan, isProtected: isProtected, TASK: TASK };
})(typeof window !== 'undefined' ? window : this);
