/**
 * orders.js — from what the operator wants to a question or an action.
 *
 * Runs at once:  adding days to one student with running access, lifting one
 *                freeze or block — and only when the operator's own words name
 *                that student and that number, and nobody has just done it.
 * Needs a button: everything else. A forwarded text, a group, a deletion, a
 *                block, a password, a shorter term or any doubt about who is
 *                meant always ends in a question with the names on it.
 */
import { readAdmin, readStudent } from './backend.js';
import {
    cardButton, manyResultsCard, packsText, peopleLines, personLine, progressCard, questionCard,
    resultCard, studentCard, studentKeyboard, termChange
} from './cards.js';
import { LIMITS } from './config.js';
import {
    ACCOUNT_ACTIONS, changeAccount, changeDays, clearDevices, deleteStudent, inParallel, planDays,
    resetPassword, setSubscription, signatureOf
} from './operations.js';
import { asTarget, isCertain, resolveGroup, resolvePeople, sayNotFound, setFocus, setShown } from './people.js';
import { addPending, recentlyDone } from './store.js';
import { DAY_MS, PACKS, formatDate } from './terms.js';
import { t } from './texts.js';

/* ------------------------------------------------------------- questions */

/** Park the operation and show it with its buttons. `buttons` are rows of [textKey, variant?, style?, ...args]. */
export async function ask(turn, item, { title, lines, notes = [], buttons }) {
    const { lang } = turn;
    const id = addPending(turn.state, { ...item, lang });
    const keyboard = buttons.map((row) => row.map(([key, variant, style, ...args]) => ({
        text: t(lang, key, ...args),
        data: variant ? `y:${id}:${variant}` : `y:${id}`,
        ...(style ? { style } : {})
    })));
    keyboard.push([{ text: t(lang, 'b_cancel'), data: `n:${id}` }]);
    await turn.say(questionCard(title, lines, notes), keyboard);
    turn.note(`NOT done yet, waiting for the operator's button: ${describe(item)}.`);
}

function describe(item) {
    if (item.rows) return `create accounts ${item.rows.map((row) => row.login).join(', ')}`;
    const names = (item.targets || []).slice(0, 5).map((target) => target.username).join(', ');
    const more = (item.targets || []).length > 5 ? ` and ${item.targets.length - 5} more` : '';
    const what = item.op === 'days' ? `${item.days > 0 ? '+' : ''}${item.days} days` : item.op;
    return `${what} for ${names}${more}`;
}

/** Names that could not be identified are shown next to the ones that could. */
const leftOut = (turn, unresolved) => (unresolved.length ? [t(turn.lang, 'unresolved'), ...unresolved] : []);

const failLine = (turn, student, code) => `❌ <b>${t(turn.lang, 'failed')}</b>: ${t(turn.lang, `f_${code}`)}\n👤 ${personLine(student)}`;

async function refuse(turn, student, code) {
    await turn.say(failLine(turn, student, code), [cardButton(student.uid, turn.lang)]);
    setFocus(turn, student);
    turn.note(`Not done for ${student.username}: ${code}. The operator was told.`);
}

/* --------------------------------------------------------------- orders */

