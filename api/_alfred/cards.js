/**
 * cards.js — the messages ALFRED builds from server data.
 *
 * Every value that comes from the database or from a person goes through
 * escapeHtml here. Nothing the model wrote is ever part of a card.
 */
import { LIMITS } from './config.js';
import { escapeHtml as esc } from './telegram.js';
import { DAY_MS, formatDate, formatDateTime } from './terms.js';
import { t } from './texts.js';

export const packsText = (packs, lang) => (packs && packs.length ? packs.join(' + ') : t(lang, 'no_course'));

export function accessText(student, lang) {
    if (student.state === 'unlimited') return t(lang, 'unlimited');
    if (student.state === 'none') return t(lang, 'no_subscription');
    if (student.state === 'expired') return t(lang, 'ended', formatDate(student.endMs));
    return `${t(lang, 'until', formatDate(student.endMs))}, ${t(lang, 'left', student.daysLeft)}`;
}

export const personLine = (student) => `<b>${esc(student.name)}</b> · <code>${esc(student.username)}</code>`;

const briefLine = (student, lang) => `${esc(student.name)} · ${esc(student.username)} · `
    + `${packsText(student.packs, lang)} · ${accessText(student, lang)}`;

/* ---------------------------------------------------------------- student */

export function studentCard(student, lang) {
    const lines = [
        `👤 <b>${esc(student.name)}</b>`,
        `${t(lang, 'login')}: <code>${esc(student.username)}</code>`,
        `${t(lang, 'course')}: ${packsText(student.packs, lang)}`,
        `${t(lang, 'access')}: ${accessText(student, lang)}`
    ];
    if (student.frozen) lines.push(t(lang, 'frozen_since', formatDate(student.frozenMs)));
    if (student.blocked) {
        lines.push(t(lang, student.blockedReason === 'DEVICE_LIMIT_EXCEEDED' ? 'blocked_devices' : 'blocked'));
    }
    lines.push(`${t(lang, 'devices')}: ${student.devices}`);
    if (student.temporaryPassword) lines.push(t(lang, 'password_waiting'));
    return lines.join('\n');
}

export function studentKeyboard(student, lang) {
    const button = (key, op, ...args) => ({ text: t(lang, key, ...args), data: `s:${op}:${student.uid}` });
    return [
        [button('b_add', 'd30', 30), button('b_add', 'd60', 60)],
        [button('b_analytics', 'progress'), student.frozen ? button('b_unfreeze', 'unfreeze') : button('b_freeze', 'freeze')],
        [button('b_password', 'password')],
        [button('b_devices', 'devices')],
        [student.blocked ? button('b_unblock', 'unblock') : button('b_block', 'block'), button('b_delete', 'delete')]
    ];
}

export const cardButton = (uid, lang) => [{ text: t(lang, 'b_card'), data: `s:card:${uid}` }];

/** A short list of people with a button for each. */
export function candidateList(students, lang, { data }) {
    const shown = students.slice(0, LIMITS.candidates);
    const lines = shown.map((student, index) => `${index + 1}. ${briefLine(student, lang)}`);
    if (students.length > shown.length) lines.push(t(lang, 'more_matches', students.length - shown.length));
    const keyboard = shown.map((student, index) => [{
        text: `${index + 1}. ${student.name} · ${student.username}`.slice(0, 60),
        data: data(student, index)
    }]);
    return { html: lines.join('\n'), keyboard };
}

/* ------------------------------------------------------------ operations */

const MAX_NAMED = 25;

/** "Who and what changes", for one student or for a group. */
export function peopleLines(entries, lang, { detail } = {}) {
    if (entries.length === 1) {
        const { student } = entries[0];
        return [`👤 ${personLine(student)}`, ...(detail ? detail(entries[0]) : [])];
    }
    const lines = entries.slice(0, MAX_NAMED).map((entry, index) => {
        const extra = detail ? detail(entry) : [];
        return `${index + 1}. ${esc(entry.student.name)} · <code>${esc(entry.student.username)}</code>${extra.length ? ` · ${extra.join(' · ')}` : ''}`;
    });
    if (entries.length > MAX_NAMED) lines.push(`… +${entries.length - MAX_NAMED}`);
    return lines;
}

export function questionCard(title, lines, notes = []) {
    return [`<b>${title}</b>`, '', ...lines, ...(notes.length ? ['', ...notes] : [])].join('\n');
}

