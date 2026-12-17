/**
 * store.js — what ALFRED remembers, in Firestore.
 *
 *   alfredChats/{telegramUserId}            dialogue, current student, open confirmations
 *   alfredChats/{telegramUserId}/updates/*  every webhook update, once
 *   alfredActions/*                         journal of operations
 *   alfredUsage/{day}                       OpenAI calls and tokens
 *
 * No client can read or write any of them: firestore.rules ends with a rule
 * that denies everything not listed. Texts arrive here already masked, and no
 * password is ever passed to this module.
 */
import { randomBytes } from 'node:crypto';
import { initAdmin } from '../_firebaseAdmin.js';
import { LIMITS } from './config.js';
import { DAY_MS, dayKey } from './terms.js';

const ALREADY_EXISTS = 6;
/* Messages sent this close together are one command: a comment with the forms
   forwarded after it, or a long text that Telegram cut in two. */
const SAME_COMMAND_MS = 2000;
/* A command that has waited longer than this has lost the run it belonged to. */
const WAITING_MS = 60 * 1000;
const KEEP_UPDATES_MS = 3 * DAY_MS;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Busy extends Error {}

const emptyState = () => ({
    lang: null, history: [], focus: null, shown: [], pending: {}, used: [], rate: null
});

/** The messages of `list` (sorted by updateId) that belong together with this one. */
function burstOf(list, updateId) {
    const at = list.findIndex((entry) => entry.updateId === updateId);
    if (at < 0) return [];
    const together = (a, b) => a.kind === 'message' && b.kind === 'message'
        && Math.abs(b.sentAt - a.sentAt) <= SAME_COMMAND_MS;
    let from = at;
    let to = at;
    while (from > 0 && together(list[from - 1], list[from])) from -= 1;
    while (to < list.length - 1 && together(list[to], list[to + 1])) to += 1;
    return list.slice(from, to + 1);
}

export function openChat(operatorId) {
    const { adminDb, FieldValue } = initAdmin();
    const chatRef = adminDb.collection('alfredChats').doc(String(operatorId));
    const updates = chatRef.collection('updates');

    const waiting = async () => (await updates.where('state', '==', 'new').get()).docs
        .map((doc) => doc.data())
        .filter((entry) => Date.now() - entry.at < WAITING_MS)
        .sort((a, b) => a.updateId - b.updateId);

    /** @returns {Promise<null | { abandoned: boolean }>} abandoned: the run before this one died */
    function tryLock() {
        return adminDb.runTransaction(async (transaction) => {
            const snap = await transaction.get(chatRef);
            const busy = snap.exists ? snap.data().busy : null;
            if (busy && busy.until > Date.now()) return null;
            transaction.set(chatRef, { busy: { until: Date.now() + LIMITS.leaseMs } }, { merge: true });
            return { abandoned: Boolean(busy) };
        });
    }

    const unlock = () => chatRef.set({ busy: null }, { merge: true });

    return {
        /**
         * Remember the update before doing anything with it.
         * @returns {Promise<boolean>} false when Telegram has sent this very update before
         */
        async register(updateId, entry) {
            try {
                await updates.doc(String(updateId)).create({ ...entry, updateId, state: 'new', at: Date.now() });
                return true;
            } catch (error) {
                if (error?.code !== ALREADY_EXISTS) throw error;
                return false;
            }
        },

        /** The text is dropped as soon as the command has been handled. */
        async finish(updateIds) {
            await Promise.all(updateIds.map((id) => updates.doc(String(id))
                .update({ state: 'done', text: FieldValue.delete(), quoted: FieldValue.delete() })));
        },

        /** Is there a later message of the same command? Then that one will do the work. */
        async hasFollower(updateId) {
            const burst = burstOf(await waiting(), updateId);
            return burst.length > 0 && burst[burst.length - 1].updateId !== updateId;
        },

        /**
         * Wait for this command's turn and take it. One command at a time, in the
         * order they were sent: "him" always means the answer just before.
         * @returns {Promise<null | { burst: object[], abandoned: boolean }>} null: another run has it
         */
        async take(updateId) {
            const giveUpAt = Date.now() + LIMITS.lockWaitMs;
            for (;;) {
                const list = await waiting();
                const [first] = burstOf(list, updateId);
                if (!first) return null;

                const lock = list[0] === first ? await tryLock() : null;
                if (lock) {
                    const burst = burstOf(await waiting(), updateId);
                    if (!burst.length) {
                        await unlock();
                        return null;
                    }
                    await Promise.all(burst.map((entry) => updates.doc(String(entry.updateId)).update({ state: 'taken' })));
                    return { burst, abandoned: lock.abandoned };
                }
                if (Date.now() > giveUpAt) throw new Busy();
                await sleep(400);
            }
        },

        unlock,

        async load() {
            const snap = await chatRef.get();
            const state = { ...emptyState(), ...(snap.exists ? snap.data() : {}) };
            const now = Date.now();
            state.history = state.history.filter((item) => now - item.at < LIMITS.historyMs);
            for (const [id, item] of Object.entries(state.pending)) {
                if (item.expiresAt <= now) delete state.pending[id];
            }
            return state;
        },

        /** Write the dialogue back. With `release` the next command may start. */
        async save(state, { release = false } = {}) {
            const { lang, focus, shown, pending, rate } = state;
            const history = state.history.slice(-LIMITS.historyItems);
            const used = state.used.slice(-30);
            await chatRef.set({
                /* Firestore refuses undefined values; JSON drops them */
                ...JSON.parse(JSON.stringify({ lang, focus, shown, pending, rate, history, used })),
                updatedAt: FieldValue.serverTimestamp(),
                busy: release ? null : { until: Date.now() + LIMITS.leaseMs }
            });
        },

        /** Old update records are only needed while Telegram may repeat them. */
        async sweep() {
            const old = await updates.where('at', '<', Date.now() - KEEP_UPDATES_MS).limit(30).get();
            await Promise.all(old.docs.map((doc) => doc.ref.delete()));
        }
    };
}

