/**
 * tools.js — the complete list of things the model may ask the server to do.
 *
 * The model fills in a form; it does not act. Every value is checked here
 * again, every student is looked up by the server, and whether an operation
 * runs or first needs a button is decided in orders.js and creation.js, not
 * by anything the model can write.
 */
import { candidateList } from './cards.js';
import { orderCreation, rowsFromModel } from './creation.js';
import { FILTERS, loadStudents, matchStudents } from './directory.js';
import { placeOrder } from './orders.js';
import { CURRENT, sayNotFound, setShown } from './people.js';
import { showCertificates, showJournal, showList, showStats } from './reports.js';
import { escapeHtml } from './telegram.js';
import { PACKS, endOfDay, normalizePackList, takeTerms, toDays } from './terms.js';
import { t } from './texts.js';

const UNITS = ['day', 'week', 'month', 'year'];
const GROUPS = ['all', 'active', 'expiring', 'expired', 'frozen', 'blocked', 'new'];

/* ------------------------------------------------------------- schemas */
/* Only forms that OpenAI's guide shows for strict tools: "null" in the type list
   of a plain value, anyOf for an object that may be missing. */

const nullable = (schema, description) => ({ ...schema, type: [schema.type, 'null'], description });
const text = (description) => ({ type: 'string', description });
const optionalChoice = (values, description) => ({ type: ['string', 'null'], enum: [...values, null], description });

const STUDENT = text(`The student exactly as the operator named them: name or login, names in the nominative. ${CURRENT} when the operator refers to the student already being discussed (ему, ей, этому ученику, unga, uni, shu o'quvchi).`);
const STUDENTS = {
    type: 'array',
    items: { type: 'string' },
    description: `Each student exactly as the operator named them, or ["${CURRENT}"] for the one being discussed. Empty when "group" is used.`
};
const GROUP = {
    description: 'Only when the operator means a whole category ("всем ученикам A1A2", "barcha muzlatilganlarga"). Otherwise null.',
    anyOf: [{
        type: 'object',
        properties: {
            status: { type: 'string', enum: GROUPS, description: 'active = running access; all = every student' },
            course: optionalChoice(PACKS, 'null = any course'),
            days: nullable({ type: 'integer' }, 'Window for expiring, expired and new; null = default')
        },
        required: ['status', 'course', 'days'],
        additionalProperties: false
    }, { type: 'null' }]
};
const COURSES = { type: 'array', items: { type: 'string', enum: PACKS } };
const TERM = {
    amount: nullable({ type: 'number' }, 'The number as written: "2,5 oylik" is 2.5, "полгода" is 6 with unit month. null when no term is given'),
    unit: optionalChoice(UNITS, 'Unit of amount'),
    until: nullable({ type: 'string' }, 'Only when an end DATE is given: YYYY-MM-DD')
};

function tool(name, description, properties) {
    const all = {
        ...properties,
        more_steps: {
            type: 'boolean',
            description: 'true only if the same request needs ANOTHER tool call or an answer in words after this one; usually false'
        }
    };
    return {
        type: 'function',
        name,
        description,
        strict: true,
        parameters: { type: 'object', properties: all, required: Object.keys(all), additionalProperties: false }
    };
}