async function orderDays(turn, { entries, unresolved }, request) {
    const { lang } = turn;
    const { days, group } = request;
    const planned = entries.map((entry) => ({ ...entry, plan: planDays(entry.student, days) }));
    const done = await recentlyDone(signatureOf('days', { days }));

    if (planned.length === 1 && !unresolved.length && !group) {
        const [{ student, plan }] = planned;
        if (plan.stop) return refuse(turn, student, plan.stop);

        const item = { op: 'days', days, targets: [asTarget(student)] };
        const repeated = done(student.uid);
        const simple = days > 0 && days <= LIMITS.directDays && plan.mode === 'shift';
        if (simple && request.amountSeen && !repeated && !request.ask && await isCertain(turn, planned[0])) {
            return runItem(turn, item);
        }

        const change = termChange(student, plan.endMs, lang);
        const notes = [];
        if (repeated) notes.push(t(lang, 'n_repeat'));
        if (plan.endMs <= Date.now()) notes.push(t(lang, 'n_ends_now'));
        if (student.frozen) notes.push(t(lang, 'n_frozen'));
        if (!student.packs.length) notes.push(t(lang, 'n_no_course'));
        const restart = plan.mode === 'restart';
        const buttons = [[restart ? ['y_restart'] : [days > 0 ? 'y_days' : 'y_days_less']]];
        if (restart && student.endMs !== null && student.endMs + days * DAY_MS > Date.now()) {
            buttons.push([['y_old_date', 'old']]);
        }
        return ask(turn, item, {
            title: restart ? t(lang, 'q_restart', days) : t(lang, days > 0 ? 'q_days' : 'q_days_less', Math.abs(days)),
            lines: [`👤 ${personLine(student)}`, `${t(lang, 'was')}: ${change.before}`, `${t(lang, 'becomes')}: ${change.after}`],
            notes,
            buttons
        });
    }

    /* "everybody" means everybody whose access is running: days for a whole group
       must not open the accounts that have ended, unless the group is exactly those */
    const able = planned.filter(({ plan }) => !plan.stop && (!group || plan.mode === 'shift' || group.filter === 'expired'));
    const others = planned.filter((entry) => !able.includes(entry));
    const unable = group
        ? (others.length ? [t(lang, 'n_group_rest', others.length)] : [])
        : others.map((entry) => `• ${personLine(entry.student)}: ${t(lang, `f_${entry.plan.stop}`)}`);
    const repeated = able.filter((entry) => done(entry.student.uid)).length;
    if (!able.length) {
        await turn.say(unable.join('\n'));
        turn.note('Nothing to change for these students. The operator was told.');
        return undefined;
    }
    return ask(turn, { op: 'days', days, targets: able.map((entry) => asTarget(entry.student)) }, {
        title: `${t(lang, days > 0 ? 'q_days' : 'q_days_less', Math.abs(days))} ${t(lang, 'people', able.length)}`,
        lines: peopleLines(able, lang, {
            detail: ({ student, plan }) => [`${student.endMs === null ? '—' : formatDate(student.endMs)} → ${formatDate(plan.endMs)}`]
        }),
        notes: [
            ...(repeated ? [t(lang, 'n_repeat_many', repeated)] : []),
            ...(group ? unable : leftOut(turn, [...unable, ...unresolved]))
        ],
        buttons: [[[days > 0 ? 'y_days' : 'y_days_less']]]
    });
}

async function orderAccount(turn, { entries, unresolved }, request) {
    const { lang } = turn;
    const { op, reason = null } = request;
    const open = entries.filter((entry) => !ACCOUNT_ACTIONS[op].done(entry.student));

    if (!open.length) {
        if (entries.length === 1) return refuse(turn, entries[0].student, 'already');
        await turn.say(`${t(lang, 'failed')}: ${t(lang, 'f_already')}`);
        turn.note(`Nothing to do: everybody is already in the state "${op}".`);
        return undefined;
    }

    const item = { op, reason, targets: open.map((entry) => asTarget(entry.student)) };
    const gentle = op === 'unfreeze' || op === 'unblock';
    if (gentle && open.length === 1 && entries.length === 1 && !unresolved.length
        && !request.ask && await isCertain(turn, open[0])) {
        return runItem(turn, item);
    }
    return ask(turn, item, {
        title: `${t(lang, `q_${op}`)}${open.length > 1 ? ` ${t(lang, 'people', open.length)}` : ''}`,
        lines: peopleLines(open, lang),
        notes: [t(lang, `n_${op}`), ...leftOut(turn, unresolved)],
        buttons: [[[`b_${op}`, null, op === 'block' ? 'danger' : null]]]
    });
}