const reasonText = (outcome, lang) => t(lang, `f_${outcome.code || 'failed'}`);

const TITLES = {
    days: (item) => (item.days < 0 ? ['r_days_less', -item.days] : ['r_days', item.days]),
    subscription: (item) => [item.close ? 'r_close' : 'r_subscription']
};
const resultTitle = (item, lang) => t(lang, ...(TITLES[item.op] ? TITLES[item.op](item) : [`r_${item.op}`]));

/** One finished operation on one student. */
export function resultCard(outcome, item, lang) {
    const { target, after, ok } = outcome;
    const who = `👤 ${personLine(after || target)}`;
    if (!ok) {
        return `❌ <b>${t(lang, 'failed')}</b>: ${reasonText(outcome, lang)}\n${who}`;
    }
    const lines = [`✅ <b>${resultTitle(item, lang)}</b>`, who];
    if (item.op === 'password') {
        lines.push(`${t(lang, 'password')}: <code>${esc(outcome.password)}</code>`, '', t(lang, 'password_once'));
    } else if (item.op === 'subscription') {
        lines.push(`${t(lang, 'course')}: ${packsText(after.packs, lang)}`, `${t(lang, 'access')}: ${accessText(after, lang)}`);
    } else if (item.op !== 'delete' && after) {
        const label = after.frozen || after.blocked ? 'subscription' : 'access';
        lines.push(`${t(lang, label)}: ${accessText(after, lang)}`);
        if (item.op === 'days' && after.frozen) lines.push(t(lang, 'n_frozen'));
        if (item.op === 'days' && !after.packs.length) lines.push(t(lang, 'n_no_course'));
    }
    return lines.join('\n');
}

/** Many students: everybody is listed, failures first, none hidden. */
export function manyResultsCard(outcomes, item, lang) {
    const done = outcomes.filter((outcome) => outcome.ok);
    const failed = outcomes.filter((outcome) => !outcome.ok);
    const lines = [
        `<b>${t(lang, 'r_many', done.length, outcomes.length)}</b>`,
        resultTitle(item, lang),
        ''
    ];
    for (const outcome of failed) {
        lines.push(`❌ ${esc(outcome.target.name)} · <code>${esc(outcome.target.username)}</code>: ${reasonText(outcome, lang)}`);
    }
    for (const { target, after } of done) {
        const access = after && after.endMs ? ` · ${t(lang, 'until', formatDate(after.endMs))}` : '';
        lines.push(`✅ ${esc(target.name)} · <code>${esc(target.username)}</code>${access}`);
    }
    return lines.join('\n');
}

/* -------------------------------------------------------------- creation */

export const rowTerm = (row, lang) => (row.endMs ? t(lang, 'until', formatDate(row.endMs)) : t(lang, 'days', row.days));

/** `row.issue` is a [textKey, ...args] pair or null. */
export function previewCard(rows, lang) {
    const ready = rows.filter((row) => !row.issue).length;
    const lines = [`<b>${t(lang, 'preview', rows.length, ready)}</b>`, ''];
    rows.forEach((row, index) => {
        const name = esc(row.name || row.raw);
        if (row.issue) {
            lines.push(`${index + 1}. ⚠️ ${name}: ${t(lang, ...row.issue)}`);
            return;
        }
        lines.push(`${index + 1}. ${name} · <code>${esc(row.login)}</code> · ${packsText(row.packs, lang)} · ${rowTerm(row, lang)}`
            + `${row.partial ? ` · ⚠️ ${t(lang, 'i_partial')}` : ''}`);
    });
    return lines.join('\n');
}

export function newAccountLines(row, lang) {
    const lines = [
        `👤 <b>${esc(row.name)}</b>`,
        `${t(lang, 'login')}: <code>${esc(row.login)}</code>`,
        `${t(lang, 'course')}: ${packsText(row.packs, lang)}`,
        `${t(lang, 'access')}: ${rowTerm(row, lang)}`
    ];
    if (row.partial) lines.push(t(lang, 'n_partial') + (row.percent !== null ? ` (${row.percent}%)` : ''));
    return lines;
}