export const TOOLS = [
    tool('find_student', 'Find students by name or login and show their cards. Also answers "is there such a student", "until when is his access".', {
        query: text(`Name or login as written, or ${CURRENT}`)
    }),
    tool('list_students', 'Show a list of students by condition.', {
        filter: {
            type: 'string',
            enum: FILTERS,
            description: 'expiring = access ends within "days"; expired = already ended; no_access = no running access; inactive = not studying for "days"; never_opened = never studied; temporary_password = first password not changed yet; duplicates = same names'
        },
        course: optionalChoice(PACKS, 'null = any course'),
        days: nullable({ type: 'integer' }, 'Window in days for expiring, expired, inactive, new; null = default')
    }),
    tool('platform_stats', 'Overall numbers: students in total, with access, by course, frozen, blocked, new, active.', {}),
    tool('student_progress', 'Learning progress of one student: courses, exams, time, exercises, pronunciation.', { student: STUDENT }),
    tool('find_certificates', 'Find certificates by number, student name or login.', { query: text('Certificate number, name or login') }),
    tool('show_journal', 'Show the latest administrative operations done through ALFRED.', {}),
    tool('create_students', 'Create accounts for new students: one or many, all in ONE call.', {
        students: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    name: text('Surname and first name exactly as written in the message, in the same alphabet. Never invent or complete a name'),
                    courses: { ...COURSES, description: 'A1 or A2 = A1A2; B1 or B2 = B1B2. Empty when not stated' },
                    ...TERM,
                    payment_percent: nullable({ type: 'integer' }, 'Paid share if mentioned: 100, 50…; null when not mentioned'),
                    login: nullable({ type: 'string' }, 'Only when the operator dictates a login; normally null, the server makes it')
                },
                required: ['name', 'courses', 'amount', 'unit', 'until', 'payment_percent', 'login'],
                additionalProperties: false
            }
        }
    }),
    tool('change_days', 'Add days to the access term or take days away.', {
        students: STUDENTS,
        group: GROUP,
        direction: { type: 'string', enum: ['add', 'remove'] },
        amount: { type: 'number', description: 'As written: "2,5 oy" is 2.5' },
        unit: { type: 'string', enum: UNITS }
    }),
    tool('set_subscription', 'Change the course, set the access to an exact term or date counted from today, or close the access.', {
        student: STUDENT,
        courses: { ...COURSES, description: 'New course(s); empty when the course stays as it is' },
        course_mode: { type: 'string', enum: ['replace', 'add'], description: 'add = keep the present course and add this one' },
        ...TERM,
        close: { type: 'boolean', description: 'true = end the subscription now' }
    }),
    tool('set_account_state', 'Freeze (pause, days are kept), unfreeze, block or unblock accounts.', {
        students: STUDENTS,
        group: GROUP,
        action: { type: 'string', enum: ['freeze', 'unfreeze', 'block', 'unblock'] },
        reason: nullable({ type: 'string' }, 'Reason if the operator gave one')
    }),
    tool('reset_password', 'Give a student a new temporary password.', { student: STUDENT }),
    tool('clear_devices', 'Unlink the devices of a student.', { student: STUDENT }),
    tool('delete_students', 'Delete accounts for good.', { students: STUDENTS })
];

/* ------------------------------------------------------------ handlers */

/** The model's arguments are wrong: it gets one sentence and may try again. */
class BadArguments extends Error {}
const bad = (message) => { throw new BadArguments(message); };

const textOf = (value, max = 120) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function listOf(value) {
    if (value == null) return [];
    if (!Array.isArray(value)) bad('students must be a list');
    return value.map((item) => textOf(item)).filter(Boolean).slice(0, 60);
}

function groupOf(value) {
    if (value == null) return null;
    if (!GROUPS.includes(value.status)) bad('unknown group status');
    return {
        filter: value.status,
        course: PACKS.includes(value.course) ? value.course : null,
        days: Number.isInteger(value.days) && value.days > 0 ? value.days : null
    };
}

/** { days, endMs } of a term as the model passed it; both null when there is none. */
function termOf({ amount, unit, until }) {
    if (textOf(until)) {
        const end = endOfDay(until);
        return end ? { days: null, endMs: end.getTime() } : bad('"until" must be a future date YYYY-MM-DD, at most three years ahead');
    }
    if (amount == null) return { days: null, endMs: null };
    const days = toDays(amount, unit);
    return days ? { days, endMs: null } : bad('amount and unit do not make a term between 1 day and 3 years');
}

const REDUCE = /(?:убав|убер|уменьш|отним|сними|сократ|минус|kamay|ayir|qisqartir|olib tashla|камай|айир|қисқартир|(?:^|\s)[-–−]\s?\d)/iu;

