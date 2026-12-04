/* ============================================================================
 * course-nav.js — where the learner IS in a course page, and how to get back.
 *
 * A course page is one long document: the topic list, the topic overview, the
 * exercises. Until this file it kept the learner's position nowhere but in
 * memory, so:
 *   - the grammar reader's "Mashqlarga o‘tish" and "Kursga qaytish" links
 *     (?topic=N, ?topic=N&start=exercises) landed on the topic list — the page
 *     never read its own query string;
 *   - a reload, or the browser's Back from the grammar or the vocabulary,
 *     dropped the learner at the top of the course;
 *   - there was no way to the previous or next topic except scrolling back up
 *     to the grid.
 *
 * WHAT IT DOES
 *   1. Mirrors the position into the URL with history.replaceState — no new
 *      history entries, so Back still means Back.
 *   2. Follows ?topic=N[&start=exercises[&resume=1]] on load by doing EXACTLY
 *      what a tap would: it clicks the topic's own card in the page's own grid,
 *      and only when that card is not locked. The page's lock rule is the only
 *      lock rule — a link can never open what a tap cannot.
 *   3. Draws "Oldingi mavzu · Mavzular ro‘yxati · Keyingi mavzu" under the
 *      topic, from the same cards and the same lock state.
 *   4. Remembers the last topic per learner (uid) for the cabinet's
 *      "O‘qishni davom ettirish" block. It is a pointer, never progress: the
 *      cabinet shows completion from the server, not from here.
 *   5. Offers the exercise modal its quick links (grammar, vocabulary) and,
 *      before the learner follows one, marks the URL so coming back reopens
 *      the same exercise.
 *
 * The page tells it what happened: topicOpened(id) from its loadLesson,
 * exercisesOpened(id) from its startTopicExercises, and data-topic-id on each
 * grid card. Configuration is the page's existing window.UZN_NAV:
 *   { course, grammarPage, vocabPage, back, ... }
 * Nothing here decides access, scores, completes or unlocks anything.
 * ==========================================================================*/
