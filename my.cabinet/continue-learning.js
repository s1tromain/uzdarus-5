/* ============================================================================
 * continue-learning.js — the cabinet's «O‘qishni davom ettirish» block.
 *
 * It points at where the learner left off, from records that exist and
 * nothing invented:
 *   1. the last topic they opened ON THIS DEVICE — course-nav.js keeps it
 *      under uzdarus:last-topic:<uid> — and that topic's exercise draft;
 *   2. otherwise, the server's own completion record: the first topic not yet
 *      done in the most advanced course in progress.
 * Completion is the profile's (the server's); access is decided by the same
 * helpers the course cards use, passed in as canOpen(), so the block never
 * offers a course the card next to it refuses. The course page then opens a
 * topic only if its own grid has it unlocked. Nothing here saves, completes
 * or unlocks anything, and a draft is described as what it is: answers kept
 * on this device, not on the server.
 * ==========================================================================*/

export const LAST_TOPIC_PREFIX = 'uzdarus:last-topic:';
const ORDER = ['B2', 'B1', 'A2', 'A1'];        /* the most advanced course first */

function readJson(storage, key) {
    try {
        const raw = storage && storage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch (e) {
        return null;
    }
}

/** The exercise draft course pages autosave, if it holds anything yet. */
export function draftSummary(storage, uid, course, topicId) {
    const d = readJson(storage, `uzdarus:exercise-draft:${uid}:${course}:${topicId}:v2`);
    if (!d || typeof d !== 'object' || d.course !== course || Number(d.topicId) !== topicId) return null;
    const checked = d.checked && typeof d.checked === 'object' ? Object.values(d.checked) : [];
    const passed = checked.filter((c) => c && c.passed === true).length;
    const answers = d.answers && typeof d.answers === 'object' ? Object.values(d.answers) : [];
    const typed = answers.some((v) => (Array.isArray(v) ? v.length > 0 : v != null && String(v).trim() !== ''));
    return passed > 0 || typed ? { passed } : null;
}

/** Topic ids a profile's course record marks done — the shapes cabinet.js's
    getCompletedTopicsCount() reads, as ids instead of a count. */
export function completedTopicIds(courseProgress) {
    if (!courseProgress) return null;
    if (Array.isArray(courseProgress)) return courseProgress;
    const list = courseProgress.completedTopics;
    if (Array.isArray(list)) return list;
    const pick = (map, done) => Object.keys(map).filter((k) => done(map[k])).map(Number);
    if (list && typeof list === 'object') {
        return pick(list, (v) => (v && typeof v === 'object' ? Boolean(v.completed) : Boolean(v)));
    }
    const up = courseProgress.userProgress;
    if (up && typeof up === 'object') return pick(up, (v) => Boolean(v && v.completed));
    return null;
}

function firstOpen(done, total) {
    let n = 1;
    while (n <= total && done.includes(n)) n += 1;
    return n <= total ? n : null;
}

/**
 * @param {object} o
 *   uid        the signed-in learner (Firebase uid) — no uid, no block
 *   storage    localStorage (or a stand-in)
 *   totals     { A1: 12, A2: 16, B1: 20, B2: 16 }
 *   completed  (course) => number[] | null   topic ids the SERVER marks done
 *   canOpen    (course) => boolean            the course cards' own access rule
 * @returns {null | { course, topicId, title, stage, draft, source }}
 */
export function pickContinueTarget(o) {
    if (!o || !o.uid) return null;
    const totals = o.totals || {};
    const done = (course) => {
        const list = o.completed(course);
        return Array.isArray(list) ? list.map(Number).filter((n) => Number.isInteger(n) && n > 0) : null;
    };
    const target = (course, topicId, extra) => Object.assign({
        course, topicId, title: '', stage: 'overview', source: 'server',
        draft: draftSummary(o.storage, o.uid, course, topicId)
    }, extra);

    const last = readJson(o.storage, LAST_TOPIC_PREFIX + o.uid);
    if (last && last.v === 1) {
        const course = String(last.course || '').toUpperCase();
        const topicId = Number(last.topicId);
        const total = totals[course] || 0;
        if (total && Number.isInteger(topicId) && topicId >= 1 && topicId <= total && o.canOpen(course)) {
            const finished = done(course) || [];
            if (!finished.includes(topicId)) {
                return target(course, topicId, {
                    title: typeof last.title === 'string' ? last.title.slice(0, 140) : '',
                    stage: last.stage === 'exercises' ? 'exercises' : 'overview',
                    source: 'device'
                });
            }
            /* that topic is done: carry on with the first one that is not */
            const next = firstOpen(finished, total);
            if (next) return target(course, next);
        }
    }

    for (const course of ORDER) {
        const finished = done(course);
        if (!finished || !finished.length || !totals[course] || !o.canOpen(course)) continue;
        const next = firstOpen(finished, totals[course]);
        if (next) return target(course, next);
    }
    return null;
}

/** The course page link: the topic, and its exercises when work is waiting there. */
export function continueHref(coursePage, t) {
    const start = t.draft || t.stage === 'exercises' ? '&start=exercises' : '';
    return `${coursePage}?topic=${t.topicId}${start}`;
}

/**
 * Draw (or remove) the block just before `before` (the dashboard puts it
 * above the subscription card). Text only through textContent: the title
 * comes from storage.
 */
export function renderContinueLearning(before, t, opts) {
    const old = document.getElementById('continueLearning');
    if (old) old.remove();
    if (!before || !before.parentNode || !t) return null;
    const o = opts || {};

    const card = document.createElement('section');
    card.className = 'continue-card';
    card.id = 'continueLearning';
    card.setAttribute('aria-labelledby', 'continueTitle');

    const main = document.createElement('div');
    main.className = 'continue-main';
    const kicker = document.createElement('p');
    kicker.className = 'continue-kicker';
    kicker.textContent = 'O‘qishni davom ettirish';
    const title = document.createElement('h3');
    title.className = 'continue-title';
    title.id = 'continueTitle';
    title.textContent = `${t.course} · ${t.topicId}-mavzu` + (t.title ? `: ${t.title}` : '');
    const meta = document.createElement('p');
    meta.className = 'continue-meta';
    const parts = [];
    if (t.draft && t.draft.passed > 0) {
        parts.push(`Mashqlar: ${t.draft.passed} ta mashq bajarilgan (shu qurilmada saqlangan)`);
    } else if (t.draft) {
        parts.push('Mashqlar boshlangan (javoblar shu qurilmada saqlangan)');
    } else if (t.source === 'device') {
        parts.push(t.stage === 'exercises' ? 'Mashqlar bosqichida to‘xtagansiz' : 'Shu mavzuda to‘xtagansiz');
    } else {
        parts.push('Navbatdagi mavzu');
    }
    if (o.progress) parts.push(`Kurs: ${o.progress.completedTopics}/${o.progress.totalTopics} mavzu`);
    meta.textContent = parts.join(' · ');
    main.append(kicker, title, meta);

    const go = document.createElement('a');
    go.className = 'btn continue-btn';
    go.href = continueHref(o.coursePage, t);
    go.textContent = 'Davom ettirish';

    card.append(main, go);
    before.parentNode.insertBefore(card, before);
    return card;
}