export function createdCard(outcome, lang) {
    const { after, target, password, ok } = outcome;
    if (!ok) return `❌ <b>${t(lang, 'failed')}</b>: ${reasonText(outcome, lang)}\n👤 ${personLine(target)}`;
    return [
        `✅ <b>${t(lang, 'r_create')}</b>`,
        '',
        `👤 <b>${esc(after.name)}</b>`,
        `${t(lang, 'login')}: <code>${esc(after.username)}</code>`,
        `${t(lang, 'password')}: <code>${esc(password)}</code>`,
        `${t(lang, 'course')}: ${packsText(after.packs, lang)}`,
        `${t(lang, 'access')}: ${accessText(after, lang)}`,
        '',
        t(lang, 'password_once')
    ].join('\n');
}

export function manyCreatedCard(outcomes, lang, sharedPassword) {
    const done = outcomes.filter((outcome) => outcome.ok);
    const lines = [`<b>${t(lang, 'r_many', done.length, outcomes.length)}</b>`, ''];
    for (const outcome of outcomes.filter((o) => !o.ok)) {
        lines.push(`❌ ${esc(outcome.target.name)} · <code>${esc(outcome.target.username)}</code>: ${reasonText(outcome, lang)}`);
    }
    for (const { after, password } of done) {
        lines.push(`✅ ${esc(after.name)} · <code>${esc(after.username)}</code>`
            + `${sharedPassword ? '' : ` · <code>${esc(password)}</code>`} · ${packsText(after.packs, lang)} · ${t(lang, 'until', formatDate(after.endMs))}`);
    }
    if (done.length) {
        lines.push('');
        if (sharedPassword) lines.push(t(lang, 'password_shared', esc(sharedPassword)));
        lines.push(t(lang, 'password_once'));
    }
    return lines.join('\n');
}

/* --------------------------------------------------------------- reports */

const COURSE_CODE = { A1A2: 'a', B1B2: 'b' };
const CODE_COURSE = { a: 'A1A2', b: 'B1B2' };

export const listData = ({ filter, course, days }, page) => `l:${filter}:${COURSE_CODE[course] || '-'}:${days || 0}:${page}`;
export function parseListData(parts) {
    const [filter, course, days, page] = parts;
    return { spec: { filter, course: CODE_COURSE[course] || null, days: Number(days) || null }, page: Number(page) || 0 };
}

function listDetail(student, filter, lang) {
    const course = packsText(student.packs, lang);
    if (filter === 'inactive' || filter === 'never_opened') {
        return `${course} · ${student.lastMs ? t(lang, 'last_seen', formatDate(student.lastMs)) : t(lang, 'never_seen')}`;
    }
    if (filter === 'new') return `${course} · ${t(lang, 'created', formatDate(student.createdMs))}`;
    if (filter === 'frozen' && student.frozenMs) return `${course} · ❄️ ${formatDate(student.frozenMs)}`;
    return `${course} · ${accessText(student, lang)}`;
}

export function listCard(students, spec, days, page, lang) {
    const size = LIMITS.pageSize;
    const last = Math.max(0, Math.ceil(students.length / size) - 1);
    const at = Math.min(Math.max(0, page), last);
    const title = `${t(lang, `l_${spec.filter}`, days)}${spec.course ? ` · ${spec.course}` : ''}`;
    if (!students.length) return { html: `<b>${title}</b>\n${t(lang, 'nobody')}`, keyboard: [] };

    const from = at * size;
    const lines = students.slice(from, from + size).map((student, index) => `${from + index + 1}. ${esc(student.name)} · `
        + `<code>${esc(student.username)}</code> · ${listDetail(student, spec.filter, lang)}`);
    const turn = [];
    if (at > 0) turn.push({ text: '◀️', data: listData(spec, at - 1) });
    if (at < last) turn.push({ text: '▶️', data: listData(spec, at + 1) });
    return {
        html: [`<b>${title}: ${students.length}</b>${last ? ` (${at + 1}/${last + 1})` : ''}`, '', ...lines].join('\n'),
        keyboard: [turn]
    };
}

