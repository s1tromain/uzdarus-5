/**
 * creation.js — new accounts, one or many.
 *
 * One complete request typed by the operator is carried out at once. A list, a
 * forwarded form, an unpaid balance, a namesake or anything the server read
 * differently from the model ends in a preview with a button. An existing
 * login is never overwritten and never silently renamed.
 */
import { identityFrom, isValidLogin, nameInText } from './applications.js';
import {
    cardButton, createdCard, manyCreatedCard, newAccountLines, packsText, accessText, previewCard
} from './cards.js';
import { LIMITS, DEFAULT_TERM_DAYS } from './config.js';
import { loadStudents, nameKey } from './directory.js';
import { createStudent, inParallel } from './operations.js';
import { ask } from './orders.js';
import { asTarget, setFocus, setShown } from './people.js';
import { escapeHtml } from './telegram.js';
import { takePacks, takeTerms } from './terms.js';
import { t } from './texts.js';

const PARALLEL = 4;

/* ----------------------------------------------------------------- rows */

const emptyRow = (raw) => ({
    raw, name: '', login: '', packs: [], days: DEFAULT_TERM_DAYS, endMs: null, percent: null, partial: false,
    sure: false, issue: null
});

/** Rows the form parser found: every value was read from the text itself. */
export function rowsFromForms(forms) {
    return forms.map((form) => {
        const identity = identityFrom(form.name);
        return {
            ...emptyRow(form.name),
            ...identity,
            login: form.login && isValidLogin(form.login) ? form.login : identity.login,
            packs: form.packs,
            days: form.days ?? DEFAULT_TERM_DAYS,
            percent: form.percent,
            partial: form.partial,
            sure: true
        };
    });
}

/**
 * Rows the model reported. Names are looked up in the operator's text again;
 * `sure` also requires that the course and the term in that text are the ones
 * the model passed.
 */
export function rowsFromModel(turn, students) {
    const text = turn.text;
    const context = [text, ...turn.state.history.filter((item) => item.who === 'operator').map((item) => item.text)].join('\n');
    const terms = takeTerms(text).days;
    const { packs: typed } = takePacks(text);

    return students.map((student) => {
        const here = nameInText(student.name, text);
        const found = here || nameInText(student.name, context);
        const row = emptyRow(student.name);
        if (!found) return { ...row, issue: ['i_invented'], invented: true };

        const identity = identityFrom(found);
        const login = student.login && isValidLogin(student.login) && text.toLowerCase().includes(student.login)
            ? student.login
            : identity.login;
        const termSeen = student.days === null ? terms.length === 0 : terms.includes(student.days);
        return {
            ...row,
            ...identity,
            login,
            packs: student.packs,
            days: student.days ?? DEFAULT_TERM_DAYS,
            endMs: student.endMs,
            percent: student.percent,
            partial: student.percent !== null && student.percent < 100,
            sure: Boolean(here) && !student.endMs && termSeen && typed.join() === student.packs.join()
        };
    });
}

const existingLine = (student, lang) => `${escapeHtml(student.name)} · <code>${escapeHtml(student.username)}</code> · `
    + `${packsText(student.packs, lang)} · ${accessText(student, lang)}`;

/** Compare the rows with each other and with the accounts that exist right now. */
async function inspect(turn, rows) {
    const { lang } = turn;
    const students = await loadStudents(turn.operatorId, { fresh: true });
    const byLogin = new Map(students.map((student) => [student.username, student]));
    const byName = new Map(students.map((student) => [nameKey(student.name), student]));
    const seen = new Set();

    for (const row of rows) {
        row.taken = null;
        row.similar = null;
        if (row.invented) continue;
        row.issue = null;
        if (row.words < 2 || !isValidLogin(row.login)) row.issue = ['i_name'];
        else if (seen.has(row.login)) row.issue = ['i_repeat'];
        else if (byLogin.has(row.login)) {
            row.taken = byLogin.get(row.login);
            row.issue = ['i_taken', existingLine(row.taken, lang)];
        } else if (!row.namesake && byName.has(nameKey(row.name))) {
            row.similar = byName.get(nameKey(row.name));
            row.issue = ['i_similar', existingLine(row.similar, lang)];
        } else if (!row.packs.length) row.issue = ['i_course'];
        seen.add(row.login);
    }
    return byLogin;
}

function freeLogin(login, taken) {
    for (let n = 2; n < 100; n += 1) {
        if (!taken.has(`${login}${n}`)) return `${login}${n}`;
    }
    return null;
}

/** What stays in the confirmation: nothing but the values needed to create the account. */
const toItemRow = ({ name, login, packs, days, endMs, percent, partial, words, namesake = false }) => ({
    name, login, packs, days: endMs ? null : days, endMs, percent, partial, words, namesake
});

/* --------------------------------------------------------------- orders */

