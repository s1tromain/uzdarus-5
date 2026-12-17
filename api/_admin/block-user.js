import { initAdmin } from '../_firebaseAdmin.js';
import {
    assertMethod,
    handleCors,
    readBody,
    requireSession,
    requireCapability,
    requireManagePermission,
    sendJson,
    safeError
} from '../_lib/request.js';
import { normalizeRole, CAPABILITIES } from '../_lib/roles.js';
import { writeAuditLog } from '../_lib/audit.js';
import { syncPulse } from '../_lib/analytics-store.js';

/** Stored when staff block an account by hand; the device guard has its own reason. */
const MANUAL_BLOCK_REASON = 'ADMIN_BLOCK';

/**
 * POST /api/admin?action=block-user   { userId, note? }
 *
 * The counterpart of unblock-user: the same `blocked` flag every page and the
 * device check already consult, so the learner sees the existing "account is
 * blocked" notice. The subscription is not touched and its days keep running —
 * a pause that preserves them is freeze-account.
 *
 * Learners only. An account that is already blocked is left as it is: writing
 * over it would replace the reason (a device-limit block, for example) with
 * this one.
 */
export default async function handler(req, res) {
    if (handleCors(req, res, ['POST'])) {
        return;
    }

    if (!assertMethod(req, res, 'POST')) {
        return;
    }

    try {
        const session = await requireSession(req);
        const { adminDb, FieldValue } = initAdmin();
        requireCapability(session, CAPABILITIES.USERS_BLOCK);

        const body = await readBody(req);
        const userId = String(body.userId || '').trim();
        const note = String(body.note || '').trim().replace(/\s+/g, ' ').slice(0, 300) || null;

        if (!userId) {
            throw Object.assign(new Error('userId is required'), { statusCode: 400 });
        }

        const targetRef = adminDb.collection('users').doc(userId);

        const outcome = await adminDb.runTransaction(async (transaction) => {
            const targetSnap = await transaction.get(targetRef);

            if (!targetSnap.exists) {
                throw Object.assign(new Error('Target user not found'), { statusCode: 404 });
            }

            const target = targetSnap.data() || {};
            const targetRole = normalizeRole(target.role);
            requireManagePermission(session, targetRole);

            if (targetRole !== 'customer') {
                throw Object.assign(new Error('Only learner accounts can be blocked'), { statusCode: 400 });
            }

            if (target.blocked === true) {
                return { applied: false, username: target.username || null };
            }

            transaction.update(targetRef, {
                blocked: true,
                blockedReason: MANUAL_BLOCK_REASON,
                blockedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: session.uid
            });

            return { applied: true, username: target.username || null };
        });

        if (outcome.applied) {
            await writeAuditLog({
                action: 'block-user',
                actorUid: session.uid,
                actorRole: session.role,
                targetUid: userId,
                targetUsername: outcome.username,
                details: { reason: MANUAL_BLOCK_REASON, note }
            });

            await syncPulse({ adminDb, FieldValue }, userId);
        }

        sendJson(res, 200, { ok: true, blocked: true, applied: outcome.applied });
    } catch (error) {
        safeError(res, error);
    }
}