async function orderSubscription(turn, { entries }, request) {
    const { lang } = turn;
    const { student } = entries[0];
    const { close = false, days = null } = request;
    const target = [asTarget(student)];

    if (close) {
        if (student.state === 'none') return refuse(turn, student, 'already');
        return ask(turn, { op: 'subscription', close: true, packs: null, endMs: null, targets: target }, {
            title: t(lang, 'q_close'),
            lines: [`👤 ${personLine(student)}`, `${t(lang, 'was')}: ${termChange(student, 0, lang).before}`],
            notes: student.daysLeft ? [t(lang, 'n_close', student.daysLeft)] : [],
            buttons: [[['y_close', null, 'danger']]]
        });
    }

    let packs = request.packs?.length ? request.packs : null;
    if (packs && request.addPacks) packs = PACKS.filter((pack) => packs.includes(pack) || student.packs.includes(pack));
    if (packs && packs.join() === student.packs.join()) packs = null;

    let endMs = request.endMs ?? (days ? Date.now() + days * DAY_MS : null);
    /* a second course must not shorten the term that is already paid for */
    if (request.keepLonger && student.state === 'active') endMs = Math.max(endMs, student.endMs);
    if (!packs && endMs === null) return refuse(turn, student, 'already');
    if (endMs === null && student.state === 'unlimited') return refuse(turn, student, 'unlimited_course');
    if (endMs === null && student.state !== 'active') {
        /* a course without a running term opens nothing: ask for the term */
        return ask(turn, { op: 'subscription', packs, endMs: null, needs: 'term', targets: target }, {
            title: t(lang, 'q_term'),
            lines: [`👤 ${personLine(student)}`, `${t(lang, 'course')}: ${packsText(packs, lang)}`],
            buttons: [[30, 60, 90, 180].map((n) => ['days', String(n), null, n])]
        });
    }

    const change = endMs === null ? null : termChange(student, endMs, lang);
    const before = [packsText(student.packs, lang), termChange(student, 0, lang).before].join(', ');
    const after = [packsText(packs || student.packs, lang), change ? change.after : termChange(student, student.endMs, lang).after].join(', ');
    return ask(turn, { op: 'subscription', packs, endMs, targets: target }, {
        title: t(lang, 'q_subscription'),
        lines: [`👤 ${personLine(student)}`, `${t(lang, 'was')}: ${before}`, `${t(lang, 'becomes')}: ${after}`],
        notes: student.frozen ? [t(lang, 'n_frozen')] : [],
        buttons: [[['y_subscription']]]
    });
}

async function orderOne(turn, { entries }, { op }) {
    const { lang } = turn;
    const { student } = entries[0];
    if (op === 'devices' && !student.devices && !student.blocked) return refuse(turn, student, 'already');
    const note = op === 'password' ? [t(lang, 'n_password')] : (student.blocked ? [t(lang, 'n_devices_blocked')] : []);
    return ask(turn, { op, targets: [asTarget(student)] }, {
        title: t(lang, `q_${op}`),
        lines: peopleLines(entries, lang),
        notes: note,
        buttons: [[[`b_${op}`]]]
    });
}

/** One card and one button per account: there is no button that deletes several. */
async function orderDelete(turn, { entries, unresolved }) {
    const { lang } = turn;
    for (const { student } of entries) {
        await ask(turn, { op: 'delete', targets: [asTarget(student)] }, {
            title: t(lang, 'q_delete'),
            lines: [studentCard(student, lang)],
            notes: [t(lang, 'n_delete')],
            buttons: [[['y_delete', null, 'danger']], ...(student.blocked ? [] : [[['y_block_instead', 'block']]])]
        });
    }
    if (unresolved.length) await turn.say(leftOut(turn, unresolved).join('\n'));
}

async function showCard(turn, { entries }) {
    const student = await readStudent(entries[0].student.uid);
    if (!student) return sayNotFound(turn, entries[0].student.name, []);
    await turn.say(studentCard(student, turn.lang), studentKeyboard(student, turn.lang));
    setFocus(turn, student);
    turn.note(`Student card shown: ${student.username}.`, {
        login: student.username, name: student.name, courses: student.packs, access: student.state,
        access_until: student.endMs ? formatDate(student.endMs) : null, days_left: student.daysLeft,
        frozen: student.frozen, blocked: student.blocked, devices: student.devices
    });
    return undefined;
}

