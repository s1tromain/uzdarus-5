/**
 * config.js — settings and hard limits of ALFRED, the Telegram administrator.
 *
 * Every secret comes from the environment. A setting that is missing or
 * malformed never widens access: without a valid token or webhook secret the
 * bot is off, and without a valid operator list nobody is an operator.
 */
import { randomInt } from 'node:crypto';

export const LIMITS = Object.freeze({
    /* the owner and the director, nobody else */
    operators: 2,

    textLength: 16000,
    /* turning the pages of a list counts too */
    turnsPerMinute: 30,

    aiRounds: 5,
    aiCallsPerDay: 500,
    aiTokensPerDay: 3_000_000,
    /* one answer of the model: longer for a long list, which takes longer to write out */
    aiTimeoutMs: 25000,
    aiTimeoutPerCharMs: 10,
    aiBudgetMs: 80000,

    /* a longer term is always confirmed with a button */
    directDays: 370,
    createPerRequest: 50,
    changePerRequest: 200,
    deletePerRequest: 5,
    candidates: 8,
    pageSize: 20,

    confirmMs: 10 * 60 * 1000,
    contextMs: 30 * 60 * 1000,
    historyMs: 12 * 60 * 60 * 1000,
    historyItems: 14,
    repeatMs: 10 * 60 * 1000,

    /* longer than the function can live (maxDuration in api/alfred.js) */
    leaseMs: 130 * 1000,
    lockWaitMs: 45 * 1000
});

export const DEFAULT_TERM_DAYS = 60;
export const DEFAULT_MODEL = 'gpt-6.2-sol';

/* The platform's usual first password. The learner is made to replace it at
   the first sign-in (forcePasswordChange), so it opens the account once. */
const DEFAULT_PASSWORD = '1234567890';

export function readConfig(env = process.env) {
    const value = (name) => String(env[name] || '').trim();
    const problems = [];

    const token = value('ALFRED_TELEGRAM_BOT_TOKEN');
    if (!/^\d+:[\w-]{20,}$/.test(token)) problems.push('ALFRED_TELEGRAM_BOT_TOKEN');

    const secret = value('ALFRED_TELEGRAM_WEBHOOK_SECRET');
    if (!/^[\w-]{16,256}$/.test(secret)) problems.push('ALFRED_TELEGRAM_WEBHOOK_SECRET');

    const ready = problems.length === 0;

    const ids = [...new Set(value('ALFRED_ALLOWED_USER_IDS').split(/[\s,;]+/).filter(Boolean))];
    const idsValid = ids.length > 0
        && ids.length <= LIMITS.operators
        && ids.every((id) => /^[1-9]\d{3,18}$/.test(id));
    if (!idsValid) problems.push('ALFRED_ALLOWED_USER_IDS');

    const password = value('ALFRED_TEMP_PASSWORD');

    return {
        ready,
        problems,
        token,
        secret,
        operators: new Set(idsValid ? ids : []),
        openaiKey: value('OPENAI_API_KEY'),
        model: value('ALFRED_OPENAI_MODEL') || DEFAULT_MODEL,
        dryRun: /^(1|true|yes|on)$/i.test(value('ALFRED_DRY_RUN')),
        randomPasswords: password.toLowerCase() === 'random',
        sharedPassword: password.length >= 8 && password.toLowerCase() !== 'random'
            ? password
            : DEFAULT_PASSWORD
    };
}

/** The password for one account: the shared one, or ten random digits. */
export function issuePassword(config) {
    if (!config.randomPasswords) return config.sharedPassword;
    let digits = '';
    while (digits.length < 10) digits += randomInt(0, 10);
    return digits;
}
