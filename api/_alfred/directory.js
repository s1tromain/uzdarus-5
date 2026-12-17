/**
 * directory.js — who is meant, and who belongs to a list.
 *
 * Searching happens here, on the server. The model never receives the student
 * base: it passes a name the operator wrote and gets back the few accounts
 * that match it.
 */
import { readAdmin, toStudent } from './backend.js';
import { sameName } from './applications.js';
import { foldWord, splitWords } from './text.js';
import { DAY_MS } from './terms.js';

/* Long enough for one command that names several students, too short for the next one. */
const CACHE_MS = 3000;
let cached = { at: 0, students: null };

export async function loadStudents(operatorId, { fresh = false } = {}) {
    if (!fresh && cached.students && Date.now() - cached.at < CACHE_MS) return cached.students;
    const data = await readAdmin(operatorId, 'list-users');
    const students = data.users.map((row) => toStudent(row)).filter(Boolean);
    cached = { at: Date.now(), students };
    return students;
}

/** Called after every write, so the next answer is read from the database. */
export function forgetStudents() {
    cached = { at: 0, students: null };
}

/* ------------------------------------------------------------- matching */

const nameKeys = new WeakMap();

function keysOf(student) {
    let keys = nameKeys.get(student);
    if (!keys) {
        keys = {
            words: splitWords(student.name).map(foldWord).filter(Boolean),
            login: foldWord(student.username)
        };
        nameKeys.set(student, keys);
    }
    return keys;
}

/** The same person written twice: the name words in any order and spelling. */
export function nameKey(name) {
    return splitWords(name).map(foldWord).filter(Boolean).slice(0, 2).sort().join(' ');
}