export async function orderCreation(turn, rows, { confirmed = false } = {}) {
    const { lang } = turn;
    if (rows.length > LIMITS.createPerRequest) {
        await turn.say(t(lang, 'too_many_rows', LIMITS.createPerRequest));
        turn.note('Too many accounts in one request. The operator was told.');
        return undefined;
    }

    const taken = await inspect(turn, rows);
    if (rows.length > 1) return previewMany(turn, rows);

    const [row] = rows;
    if (row.issue && row.issue[0] === 'i_name') {
        await turn.say(t(lang, 'q_full_name'));
        turn.note('No account yet: surname and first name are both needed. The operator was asked.');
        return undefined;
    }

    if (row.taken) {
        const login = freeLogin(row.login, taken);
        const more = row.packs.filter((pack) => !row.taken.packs.includes(pack));
        const extend = row.endMs ? null : { ...asTarget(row.taken), days: row.days, packs: more.length ? more : null };
        const button = more.length ? ['y_open', 'extend', null, more.join(' + '), row.days] : ['y_extend', 'extend', null, row.days];
        await ask(turn, { op: 'create', rows: [toItemRow({ ...row, login, namesake: true })], extend }, {
            title: t(lang, 'n_taken', escapeHtml(row.login)),
            lines: [existingLine(row.taken, lang)],
            notes: [t(lang, 'n_taken_hint')],
            buttons: [extend ? [button] : [], [['y_create_as', null, null, login]]]
        });
        setFocus(turn, row.taken);
        turn.note(`No account created: the login ${row.login} already exists. The operator was shown the existing student.`);
        return undefined;
    }

    const alike = row.similar ? [t(lang, 'n_similar', existingLine(row.similar, lang))] : [];
    const shownRow = toItemRow({ ...row, namesake: Boolean(row.namesake || row.similar) });

    if (!row.packs.length) {
        await ask(turn, { op: 'create', needs: 'course', rows: [shownRow] }, {
            title: t(lang, 'q_course', escapeHtml(row.name)),
            lines: newAccountLines(row, lang).filter((line, index) => index !== 2),
            notes: alike,
            buttons: [[['course_a', 'A1A2'], ['course_b', 'B1B2']], [['both_courses', 'ALL']]]
        });
        turn.note(`No account yet for ${row.login}: the course is missing. The operator was asked to choose it.`);
        return undefined;
    }

    const simple = row.sure && !row.partial && !turn.forwarded && row.days <= LIMITS.directDays;
    if (!row.issue && (confirmed || simple)) {
        return runCreation(turn, { op: 'create', rows: [toItemRow(row)] });
    }

    return ask(turn, { op: 'create', rows: [shownRow] }, {
        title: t(lang, 'q_create'),
        lines: newAccountLines(row, lang),
        notes: alike,
        buttons: [[['y_create', null, 'success']]]
    });
}

async function previewMany(turn, rows) {
    const { lang } = turn;
    const ready = rows.filter((row) => !row.issue);
    const card = previewCard(rows, lang);
    if (!ready.length) {
        await turn.say(card);
        turn.note(`Preview of ${rows.length} applications shown, none can be created: ${issueNote(rows)}.`);
        return undefined;
    }
    await ask(turn, { op: 'create', rows: ready.map(toItemRow) }, {
        title: t(lang, 'preview', rows.length, ready.length),
        lines: card.split('\n').slice(2),
        buttons: [[['y_create_n', null, 'success', ready.length]]]
    });
    if (ready.length < rows.length) turn.note(`Left out: ${issueNote(rows)}.`);
    return undefined;
}

const issueNote = (rows) => rows.filter((row) => row.issue)
    .map((row) => `${row.login || 'unnamed'} (${row.issue[0].slice(2)})`).join(', ');

/* ------------------------------------------------------------ execution */

/**
 * Create the confirmed accounts, a few at a time. Each one is checked on its
 * own: one failure neither stops the others nor hides in their results, and an
 * account that a lost answer had already created is recognised, not repeated.
 */
export async function runCreation(turn, item, messageId = null) {
    const { lang } = turn;
    const outcomes = await inParallel(item.rows, PARALLEL, async (row) => {
        try {
            return await createStudent(turn.ctx, row);
        } catch (error) {
            console.error('[ALFRED_CREATE]', error?.message || 'failed');
            return { ok: false, code: 'unknown', target: { uid: null, username: row.login, name: row.name } };
        }
    });
    const done = outcomes.filter((outcome) => outcome.ok);
    const failed = outcomes.filter((outcome) => !outcome.ok);
    const logins = (list) => list.map((outcome) => outcome.target.username).join(', ');
    turn.wrote += done.length;
    if (done.length) turn.note(`DONE by the server: accounts created: ${logins(done)}.`);
    if (failed.length) turn.note(`NOT created: ${logins(failed)} (${[...new Set(failed.map((o) => o.code))].join(', ')}).`);

    if (outcomes.length === 1) {
        const [outcome] = outcomes;
        if (outcome.ok) setFocus(turn, outcome.after);
        await turn.say(createdCard(outcome, lang), outcome.ok ? [cardButton(outcome.after.uid, lang)] : [], messageId);
    } else {
        setShown(turn, done.map((outcome) => outcome.after));
        await turn.say(manyCreatedCard(outcomes, lang, turn.config.randomPasswords ? null : turn.config.sharedPassword), [], messageId);
    }
}