/* -------------------------------------------------------- confirmations */

/** Park an operation until its button is pressed. The id is the button's data. */
export function addPending(state, item) {
    const id = randomBytes(9).toString('base64url');
    const open = Object.entries(state.pending).sort((a, b) => a[1].at - b[1].at).slice(-11);
    state.pending = Object.fromEntries(open);
    state.pending[id] = { ...item, at: Date.now(), expiresAt: Date.now() + LIMITS.confirmMs };
    return id;
}

/* --------------------------------------------------------------- journal */

/** One line per operation and student. Best effort, like the platform's audit log. */
export async function writeJournal(entry) {
    try {
        const { adminDb, FieldValue } = initAdmin();
        const clean = JSON.parse(JSON.stringify(entry));
        await adminDb.collection('alfredActions').add({ ...clean, createdAt: FieldValue.serverTimestamp() });
    } catch (error) {
        console.error('[ALFRED_JOURNAL]', entry.operation, error?.message || 'failed');
    }
}

export async function readJournal(limit) {
    const { adminDb } = initAdmin();
    const snap = await adminDb.collection('alfredActions').orderBy('createdAt', 'desc').limit(limit).get();
    return snap.docs.map((doc) => doc.data());
}

/** Who has had this very operation a moment ago? @returns {Promise<(uid: string) => boolean>} */
export async function recentlyDone(signature) {
    try {
        const { adminDb } = initAdmin();
        const since = new Date(Date.now() - LIMITS.repeatMs);
        const snap = await adminDb.collection('alfredActions').where('createdAt', '>=', since).limit(1000).get();
        const targets = new Set(snap.docs.map((doc) => doc.data())
            .filter((item) => item.ok && item.signature === signature).map((item) => item.targetUid));
        return (uid) => targets.has(uid);
    } catch (error) {
        /* not knowing means asking */
        return () => true;
    }
}

/* ----------------------------------------------------------------- usage */

/** May the model be asked again today? */
export async function aiAllowance() {
    const { adminDb } = initAdmin();
    const snap = await adminDb.collection('alfredUsage').doc(dayKey()).get();
    const used = snap.exists ? snap.data() : {};
    return (used.calls || 0) < LIMITS.aiCallsPerDay
        && (used.inputTokens || 0) + (used.outputTokens || 0) < LIMITS.aiTokensPerDay;
}

export async function recordAiUse({ inputTokens = 0, outputTokens = 0 }) {
    const { adminDb, FieldValue } = initAdmin();
    await adminDb.collection('alfredUsage').doc(dayKey()).set({
        calls: FieldValue.increment(1),
        inputTokens: FieldValue.increment(inputTokens),
        outputTokens: FieldValue.increment(outputTokens)
    }, { merge: true });
}
