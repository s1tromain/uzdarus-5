/**
 * operations.js — carrying one operation out on one student.
 *
 * Every function here follows the same four steps: read the account as it is
 * now, call the platform's own handler, read the account again, write the
 * journal. "Done" therefore means that the server accepted the change AND the
 * change is visible in the database; when the two disagree, or the answer got
 * lost, the outcome says so instead of guessing.
 *
 * Outcome: { ok, code, target, before, after, data }
 *   code (when not ok): gone · changed · already · unlimited · taken · refused
 *                       · failed · unknown · unverified · partial · dry
 */
import {
    BackendUnavailable, actorUid, callAdmin, readByLogin, readStudent, signInExists
} from './backend.js';
import { issuePassword } from './config.js';
import { forgetStudents } from './directory.js';
import { writeJournal } from './store.js';
import { DAY_MS } from './terms.js';

const MINUTE = 60 * 1000;
const near = (a, b) => a !== null && b !== null && Math.abs(a - b) < 5 * MINUTE;

/** Never throws for an unreachable database: "unknown" is an answer too. */
async function readAgain(read) {
    try {
        return { known: true, value: await read() };
    } catch (error) {
        if (error instanceof BackendUnavailable) return { known: false, value: null };
        throw error;
    }
}

function journal(ctx, operation, target, outcome, params) {
    return writeJournal({
        telegramUserId: String(ctx.operatorId),
        updateId: ctx.updateId ?? null,
        operation,
        signature: signatureOf(operation, params),
        targetUid: target.uid || null,
        targetUsername: target.username || null,
        params: params || {},
        ok: outcome.ok,
        code: outcome.code || null
    });
}

/** Two operations with one signature are the same order given twice. */
export function signatureOf(operation, params = {}) {
    return operation === 'days' ? `days:${params.days}` : operation;
}

/**
 * @param {object} ctx      { operatorId, updateId, config }
 * @param {string} operation journal name
 * @param {object} target   { uid, username, name } as confirmed by the operator
 * @param {(before) => ({ action, body, verify, params } | { stop: string })} plan
 */
async function perform(ctx, operation, target, plan) {
    const first = await readAgain(() => readStudent(target.uid));
    const finish = async (outcome, params) => {
        const full = { code: null, before: first.value, after: null, data: null, ...outcome, target };
        await journal(ctx, operation, target, full, params);
        return full;
    };

    if (!first.known) return finish({ ok: false, code: 'failed' });
    const before = first.value;
    if (!before) return finish({ ok: false, code: 'gone' });
    /* the button named a person: it must still be the same one */
    if (before.username !== target.username) return finish({ ok: false, code: 'changed' });

    const step = plan(before);
    if (step.stop) return finish({ ok: false, code: step.stop, after: before }, step.params);
    if (ctx.config.dryRun) return finish({ ok: false, code: 'dry', after: before }, step.params);

    const answer = await callAdmin(ctx.operatorId, step.action, { body: { userId: target.uid, ...step.body } });
    forgetStudents();
    const again = await readAgain(() => readStudent(target.uid));
    const seen = again.known ? Boolean(step.verify(again.value)) : null;

    let outcome;
    if (answer.ok && answer.data.applied === false) outcome = { ok: false, code: 'already' };
    else if (answer.ok) outcome = { ok: seen !== false, code: seen === false ? 'unverified' : null };
    else if (!answer.uncertain) outcome = { ok: false, code: 'refused' };
    else if (seen === true) outcome = { ok: true };
    else outcome = { ok: false, code: seen === null ? 'unknown' : 'failed' };

    return finish({ ...outcome, after: again.value, data: answer.data }, step.params);
}

/* ---------------------------------------------------------- subscription */

/**
 * Where the end date goes. The platform adds days to the stored end date even
 * when it has passed, so an expired learner would stay locked out; for them
 * the days count from today instead, through set-subscription.
 */
export function planDays(student, days, { fromOldDate = false, now = Date.now() } = {}) {
    if (student.state === 'unlimited') return { stop: 'unlimited' };
    if (student.state === 'active' || (fromOldDate && student.endMs !== null)) {
        return { mode: 'shift', endMs: student.endMs + days * DAY_MS };
    }
    if (days < 0) return { stop: 'no_days' };
    return { mode: 'restart', endMs: now + days * DAY_MS };
}

export function changeDays(ctx, target, { days, fromOldDate = false }) {
    return perform(ctx, 'days', target, (before) => {
        const params = { days, fromOldDate };
        const plan = planDays(before, days, { fromOldDate });
        if (plan.stop) return { stop: plan.stop, params };
        return {
            params,
            action: plan.mode === 'shift' ? 'adjust-subscription-days' : 'set-subscription',
            body: plan.mode === 'shift' ? { daysDelta: days } : { active: true, durationDays: days },
            verify: (after) => Boolean(after) && near(after.endMs, plan.endMs)
        };
    });
}