export function statsCard(counts, analytics, lang) {
    const { users, progress, topics } = analytics;
    const row = (key, value) => `${t(lang, key)}: <b>${value}</b>`;
    const lines = [
        `<b>${t(lang, 'stats_title')}</b>`, '',
        row('s_total', counts.total),
        row('s_active', counts.active),
        row('s_expiring', counts.expiring),
        row('s_expired', counts.expired),
        row('s_none', counts.none),
        row('s_frozen', counts.frozen),
        row('s_blocked', counts.blocked), '',
        `A1A2: ${t(lang, 's_course', counts.courses.A1A2.total, counts.courses.A1A2.active)}`,
        `B1B2: ${t(lang, 's_course', counts.courses.B1B2.total, counts.courses.B1B2.active)}`
        + `${counts.both ? ` (${t(lang, 's_both')}: ${counts.both})` : ''}`, '',
        row('s_new', `${users.new7} / ${users.new30}`),
        row('s_seen', `${users.activeToday} / ${users.active30}`)
    ];
    if (progress?.averageCompletion != null) lines.push(row('s_progress', `${progress.averageCompletion}%`));
    const hard = (topics?.hardest || []).slice(0, 3);
    if (hard.length) {
        lines.push('', `${t(lang, 's_hard')}: ${hard.map((item) => `${item.course} №${item.topic} (${item.averageScore}%)`).join(', ')}`);
    }
    return lines.join('\n');
}

function duration(ms, lang) {
    const minutes = Math.round((Number(ms) || 0) / 60000);
    return t(lang, 'time', Math.floor(minutes / 60), minutes % 60);
}

export function progressCard(student, dashboard, lang) {
    const { stats, courses, certificates, overallProgress, profile } = dashboard;
    const value = (n, suffix = '') => (n == null ? t(lang, 'a_none') : `${n}${suffix}`);
    const lines = [
        `📊 ${personLine(student)}`,
        `${t(lang, 'a_progress')}: <b>${overallProgress}%</b>`, ''
    ];
    for (const course of courses.filter((item) => item.completedTopics > 0 || item.examStatus !== 'not_taken')) {
        const exam = course.examStatus === 'not_taken' ? '' : `, ${t(lang, course.examStatus === 'passed' ? 'a_exam_passed' : 'a_exam_failed')}`;
        lines.push(`${course.code}: ${t(lang, 'a_topics', course.completedTopics, course.totalTopics)}${exam}`);
    }
    const time = stats.learningTime;
    lines.push(
        `${t(lang, 'a_time')}: ${duration(time.today, lang)} / ${duration(time.week, lang)} / ${duration(time.total, lang)}`,
        `${t(lang, 'a_exercises')}: ${value(stats.avgExercise, '%')}`,
        `${t(lang, 'a_speech')}: ${value(stats.avgPronunciation, '%')}`,
        `${t(lang, 'a_words')}: ${stats.wordsLearned || 0}`,
        `${t(lang, 'a_exams')}: ${stats.examsPassed || 0}`
    );
    const numbers = certificates.map((item) => item.number).filter(Boolean);
    if (numbers.length) lines.push(`${t(lang, 'a_certificates')}: ${numbers.map((n) => `<code>${esc(n)}</code>`).join(', ')}`);
    lines.push(`${t(lang, 'a_last')}: ${profile.lastActivity ? formatDateTime(profile.lastActivity) : t(lang, 'never_seen')}`);
    return lines.join('\n');
}

export function certificatesCard(query, results, lang) {
    if (!results.length) return t(lang, 'no_certificates', esc(query));
    const lines = results.slice(0, 20).map((item) => `<code>${esc(item.certificateNumber)}</code> · ${esc(item.course || item.level)} · `
        + `${esc(item.userName || item.username)} · ${formatDate(item.issueDate)}${item.status === 'active' ? '' : ` · ${esc(item.status)}`}`);
    if (results.length > 20) lines.push(`… +${results.length - 20}`);
    return [`<b>${t(lang, 'certificates', esc(query))}</b>`, '', ...lines].join('\n');
}

export function journalCard(items, lang) {
    if (!items.length) return t(lang, 'journal_empty');
    const lines = items.map((item) => {
        const days = item.operation === 'days' ? ` ${item.params?.days > 0 ? '+' : ''}${item.params?.days}` : '';
        return `${item.ok ? '✅' : '❌'} ${formatDateTime(item.createdAt)} · ${t(lang, `j_${item.operation}`)}${days} · `
            + `<code>${esc(item.targetUsername || '—')}</code> · ID ${esc(item.telegramUserId)}`;
    });
    return [`<b>${t(lang, 'journal')}</b>`, '', ...lines].join('\n');
}

/** "Now … / Will be …" under a question about the term. */
export function termChange(student, endMs, lang) {
    const left = Math.max(0, Math.ceil((endMs - Date.now()) / DAY_MS));
    return {
        before: accessText(student, lang),
        after: left > 0 ? `${t(lang, 'until', formatDate(endMs))}, ${t(lang, 'left', left)}` : t(lang, 'ended', formatDate(endMs))
    };
}