(function (global) {
    'use strict';

    if (!global || global.UzCourseNav) return;
    var doc = global.document;
    var CFG = global.UZN_NAV || {};
    var COURSE = String(CFG.course || '').toUpperCase();
    var LAST_PREFIX = 'uzdarus:last-topic:';

    var state = { course: COURSE, topicId: null, title: '', stage: null };

    /* ---------------------------------------------------------------- utils */

    function uid() {
        if (global.currentUserId) return String(global.currentUserId);
        try {
            var u = JSON.parse(global.localStorage.getItem('currentUser') || 'null');
            return u && (u.id || u.uid) ? String(u.id || u.uid) : null;
        } catch (e) { return null; }
    }

    function esc(v) {
        return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function card(id) { return doc.querySelector('[data-topic-id="' + Number(id) + '"]'); }

    /** The page drew this card locked: its lock rule, not ours. */
    function isLocked(el) {
        return !!el && (el.classList.contains('sequence-locked') || el.classList.contains('locked'));
    }

    function titleOf(id) {
        var el = card(id);
        var t = el && el.querySelector('.topic-title');
        return t ? String(t.textContent || '').replace(/^\s*\d+\.\s*/, '').trim() : '';
    }

    function current() {
        return { course: state.course, topicId: state.topicId, title: state.title, stage: state.stage };
    }

    function emit() {
        try { doc.dispatchEvent(new CustomEvent('uz:nav', { detail: current() })); } catch (e) { /* old engine */ }
    }

    /** The position, in the address bar. replaceState: never a new entry. */
    function setUrl(extra) {
        if (!global.history || typeof global.history.replaceState !== 'function') return;
        var q = state.topicId
            ? '?topic=' + state.topicId + (state.stage === 'exercises' ? '&start=exercises' : '') + (extra || '')
            : '';
        try {
            global.history.replaceState(global.history.state, '', global.location.pathname + q + global.location.hash);
        } catch (e) { /* a sandboxed frame may refuse; the page still works */ }
    }

    /** A pointer for the cabinet. Signed-in learners only, keyed by uid. */
    function remember() {
        var id = uid();
        if (!id || !COURSE || !state.topicId) return;
        try {
            global.localStorage.setItem(LAST_PREFIX + id, JSON.stringify({
                v: 1, course: COURSE, topicId: state.topicId, title: state.title || titleOf(state.topicId),
                stage: state.stage === 'exercises' ? 'exercises' : 'overview', at: Date.now()
            }));
        } catch (e) { /* a full quota must never break a lesson */ }
    }

    /** Resolve once `test()` returns something truthy, or null at the deadline. */
    function waitFor(test, ms) {
        return new Promise(function (resolve) {
            var hit = test();
            if (hit) { resolve(hit); return; }
            var done = false;
            var mo = new MutationObserver(function () {
                if (done) return;
                var h = test();
                if (h) { done = true; mo.disconnect(); resolve(h); }
            });
            mo.observe(doc.body || doc.documentElement, { childList: true, subtree: true, attributes: true,
                                                         attributeFilter: ['class', 'hidden'] });
            global.setTimeout(function () {
                if (done) return;
                done = true; mo.disconnect(); resolve(test() || null);
            }, ms);
        });
    }

    /* ------------------------------------------------------------ actions */

    /** Exactly what a tap on the topic's card does — and nothing a tap cannot. */
    function openTopic(id) {
        var el = card(id);
        if (!el || isLocked(el)) return false;
        el.click();
        return true;
    }

    function scrollToEl(el) {
        if (!el) return;
        try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        catch (e) { el.scrollIntoView(); }
    }

    function showTopics() { scrollToEl(doc.getElementById('topics')); }

    /** The topic's own "Mashqlar" stage, through its own button. */
    function openExercises() {
        if (!state.topicId) return false;
        var b = doc.querySelector('#lessonContent [data-uzr-open="exercises"]');
        if (b) { b.click(); return true; }
        return false;
    }

    /**
     * "Orqaga" on a course page. Never history.back(): the entry before this
     * page may be the login screen, a payment page or another site.
     *   topic open  -> the topic list, on this page
     *   topic list  -> the configured parent (the cabinet)
     */
    function back() {
        if (state.topicId) {
            state.topicId = null; state.stage = null; state.title = '';
            setUrl(); emit(); removePager(); showTopics();
            return 'topics';
        }
        if (CFG.back) { global.location.href = CFG.back; return 'parent'; }
        return 'none';
    }

    /* ----------------------------------------------------- page reports */

    function topicOpened(id, title) {
        id = Number(id);
        if (!(id > 0)) return;
        state.topicId = id;
        state.title = title || titleOf(id);
        state.stage = 'overview';
        setUrl(); remember(); renderPager(); emit();
    }

    function exercisesOpened(id) {
        id = Number(id);
        if (!(id > 0)) return;
        if (state.topicId !== id) { state.topicId = id; state.title = titleOf(id); renderPager(); }
        state.stage = 'exercises';
        setUrl(); remember(); emit();
    }

    /** Called by the exercise modal before it follows a quick link. */
    function beforeLeave() {
        if (state.topicId && state.stage === 'exercises') setUrl('&resume=1');
    }

    /* --------------------------------------------------------------- pager */

    function removePager() {
        var old = doc.querySelector('.uzc-pager');
        if (old && old.parentNode) old.parentNode.removeChild(old);
    }

    /** Under the whole topic: after the exercises where a page renders them in
        their own section (A1, A2, B1), else at the end of the topic (B2). */
    function pagerSpot() {
        var lesson = doc.getElementById('lessonContent');
        var quiz = doc.getElementById('quizSection');
        if (lesson && quiz && !lesson.contains(quiz) && quiz.parentNode) {
            return { parent: quiz.parentNode, before: quiz.nextSibling };
        }
        return lesson ? { parent: lesson, before: null } : null;
    }

    function renderPager() {
        if (!state.topicId) return;
        removePager();                  /* first: the old pager may be the spot's anchor */
        var spot = pagerSpot();
        if (!spot) return;
        injectStyles();
        var id = state.topicId;
        var prev = card(id - 1), next = card(id + 1);
        var nav = doc.createElement('nav');
        nav.className = 'uzc-pager';
        nav.setAttribute('aria-label', 'Mavzular bo‘yicha harakat');
        var html = '';
        if (prev) {
            html += '<button type="button" class="uzc-btn" data-uzc="prev"' + (isLocked(prev) ? ' disabled' : '') + '>' +
                    '<span aria-hidden="true">&#8592;</span> Oldingi mavzu</button>';
        }
        html += '<button type="button" class="uzc-btn uzc-list" data-uzc="list">' +
                '<span aria-hidden="true">&#9776;</span> Mavzular ro‘yxati</button>';
        if (next) {
            var locked = isLocked(next);
            html += '<button type="button" class="uzc-btn uzc-next" data-uzc="next"' +
                    (locked ? ' disabled aria-describedby="uzcNextWhy"' : '') + '>' +
                    'Keyingi mavzu <span aria-hidden="true">&#8594;</span></button>' +
                    (locked ? '<p class="uzc-why" id="uzcNextWhy">Keyingi mavzu ' + esc(id) +
                              '-mavzu tugagach ochiladi.</p>' : '');
        }
        nav.innerHTML = html;
        nav.addEventListener('click', function (e) {
            var b = e.target && e.target.closest ? e.target.closest('[data-uzc]') : null;
            if (!b || b.disabled) return;
            var act = b.getAttribute('data-uzc');
            if (act === 'list') { back(); return; }
            openTopic(act === 'prev' ? id - 1 : id + 1);
        });
        spot.parent.insertBefore(nav, spot.before);
    }

    var styled = false;
    function injectStyles() {
        if (styled || doc.getElementById('uzc-style')) { styled = true; return; }
        styled = true;
        var st = doc.createElement('style');
        st.id = 'uzc-style';
        st.textContent =
            '.uzc-pager{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;' +
            'margin:22px 0 6px;padding-top:16px;border-top:1px solid #E6EAF2}' +
            '.uzc-btn{font-family:inherit;font-size:.95rem;font-weight:700;min-height:44px;padding:10px 16px;' +
            'border-radius:12px;border:1px solid #C9D4EE;background:#fff;color:#3F51B5;cursor:pointer;' +
            'display:inline-flex;align-items:center;gap:8px;transition:background .18s,border-color .18s}' +
            '.uzc-btn:hover:not([disabled]){background:#F4F6FF;border-color:#9FAEE0}' +
            '.uzc-btn:focus-visible{outline:3px solid rgba(63,81,181,.35);outline-offset:2px}' +
            '.uzc-btn[disabled]{opacity:.55;cursor:not-allowed}' +
            '.uzc-why{flex-basis:100%;margin:0;text-align:right;font-size:.85rem;color:#6B7688}' +
            '@media(max-width:560px){.uzc-btn{flex:1 1 auto;justify-content:center}' +
            '.uzc-list{order:3;flex-basis:100%}.uzc-why{text-align:center}}';
        (doc.head || doc.documentElement).appendChild(st);
    }

    /* ------------------------------------------------------- deep links */

    function readLink() {
        var p;
        try { p = new URLSearchParams(global.location.search); } catch (e) { return null; }
        var id = parseInt(p.get('topic'), 10);
        if (!(id > 0)) return null;
        return { id: id, start: p.get('start'), resume: p.get('resume') === '1' };
    }

    /**
     * Follow ?topic=N by tapping card N once the page has drawn it unlocked.
     * The first grid a page draws may predate its progress, so a locked card
     * is not final until the deadline; a card still locked then stays shut.
     */
    function follow(link) {
        return waitFor(function () {
            /* the learner opened a topic of their own meanwhile: theirs wins */
            if (state.topicId && state.topicId !== link.id) return 'moved';
            var el = card(link.id);
            /* the grid is drawn and has no such topic: nothing to wait for */
            if (!el && doc.querySelector('[data-topic-id]')) return 'none';
            return el && !isLocked(el) ? el : null;
        }, 12000).then(function (el) {
            if (el === 'moved') return false;
            if (!el || el === 'none') { setUrl(); return false; }        /* not this learner's to open */
            el.click();
            if (link.start !== 'exercises') return true;
            return waitFor(function () {
                return doc.querySelector('#lessonContent [data-uzr-open="exercises"]');
            }, 6000).then(function (b) {
                if (!b) return true;
                b.click();
                if (!link.resume) return true;
                /* back from a quick link: straight into the same exercise */
                return waitFor(function () { return doc.querySelector('.uz-practice-btn'); }, 8000)
                    .then(function (pb) {
                        if (!pb) return true;
                        pb.click();
                        return waitFor(function () {
                            var btns = doc.querySelectorAll('.uz-ask .uz-btn');
                            for (var i = 0; i < btns.length; i++) {
                                if (/Davom/.test(btns[i].textContent || '')) return btns[i];
                            }
                            return null;
                        }, 1500).then(function (cont) { if (cont) cont.click(); setUrl(); return true; });
                    });
            });
        });
    }

    /* ---------------------------------------------- the modal's quick links */

    /**
     * Grammar and vocabulary for the topic being practised, for the exercise
     * modal (exercise-session.js asks for these). Only on course pages: an
     * exam page loads none of this, so an exam never gets a way to the rules.
     */
    function quickLinks(course, topicId) {
        var id = Number(topicId || state.topicId);
        var c = String(course || COURSE).toUpperCase();
        if (!(id > 0) || !c) return [];
        var out = [];
        if (CFG.grammarPage) {
            out.push({ key: 'grammar', icon: '📖', label: 'Grammatika',
                       href: CFG.grammarPage + '?course=' + encodeURIComponent(c) + '&topic=' + id + '&from=exercises' });
        }
        if (CFG.vocabPage) {
            out.push({ key: 'vocab', icon: '🔤', label: 'Lug‘at', href: CFG.vocabPage + '?topic=' + id + '&from=exercises' });
        }
        return out;
    }

    /* ---------------------------------------------------------------- boot */

    function boot() {
        if (!COURSE) return;
        /* a grid redraw (a topic just completed) can unlock the next topic */
        var redraw = null;
        var mo = new MutationObserver(function (list) {
            if (!state.topicId) return;
            for (var i = 0; i < list.length; i++) {
                var added = list[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    if (added[j].nodeType !== 1 || !added[j].hasAttribute('data-topic-id')) continue;
                    global.clearTimeout(redraw);
                    redraw = global.setTimeout(function () {
                        if (doc.querySelector('.uzc-pager')) renderPager();
                    }, 60);
                    return;
                }
            }
        });
        mo.observe(doc.body, { childList: true, subtree: true });

        var link = readLink();
        if (link) follow(link);
        /* back/forward cache: the page comes back as it was; only the URL's
           one-shot resume flag must not outlive the visit that set it */
        global.addEventListener('pageshow', function (e) { if (e.persisted && state.topicId) setUrl(); });
    }

    global.UzCourseNav = {
        topicOpened: topicOpened,
        exercisesOpened: exercisesOpened,
        beforeLeave: beforeLeave,
        current: current,
        openTopic: openTopic,
        openExercises: openExercises,
        showTopics: showTopics,
        back: back,
        isLocked: function (id) { var el = card(id); return !el || isLocked(el); },
        quickLinks: quickLinks,
        readLink: readLink,
        LAST_PREFIX: LAST_PREFIX
    };
    if (!global.UzQuickLinks) global.UzQuickLinks = quickLinks;

    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
    else boot();
})(typeof window !== 'undefined' ? window : this);