function oneTypoApart(a, b) {
    if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i += 1;
    const rest = (value, skip) => value.slice(i + skip);
    return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1)
        || (a.length === b.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/* 4 the same word · 3 the same word with a case ending · 2 its beginning · 1 one typo */
function wordScore(word, target) {
    if (word === target) return 4;
    if (sameName(word, target)) return 3;
    if (word.length >= 3 && target.startsWith(word)) return 2;
    return oneTypoApart(word, target) ? 1 : 0;
}

function score(words, student) {
    const { words: own, login } = keysOf(student);
    const joined = words.join('');
    if (joined === login) return 5;

    const free = [...own];
    let lowest = 4;
    let missed = 0;
    for (const word of words) {
        let best = 0;
        let at = -1;
        free.forEach((target, index) => {
            const value = wordScore(word, target);
            if (value > best) { best = value; at = index; }
        });
        if (best === 0) { missed += 1; continue; }
        free.splice(at, 1);
        lowest = Math.min(lowest, best);
    }
    /* "Ergashev Ibroxim Aliyevich" still finds "Ergashev Ibroxim" */
    if (missed === 1 && words.length >= 3) return Math.min(lowest, 2);
    if (missed) return joined.length >= 4 && login.startsWith(joined) ? 2 : 0;
    return lowest;
}

/**
 * Students a name or a login can mean: only the best matching tier.
 * @returns {{ found: object[], exact: boolean }}  exact=false when only typos or beginnings match
 */
export function matchStudents(query, students) {
    const raw = String(query || '').trim().toLowerCase().replace(/^@/, '');
    const byLogin = students.filter((student) => student.username === raw);
    if (byLogin.length) return { found: byLogin, exact: true };

    const words = splitWords(raw).map(foldWord).filter((word) => word.length >= 2).slice(0, 6);
    if (!words.length) return { found: [], exact: false };

    let best = 0;
    let found = [];
    for (const student of students) {
        const value = score(words, student);
        if (!value || value < best) continue;
        if (value > best) { best = value; found = []; }
        found.push(student);
    }
    found.sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
    return { found, exact: best >= 3 };
}

/** The words of a text that name this student (or their login). */
export function mentionOf(text, student) {
    const { words: own, login } = keysOf(student);
    const typed = splitWords(text);
    if (String(text).toLowerCase().includes(student.username)) return [student.username];
    return typed.filter((word) => {
        const key = foldWord(word);
        if (key.length < 3) return false;
        return key === login || own.some((target) => target.length >= 3 && wordScore(key, target) >= 3);
    });
}

/* Ergashev, Ergashevga, Алиеву, Каримовой — and ordinary words with the same ending */
const SURNAME_FORM = /(?:ov|ev|ova|eva|skii|skaia|zoda)(?:ga|ni|ning|dan|a|u|oi|im|e)?$/;
const NOT_SURNAMES = new Set(['snova', 'gotov', 'gotova', 'slova', 'slov', 'novoi', 'osnove']);

/** Does the text name anybody who is not this student? */
export function namesAnother(text, student, students) {
    const { words: own, login } = keysOf(student);
    const belongs = (key, words) => words.some((target) => target.length >= 3 && wordScore(key, target) >= 3);
    return splitWords(text).map(foldWord)
        .filter((key) => key.length >= 3 && key !== login && !belongs(key, own))
        .some((key) => (key.length >= 5 && SURNAME_FORM.test(key) && !NOT_SURNAMES.has(key))
            || students.some((other) => keysOf(other).login === key || belongs(key, keysOf(other).words)));
}

/* ---------------------------------------------------------------- lists */

export const FILTERS = [
    'all', 'active', 'expiring', 'expired', 'no_access', 'frozen', 'blocked',
    'inactive', 'never_opened', 'new', 'temporary_password', 'duplicates'
];

const FILTER_DAYS = { expiring: 7, expired: null, inactive: 14, new: 7 };
/* these need the activity data of the second admin endpoint */
const NEEDS_ACTIVITY = new Set(['inactive', 'never_opened', 'new']);

export function usesDays(filter) {
    return filter in FILTER_DAYS;
}

async function withActivity(operatorId, students) {
    const data = await readAdmin(operatorId, 'students-overview');
    const rows = new Map(data.students.map((row) => [row.uid, row]));
    return students.map((student) => ({
        ...student,
        lastMs: rows.get(student.uid)?.lastActivity ?? null,
        createdMs: rows.get(student.uid)?.registeredAt ?? null
    }));
}

const byEnd = (a, b) => (a.endMs || 0) - (b.endMs || 0);

/**
 * @param {{ filter: string, course?: string|null, days?: number|null }} spec
 * @returns {Promise<{ students: object[], days: number|null }>}
 */
export async function listStudents(operatorId, { filter = 'all', course = null, days = null }, options = {}) {
    let students = await loadStudents(operatorId, options);
    if (course) students = students.filter((student) => student.packs.includes(course));
    if (NEEDS_ACTIVITY.has(filter)) students = await withActivity(operatorId, students);

    const now = Date.now();
    const span = usesDays(filter) ? (days || FILTER_DAYS[filter]) : null;
    const since = span ? now - span * DAY_MS : 0;
    const open = (student) => student.state === 'active' || student.state === 'unlimited';

    const rules = {
        all: () => true,
        active: (s) => open(s) && !s.frozen && !s.blocked,
        expiring: (s) => s.state === 'active' && !s.frozen && s.daysLeft <= span,
        expired: (s) => s.state === 'expired' && s.endMs >= since,
        no_access: (s) => s.state === 'none' || s.state === 'expired',
        frozen: (s) => s.frozen,
        blocked: (s) => s.blocked,
        inactive: (s) => open(s) && !s.frozen && (s.lastMs === null || s.lastMs < since),
        never_opened: (s) => s.lastMs === null,
        new: (s) => s.createdMs !== null && s.createdMs >= since,
        temporary_password: (s) => s.temporaryPassword
    };

    if (filter === 'duplicates') {
        const groups = Map.groupBy(students, (student) => nameKey(student.name));
        return { students: [...groups.values()].filter((group) => group.length > 1).flat(), days: null };
    }

    const chosen = students.filter(rules[filter] || rules.all);
    if (filter === 'expiring') chosen.sort(byEnd);
    if (filter === 'expired') chosen.sort((a, b) => byEnd(b, a));
    if (filter === 'new') chosen.sort((a, b) => b.createdMs - a.createdMs);
    if (filter === 'inactive') chosen.sort((a, b) => (a.lastMs || 0) - (b.lastMs || 0));
    return { students: chosen, days: span };
}

/** Numbers for the statistics card, counted from the same rows. */
export function countStudents(students) {
    const count = (test) => students.filter(test).length;
    const open = (s) => s.state === 'active' || s.state === 'unlimited';
    const course = (pack) => ({
        total: count((s) => s.packs.includes(pack)),
        active: count((s) => s.packs.includes(pack) && open(s))
    });
    return {
        total: students.length,
        active: count(open),
        expired: count((s) => s.state === 'expired'),
        none: count((s) => s.state === 'none'),
        frozen: count((s) => s.frozen),
        blocked: count((s) => s.blocked),
        expiring: count((s) => s.state === 'active' && !s.frozen && s.daysLeft <= 7),
        courses: { A1A2: course('A1A2'), B1B2: course('B1B2') },
        both: count((s) => s.packs.length === 2)
    };
}
