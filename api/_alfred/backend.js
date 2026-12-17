/**
 * backend.js — the ONLY door from ALFRED to the platform.
 *
 * Every action goes through the same router and handlers the admin panel uses,
 * with a session of role `admin` whose uid is the operator's Telegram id. So
 * the capability checks, the "who may act upon whom" rule, the parameter
 * checks and the audit log are the panel's own. Actions that are not listed
 * here (roles, maintenance, certificate migration) cannot be reached at all.
 */
import adminRouter from '../admin.js';
import { initAdmin } from '../_firebaseAdmin.js';
import { bindServiceSession } from '../_lib/request.js';
import { normalizeUserDocument, toDate, toPublicUser } from '../_lib/user-helpers.js';
import { DAY_MS } from './terms.js';

const READS = new Set([
    'list-users', 'students-overview', 'student-analytics', 'global-analytics', 'search-certificates'
]);
const WRITES = new Set([
    'create-user', 'delete-user', 'reset-password', 'adjust-subscription-days', 'set-subscription',
    'freeze-account', 'unfreeze-account', 'block-user', 'unblock-user', 'clear-devices'
]);

const ACTION_TIMEOUT_MS = 25000;

/* safeError() flattens an unexpected failure into this one answer, so it does
   not say whether the write happened: the real state has to be read again. */
const FLATTENED_ERROR = 'So‘rovni bajarib bo‘lmadi';

export const actorUid = (operatorId) => `telegram:${operatorId}`;

/** The database could not be read. Nothing was changed. */
export class BackendUnavailable extends Error {}

function withTimeout(promise, ms) {
    let timer;
    const limit = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * Run one admin action.
 * @returns {Promise<{ ok: boolean, status: number, data: object|null, uncertain: boolean }>}
 *   `uncertain`: it failed in a way that does not tell whether anything changed
 */
export async function callAdmin(operatorId, action, { query = {}, body = {} } = {}) {
    const isRead = READS.has(action);
    if (!isRead && !WRITES.has(action)) {
        throw new Error(`ALFRED has no access to "${action}"`);
    }

    const req = {
        method: isRead ? 'GET' : 'POST',
        headers: {},
        query: { ...query, action },
        body: isRead ? undefined : body
    };
    bindServiceSession(req, { uid: actorUid(operatorId), role: 'admin' });

    let status = 0;
    let data = null;
    const res = {
        setHeader() {},
        status(code) { status = code; return res; },
        json(payload) { data = payload; return res; },
        end() { return res; }
    };

    try {
        await withTimeout(adminRouter(req, res), ACTION_TIMEOUT_MS);
    } catch (error) {
        console.error('[ALFRED_BACKEND]', action, error?.message || 'failed');
        status = 0;
        data = null;
    }

    const ok = status === 200 && data?.ok === true;
    const uncertain = !ok && (status === 0 || status >= 500 || data?.error === FLATTENED_ERROR);
    return { ok, status, data, uncertain };
}

/** A read either answers or throws: "no data" is never shown as "nobody". */
export async function readAdmin(operatorId, action, query) {
    const answer = await callAdmin(operatorId, action, { query });
    if (!answer.ok) throw new BackendUnavailable(`${action}: ${answer.status}`);
    return answer.data;
}

/* --------------------------------------------------------------- students */

function accessState(active, endMs, now) {
    if (active && endMs === null) return 'unlimited';
    if (endMs === null) return 'none';
    return active && endMs > now ? 'active' : 'expired';
}

/** One learner the way ALFRED sees them; null for staff and broken documents. */
export function toStudent(row, now = Date.now()) {
    if (!row || row.role !== 'customer') return null;
    const endMs = toDate(row.subscription?.endAt)?.getTime() ?? null;
    const state = accessState(Boolean(row.subscription?.active), endMs, now);
    return {
        uid: row.uid,
        username: row.username,
        name: row.displayName || row.username,
        packs: row.accessPacks || [],
        state,
        endMs,
        daysLeft: state === 'active' ? Math.ceil((endMs - now) / DAY_MS) : 0,
        blocked: Boolean(row.blocked),
        frozen: Boolean(row.frozen),
        frozenMs: row.freeze?.frozenAt ? new Date(row.freeze.frozenAt).getTime() : null,
        devices: row.deviceCount || 0,
        temporaryPassword: Boolean(row.forcePasswordChange)
    };
}

function fromDocument(uid, data) {
    const normalized = normalizeUserDocument(uid, data);
    if (!normalized) return null;
    const student = toStudent(toPublicUser(uid, data));
    return student && { ...student, blockedReason: normalized.blockedReason };
}

async function guardedRead(read) {
    try {
        return await withTimeout(read(), ACTION_TIMEOUT_MS);
    } catch (error) {
        throw new BackendUnavailable(error?.message || 'read failed');
    }
}

/** The learner as stored right now; null when the account is gone or is not a learner's. */
export function readStudent(uid) {
    return guardedRead(async () => {
        const { adminDb } = initAdmin();
        const snap = await adminDb.collection('users').doc(String(uid)).get();
        return snap.exists ? fromDocument(snap.id, snap.data()) : null;
    });
}

/** Who holds this login, and who created the account. */
export function readByLogin(login) {
    return guardedRead(async () => {
        const { adminDb } = initAdmin();
        const snap = await adminDb.collection('users').where('username', '==', login).limit(1).get();
        if (snap.empty) return null;
        const data = snap.docs[0].data();
        const createdAt = toDate(data.createdAt);
        return {
            student: fromDocument(snap.docs[0].id, data),
            createdBy: data.createdBy || null,
            createdMs: createdAt ? createdAt.getTime() : null
        };
    });
}

/** Is the sign-in account still there? Used only to check that a deletion was complete. */
export function signInExists(uid) {
    return guardedRead(async () => {
        const { adminAuth } = initAdmin();
        try {
            await adminAuth.getUser(String(uid));
            return true;
        } catch (error) {
            if (error?.code === 'auth/user-not-found') return false;
            throw error;
        }
    });
}