const HANDLERS = {
    async find_student(turn, { query }) {
        const asked = textOf(query);
        if (!asked || asked.toUpperCase() === CURRENT) return placeOrder(turn, { op: 'card', students: [CURRENT] });
        const { found, exact } = matchStudents(asked, await loadStudents(turn.operatorId));
        if (!found.length || !exact) return sayNotFound(turn, asked, found);
        if (found.length === 1) return placeOrder(turn, { op: 'card', students: [{ uid: found[0].uid }] });

        const card = candidateList(found, turn.lang, { data: (student) => `s:card:${student.uid}` });
        await turn.say(`${t(turn.lang, 'choose', escapeHtml(asked))}\n\n${card.html}`, card.keyboard);
        setShown(turn, found);
        turn.note(`${found.length} students match the name, a list with buttons is shown.`, {
            students: found.slice(0, 8).map((student) => ({ login: student.username, name: student.name }))
        });
        return undefined;
    },

    list_students: (turn, { filter, course, days }) => showList(turn, { filter, course, days }),
    platform_stats: (turn) => showStats(turn),
    student_progress: (turn, { student }) => placeOrder(turn, { op: 'progress', students: [textOf(student)] }),
    find_certificates: (turn, { query }) => (textOf(query) ? showCertificates(turn, textOf(query)) : bad('query is empty')),
    show_journal: (turn) => showJournal(turn),

    async create_students(turn, { students }) {
        if (!Array.isArray(students) || !students.length) bad('the list of students is empty');
        const rows = rowsFromModel(turn, students.map((item) => ({
            name: textOf(item.name),
            packs: normalizePackList(item.courses || []),
            ...termOf(item),
            percent: Number.isInteger(item.payment_percent) ? item.payment_percent : null,
            login: textOf(item.login, 40).toLowerCase() || null
        })));
        if (rows.every((row) => row.invented)) {
            bad('these names are not in the operator\'s message: ask the operator for the surname and first name');
        }
        return orderCreation(turn, rows);
    },

    change_days(turn, { students, group, direction, amount, unit }) {
        const days = toDays(amount, unit) || bad('amount and unit do not make a number of days');
        const add = direction === 'add';
        return placeOrder(turn, {
            op: 'days',
            students: listOf(students),
            group: groupOf(group),
            days: add ? days : -days,
            /* the number and the direction must be in the operator's own words */
            amountSeen: takeTerms(turn.text).days.includes(days) && add && !REDUCE.test(turn.text)
        });
    },

    set_subscription(turn, args) {
        const { days, endMs } = termOf(args);
        const packs = normalizePackList(args.courses || []);
        if (!args.close && !packs.length && days === null && endMs === null) bad('nothing to change: no course, no term, no close');
        return placeOrder(turn, {
            op: 'subscription',
            students: [textOf(args.student)],
            packs,
            addPacks: args.course_mode === 'add',
            days,
            endMs,
            close: args.close === true
        });
    },

    set_account_state(turn, { students, group, action, reason }) {
        if (!['freeze', 'unfreeze', 'block', 'unblock'].includes(action)) bad('unknown action');
        return placeOrder(turn, { op: action, students: listOf(students), group: groupOf(group), reason: textOf(reason, 200) || null });
    },

    reset_password: (turn, { student }) => placeOrder(turn, { op: 'password', students: [textOf(student)] }),
    clear_devices: (turn, { student }) => placeOrder(turn, { op: 'devices', students: [textOf(student)] }),
    delete_students: (turn, { students }) => placeOrder(turn, { op: 'delete', students: listOf(students) })
};

/**
 * Run one tool call.
 * @returns {Promise<{ output: object, finished: boolean }>} `output` goes back to the model
 */
export async function runTool(turn, name, rawArguments) {
    const handler = Object.hasOwn(HANDLERS, name) ? HANDLERS[name] : null;
    if (!handler) return { output: { error: 'no such tool' }, finished: false };

    let args;
    try {
        args = JSON.parse(rawArguments || '{}');
    } catch (error) {
        return { output: { error: 'arguments are not valid JSON' }, finished: false };
    }

    const from = turn.notes.length;
    try {
        await handler(turn, args || {});
    } catch (error) {
        if (error instanceof BadArguments) return { output: { error: error.message }, finished: false };
        throw error;
    }
    const fresh = turn.notes.slice(from);
    return {
        output: {
            shown_to_operator: true,
            result: fresh.map((note) => note.text).join(' '),
            ...(fresh.some((note) => note.data) ? { data: fresh.map((note) => note.data).filter(Boolean) } : {})
        },
        finished: args?.more_steps !== true
    };
}
