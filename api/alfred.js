import { createHash, timingSafeEqual } from 'node:crypto';
import { readConfig } from './_alfred/config.js';
import { acceptUpdate } from './_alfred/bot.js';
import { readBody } from './_lib/request.js';

/* A list of two hundred students and a slow model answer both fit; the lease
   in _alfred/config.js must stay longer than this. */
export const config = { maxDuration: 120 };

const digest = (value) => createHash('sha256').update(String(value)).digest();

/**
 * Telegram delivers the next message of a chat only after this one has been
 * answered. So the answer goes out first and the command runs behind it, or a
 * batch of forwarded forms would never come together. This is what waitUntil()
 * of @vercel/functions does; where it does not exist (tests, a local server)
 * the command runs before the answer.
 */
function runBehindAnswer(promise) {
    const context = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
    if (typeof context?.waitUntil !== 'function') return false;
    context.waitUntil(promise);
    return true;
}

/**
 * POST /api/alfred — Telegram webhook of ALFRED, the administrator bot.
 *
 * Only Telegram knows the secret that was given to setWebhook, and it sends it
 * with every update. Who may command the bot is decided after that, by the
 * numeric Telegram user id (ALFRED_ALLOWED_USER_IDS) in _alfred/bot.js.
 *
 * Env: ALFRED_TELEGRAM_BOT_TOKEN, ALFRED_TELEGRAM_WEBHOOK_SECRET,
 *      ALFRED_ALLOWED_USER_IDS, OPENAI_API_KEY, ALFRED_OPENAI_MODEL
 * Optional: ALFRED_TEMP_PASSWORD ("random" or a password of 8+ characters),
 *      ALFRED_DRY_RUN ("1": nothing is changed, for trying the bot out)
 */
export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false });
    }

    const settings = readConfig();
    if (settings.problems.length) {
        console.error('[ALFRED_CONFIG] missing or invalid:', settings.problems.join(', '));
    }
    if (!settings.ready) {
        return res.status(503).json({ ok: false });
    }

    const given = req.headers['x-telegram-bot-api-secret-token'];
    if (typeof given !== 'string' || !timingSafeEqual(digest(given), digest(settings.secret))) {
        return res.status(401).json({ ok: false });
    }

    const failed = (error) => console.error('[ALFRED_WEBHOOK]', error?.message || error);
    try {
        const work = await acceptUpdate(await readBody(req), settings);
        if (work) {
            const running = work().catch(failed);
            if (!runBehindAnswer(running)) await running;
        }
    } catch (error) {
        failed(error);
    }
    /* 200 in any case: an update is never worth a second run */
    return res.status(200).json({ ok: true });
}