/** Change the course, the end date, or close access. `endMs` null keeps the stored date. */
export function setSubscription(ctx, target, { packs, endMs, close = false }) {
    return perform(ctx, 'subscription', target, (before) => {
        const params = { packs, endMs, close };
        if (close) {
            return { params, action: 'set-subscription', body: { active: false }, verify: (after) => after?.state === 'none' };
        }
        const until = endMs ?? before.endMs;
        if (before.state === 'unlimited' && endMs === null) return { stop: 'unlimited', params };
        return {
            params,
            action: 'set-subscription',
            body: { active: true, endAt: new Date(until).toISOString(), ...(packs ? { accessPacks: packs } : {}) },
            verify: (after) => Boolean(after) && near(after.endMs, until)
                && (!packs || after.packs.join() === packs.join())
        };
    });
}

/* --------------------------------------------------------------- account */

export const ACCOUNT_ACTIONS = {
    freeze: { action: 'freeze-account', done: (s) => s.frozen },
    unfreeze: { action: 'unfreeze-account', done: (s) => !s.frozen },
    block: { action: 'block-user', done: (s) => s.blocked },
    unblock: { action: 'unblock-user', done: (s) => !s.blocked }
};

export function changeAccount(ctx, target, { action, reason = null }) {
    const rule = ACCOUNT_ACTIONS[action];
    return perform(ctx, action, target, (before) => {
        const params = reason ? { reason } : {};
        if (rule.done(before)) return { stop: 'already', params };
        const extra = reason && action === 'freeze' ? { reason } : (reason && action === 'block' ? { note: reason } : {});
        return { params, action: rule.action, body: extra, verify: (after) => Boolean(after) && rule.done(after) };
    });
}

export function clearDevices(ctx, target) {
    return perform(ctx, 'devices', target, (before) => (before.devices === 0 && !before.blocked
        ? { stop: 'already' }
        : {
            action: 'clear-devices',
            body: {},
            verify: (after) => after?.devices === 0 && !after.blocked
        }));
}

/** The password leaves this function only inside the returned outcome. */
export async function resetPassword(ctx, target) {
    const password = issuePassword(ctx.config);
    const outcome = await perform(ctx, 'password', target, () => ({
        action: 'reset-password',
        body: { temporaryPassword: password },
        verify: (after) => after?.temporaryPassword === true
    }));
    return outcome.ok ? { ...outcome, password } : outcome;
}

export async function deleteStudent(ctx, target) {
    const outcome = await perform(ctx, 'delete', target, () => ({
        action: 'delete-user',
        body: {},
        verify: (after) => after === null
    }));
    if (outcome.code === 'dry' || outcome.code === 'gone' || outcome.code === 'changed') return outcome;

    /* the profile and the sign-in account are two records: check the second one */
    const signIn = await readAgain(() => signInExists(target.uid));
    if (outcome.ok && signIn.known && signIn.value) return { ...outcome, ok: false, code: 'partial' };
    return outcome;
}

/* -------------------------------------------------------------- creation */

/**
 * @param {{ name, login, packs, days, endMs }} row  checked by the planner
 */
export async function createStudent(ctx, row) {
    const target = { uid: null, username: row.login, name: row.name };
    const params = { packs: row.packs, days: row.days ?? null, endMs: row.endMs ?? null };
    const finish = async (outcome) => {
        const full = { code: null, before: null, after: null, data: null, ...outcome, target };
        await journal(ctx, 'create', target, full, params);
        return full;
    };
    if (ctx.config.dryRun) return finish({ ok: false, code: 'dry' });

    const startedAt = Date.now();
    const password = issuePassword(ctx.config);
    const answer = await callAdmin(ctx.operatorId, 'create-user', {
        body: {
            username: row.login,
            displayName: row.name,
            temporaryPassword: password,
            role: 'customer',
            accessPacks: row.packs,
            subscriptionActive: true,
            ...(row.endMs ? { subscriptionEndAt: new Date(row.endMs).toISOString() } : { subscriptionDays: row.days })
        }
    });
    forgetStudents();

    if (!answer.ok && !answer.uncertain) {
        return finish({ ok: false, code: answer.status === 409 ? 'taken' : 'refused' });
    }

    const again = await readAgain(() => readByLogin(row.login));
    const found = again.value;
    const ours = Boolean(found?.student)
        && found.createdBy === actorUid(ctx.operatorId)
        && found.createdMs !== null && found.createdMs >= startedAt - MINUTE
        && found.student.packs.join() === row.packs.join()
        && found.student.state === 'active';
    if (ours) {
        target.uid = found.student.uid;
        return { ...(await finish({ ok: true, after: found.student })), password };
    }
    if (!again.known) return finish({ ok: false, code: 'unknown' });
    return finish({ ok: false, code: answer.ok ? 'unverified' : 'failed' });
}

/* ------------------------------------------------------------------ many */

/** Run `work` over all items, a few at a time, keeping the order of results. */
export async function inParallel(items, size, work) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
        while (next < items.length) {
            const index = next;
            next += 1;
            results[index] = await work(items[index], index);
        }
    }));
    return results;
}