async function showProgress(turn, { entries }) {
    const { student } = entries[0];
    const { dashboard } = await readAdmin(turn.operatorId, 'student-analytics', { uid: student.uid });
    await turn.say(progressCard(student, dashboard, turn.lang), [cardButton(student.uid, turn.lang)]);
    setFocus(turn, student);
    turn.note(`Progress card shown: ${student.username}.`, {
        login: student.username,
        overall_percent: dashboard.overallProgress,
        courses: dashboard.courses.map((c) => ({ course: c.code, topics_done: c.completedTopics, topics: c.totalTopics, exam: c.examStatus })),
        average_exercise: dashboard.stats.avgExercise,
        average_pronunciation: dashboard.stats.avgPronunciation,
        last_activity: dashboard.profile.lastActivity ? formatDate(dashboard.profile.lastActivity) : null
    });
}

const ORDERS = {
    card: showCard,
    progress: showProgress,
    days: orderDays,
    freeze: orderAccount,
    unfreeze: orderAccount,
    block: orderAccount,
    unblock: orderAccount,
    subscription: orderSubscription,
    password: orderOne,
    devices: orderOne,
    delete: orderDelete
};

/**
 * @param {object} request { op, students: (string|{uid})[], group?, ask?, ...details }
 */
export async function placeOrder(turn, request) {
    const { students, group, ...details } = request;
    /* continued by a button later, when the turn no longer knows that this was forwarded */
    const next = { ...details, ask: Boolean(request.ask || turn.forwarded) };
    if (request.op === 'delete' && (students || []).length > LIMITS.deletePerRequest) {
        await turn.say(t(turn.lang, 'too_many_delete', LIMITS.deletePerRequest));
        turn.note('Too many accounts to delete in one message. Nothing was done, the operator was told.');
        return undefined;
    }
    const who = group ? await resolveGroup(turn, group) : await resolvePeople(turn, students, next);
    return who ? ORDERS[request.op](turn, who, request) : undefined;
}

/* ------------------------------------------------------------- execution */

const WORK = {
    days: (ctx, target, item) => changeDays(ctx, target, item),
    subscription: (ctx, target, item) => setSubscription(ctx, target, item),
    password: (ctx, target) => resetPassword(ctx, target),
    devices: (ctx, target) => clearDevices(ctx, target),
    delete: (ctx, target) => deleteStudent(ctx, target)
};
for (const action of Object.keys(ACCOUNT_ACTIONS)) {
    WORK[action] = (ctx, target, item) => changeAccount(ctx, target, { action, reason: item.reason });
}

/** Carry out a confirmed (or directly allowed) operation and report what the server says. */
export async function runItem(turn, item, messageId = null) {
    const { lang } = turn;
    const outcomes = await inParallel(item.targets, 6, async (target) => {
        try {
            return await WORK[item.op](turn.ctx, target, item);
        } catch (error) {
            console.error('[ALFRED_OPERATION]', item.op, error?.message || 'failed');
            return { ok: false, code: 'unknown', target, before: null, after: null };
        }
    });
    const done = outcomes.filter((outcome) => outcome.ok);
    const failed = outcomes.filter((outcome) => !outcome.ok);
    turn.wrote += done.length;
    if (done.length) turn.note(`DONE by the server: ${describe({ ...item, targets: done.map((outcome) => outcome.target) })}.`);
    if (failed.length) {
        turn.note(`NOT done: ${describe({ ...item, targets: failed.map((outcome) => outcome.target) })} (${[...new Set(failed.map((o) => o.code))].join(', ')}).`);
    }

    if (outcomes.length === 1) {
        const [outcome] = outcomes;
        const gone = item.op === 'delete' ? outcome.ok : outcome.code === 'gone';
        setFocus(turn, gone ? null : outcome.target);
        await turn.say(resultCard(outcome, item, lang), gone ? [] : [cardButton(outcome.target.uid, lang)], messageId);
    } else {
        setShown(turn, outcomes.map((outcome) => outcome.target));
        await turn.say(manyResultsCard(outcomes, item, lang), [], messageId);
    }
}
