/**
 * people.js — turning "Aliyev", "ему" or "everybody on A1A2" into accounts.
 *
 * The model only repeats how the operator named a student. Which account that
 * is, is decided here against the database. Whenever more than one account
 * fits, the operator gets buttons; nobody is picked on their behalf.
 */
import { readStudent } from './backend.js';
import { candidateList } from './cards.js';
import { LIMITS } from './config.js';
import { listStudents, loadStudents, matchStudents, mentionOf, namesAnother } from './directory.js';
import { addPending } from './store.js';
import { escapeHtml } from './telegram.js';
import { t } from './texts.js';

/** What the model passes for "him", "ей", "unga", "shu o‘quvchi". */
export const CURRENT = 'CURRENT';

export const asTarget = ({ uid, username, name }) => ({ uid, username, name });

/** The student the conversation is about. */
export function setFocus(turn, student) {
    turn.state.focus = student ? { ...asTarget(student), at: Date.now() } : null;
    turn.state.shown = [];
}

/** Several students on the screen: from now on "him" means nobody in particular. */
export function setShown(turn, students) {
    turn.state.focus = null;
    turn.state.shown = students.slice(0, LIMITS.candidates)
        .map((student) => ({ ...asTarget(student), at: Date.now(), of: students.length }));
}

const isFresh = (item) => Boolean(item) && Date.now() - item.at < LIMITS.contextMs;

/**
 * @returns {{ kind: 'one', student, sure } | { kind: 'many', found, query }
 *         | { kind: 'none', similar, query } | { kind: 'nobody' } | { kind: 'gone' }}
 *   sure: the operator's own words or the current conversation point at exactly
 *   this account
 */
async function resolveOne(turn, reference) {
    if (reference && typeof reference === 'object') {
        const student = await readStudent(reference.uid);
        return student ? { kind: 'one', student, sure: true } : { kind: 'gone' };
    }

    const { focus, shown } = turn.state;
    const query = String(reference || '').trim();

    if (!query || query.toUpperCase() === CURRENT) {
        if (!focus) return { kind: 'nobody' };
        const student = await readStudent(focus.uid);
        if (!student) return { kind: 'none', similar: [], query: focus.name };
        return { kind: 'one', student, sure: isFresh(focus) };
    }

    const students = await loadStudents(turn.operatorId);
    const { found, exact } = matchStudents(query, students);
    if (!found.length) return { kind: 'none', similar: [], query };
    if (!exact) return { kind: 'none', similar: found, query };

    if (found.length > 1) {
        const current = !turn.forwarded && isFresh(focus) && found.find((student) => student.uid === focus.uid);
        return current ? { kind: 'one', student: current, sure: false } : { kind: 'many', found, query };
    }

    const [student] = found;
    const known = [focus, ...shown].some((item) => isFresh(item) && item.uid === student.uid);
    const mention = mentionOf(turn.text, student);
    const meant = mention.length ? matchStudents(mention.join(' '), students).found : [];
    if (meant.length > 1) {
        /* the operator wrote "Aliyev" and the model made one login of it */
        return known ? { kind: 'one', student, sure: false } : { kind: 'many', found: meant, query: mention.join(' ') };
    }
    return { kind: 'one', student, sure: known || mention.length > 0 };
}

/**
 * May a simple operation run without a question? Only when the operator's own
 * message is about this student and names nobody else: the model may have mixed
 * up two people, or the person in the message with the one discussed before.
 */
export async function isCertain(turn, { student, sure }) {
    if (!sure || turn.forwarded) return false;
    return !turn.text || !namesAnother(turn.text, student, await loadStudents(turn.operatorId));
}

/** "Nobody found", with people whose names look alike. */
export async function sayNotFound(turn, query, similar) {
    const { lang } = turn;
    const title = t(lang, 'not_found', escapeHtml(query));
    if (!similar.length) {
        await turn.say(title);
        turn.note('No student with that name or login was found. The operator was told.');
        return;
    }
    const list = candidateList(similar, lang, { data: (student) => `s:card:${student.uid}` });
    await turn.say(`${title}\n\n${t(lang, 'similar')}\n${list.html}`, list.keyboard);
    setShown(turn, similar);
    turn.note(`No student has exactly that name. Similar students shown: ${similar.slice(0, LIMITS.candidates).map((s) => s.username).join(', ')}.`);
}

/**
 * Find everybody an order is about. Returns null after asking the operator a
 * question; `next` is the order itself, continued when a button is pressed.
 * @returns {Promise<null | { entries: {student, sure}[], unresolved: string[] }>}
 */
export async function resolvePeople(turn, references, next) {
    const { lang } = turn;
    const list = (references || []).filter(Boolean);
    const single = list.length <= 1;
    const entries = [];
    const unresolved = [];

    for (const reference of single ? [list[0] || CURRENT] : list) {
        const answer = await resolveOne(turn, reference);

        if (answer.kind === 'one') {
            if (!entries.some((entry) => entry.student.uid === answer.student.uid)) {
                entries.push({ student: answer.student, sure: answer.sure });
            }
            continue;
        }
        if (!single) {
            const why = t(lang, answer.kind === 'many' ? 'unresolved_many' : 'unresolved_none');
            unresolved.push(`• ${escapeHtml(answer.query || reference?.name || reference)}: ${why}`);
            continue;
        }
        if (answer.kind === 'nobody') {
            await turn.say(t(lang, 'who'));
            turn.note('It is not clear which student is meant. The operator was asked for a name.');
            return null;
        }
        if (answer.kind === 'none') {
            await sayNotFound(turn, answer.query, answer.similar);
            return null;
        }
        if (answer.kind === 'gone') {
            await turn.say(`❌ <b>${t(lang, 'failed')}</b>: ${t(lang, 'f_gone')}`);
            turn.note('That account does not exist any more. The operator was told.');
            return null;
        }

        const options = answer.found.slice(0, LIMITS.candidates);
        const id = addPending(turn.state, { op: 'choose', next, options: options.map(asTarget), lang });
        const card = candidateList(answer.found, lang, { data: (student, index) => `y:${id}:${index}` });
        const what = next.op === 'days' ? `<b>${next.days > 0 ? '+' : '−'}${t(lang, 'days', Math.abs(next.days))}</b>\n` : '';
        await turn.say(`${what}${t(lang, 'choose', escapeHtml(answer.query))}\n\n${card.html}`,
            [...card.keyboard, [{ text: t(lang, 'b_cancel'), data: `n:${id}` }]]);
        setShown(turn, options);
        turn.note(`The name fits several students, the operator was asked to choose: ${options.map((s) => s.username).join(', ')}.`);
        return null;
    }

    if (!entries.length) {
        await turn.say(`${t(lang, 'unresolved')}\n${unresolved.join('\n')}`);
        turn.note('None of the named students could be identified. The operator was told.');
        return null;
    }
    return { entries, unresolved };
}

/** Everybody in a list ("all on A1A2 whose access ends this week"), read fresh. */
export async function resolveGroup(turn, group) {
    const { lang } = turn;
    const { students } = await listStudents(turn.operatorId, group, { fresh: true });
    if (!students.length) {
        await turn.say(t(lang, 'group_empty'));
        turn.note('The group is empty. The operator was told.');
        return null;
    }
    if (students.length > LIMITS.changePerRequest) {
        await turn.say(t(lang, 'group_large', students.length, LIMITS.changePerRequest));
        turn.note('The group is too large for one operation. The operator was told.');
        return null;
    }
    return { entries: students.map((student) => ({ student, sure: false })), unresolved: [] };
}
