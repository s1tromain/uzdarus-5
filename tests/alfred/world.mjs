/* ============================================================================
 * The world around ALFRED, replaced for the tests.
 * ----------------------------------------------------------------------------
 * REAL:  api/alfred.js, everything in api/_alfred/ and the admin handlers.
 * FAKE:  Firebase (fake-firebase.mjs), Telegram and OpenAI (global fetch),
 *        Vercel's waitUntil, the clock.
 *
 * Nothing here opens a network connection: a request to any other address
 * makes the test fail. Names, logins and identifiers are invented.
 *
 * The model is scripted: a test says which tool the model would call for a
 * phrase, and checks what the server makes of it. How well a real model reads
 * a phrase can only be seen with a real key.
 * ==========================================================================*/
import { registerHooks } from 'node:module';
import { faults, store } from './fake-firebase.mjs';

registerHooks({
    resolve(specifier, context, nextResolve) {
        const result = nextResolve(specifier, context);
        return /\/api\/_firebaseAdmin\.js$/.test(result.url)
            ? { ...result, url: new URL('./fake-firebase.mjs', import.meta.url).href }
            : result;
    }
});

export { faults, store };

/* -------------------------------------------------------------- results */

let passed = 0;
const failures = [];
export function ok(name, condition, extra = '') {
    if (condition) passed += 1;
    else failures.push(name + (extra ? `\n      ${String(extra).slice(0, 900)}` : ''));
}
export const eq = (name, actual, expected) => ok(name, JSON.stringify(actual) === JSON.stringify(expected),
    `expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`);
export const section = (title) => process.stdout.write(`  ${title}\n`);
export function report(title) {
    process.stdout.write(`\n${title}: ${passed} passed, ${failures.length} failed\n`);
    failures.forEach((item) => process.stdout.write(`  FAIL ${item}\n`));
    process.exit(failures.length ? 1 : 0);
}

process.on('uncaughtException', (error) => {
    ok('the test ran to its end', false, error.stack);
    report('stopped');
});

/* ---------------------------------------------------------------- clock */

const RealDate = Date;
let offset = 0;
globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + offset])); }
    static now() { return RealDate.now() + offset; }
};
export const later = (ms) => { offset += ms; };
export const MINUTE = 60 * 1000;
export const DAY = 24 * 60 * MINUTE;

/* waiting is 30 times shorter than in production */
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (run, ms, ...args) => realTimeout(run, ms / 30, ...args);

/* ------------------------------------------------------------- settings */

export const OWNER = 700000001;
export const DIRECTOR = 700000002;
export const STRANGER = 700000009;
export const PASSWORD = '1234567890';
const TOKEN = '10000000:TEST-ONLY-not-a-real-bot-token';
const SECRET = 'test-only-webhook-secret';
const AI_KEY = 'test-only-openai-key';

export function settings(change = {}) {
    Object.assign(process.env, {
        ALFRED_TELEGRAM_BOT_TOKEN: TOKEN,
        ALFRED_TELEGRAM_WEBHOOK_SECRET: SECRET,
        ALFRED_ALLOWED_USER_IDS: `${OWNER}, ${DIRECTOR}`,
        OPENAI_API_KEY: AI_KEY,
        ALFRED_OPENAI_MODEL: '',
        ALFRED_TEMP_PASSWORD: '',
        ALFRED_DRY_RUN: ''
    }, change);
}

export const logs = [];
for (const kind of ['log', 'error', 'warn', 'info']) {
    console[kind] = (...args) => {
        logs.push(args.map((item) => (item instanceof Error ? item.stack : typeof item === 'string' ? item : JSON.stringify(item))).join(' '));
        if (process.env.SHOW_LOGS) process.stdout.write(`    | ${logs.at(-1)}\n`);
    };
}

/* ------------------------------------------------------------- Telegram */

/** What Telegram does with HTML: the plain text, or an error for broken markup. */
export function readHtml(html) {
    let text = '';
    const open = [];
    const code = [];
    for (const [piece, closing, tag, entity] of String(html).matchAll(/<(\/?)([a-z]+)>|&(lt|gt|amp);|[<>&]|[^<>&]+/g)) {
        if (tag) {
            if (!['b', 'i', 'code'].includes(tag)) throw new Error(`can't parse entities: tag ${tag}`);
            if (closing) {
                const last = open.pop();
                if (!last || last.tag !== tag) throw new Error('can\'t parse entities: unmatched end tag');
                if (tag === 'code') code.push({ type: 'code', offset: last.at, length: text.length - last.at });
            } else {
                if (open.some((item) => item.tag === 'code') || (tag === 'code' && open.length)) {
                    throw new Error('can\'t parse entities: code must stand alone');
                }
                open.push({ tag, at: text.length });
            }
        } else if (entity) text += { lt: '<', gt: '>', amp: '&' }[entity];
        else if (/^[<>&]$/.test(piece)) throw new Error(`can't parse entities: bare ${piece}`);
        else text += piece;
    }
    if (open.length) throw new Error('can\'t parse entities: unclosed tag');
    return { text, entities: code };
}

export const telegram = { calls: [], messages: [], fail: null, nextId: 100 };

const refuse = (status, description, parameters) => new Response(
    JSON.stringify({ ok: false, error_code: status, description, parameters }), { status });

function telegramMethod(method, body) {
    telegram.calls.push({ method, body });
    const error = telegram.fail && telegram.fail(method, body);
    if (error) return refuse(...error);
    if (method !== 'sendMessage' && method !== 'editMessageText') return Response.json({ ok: true, result: true });

    let read;
    try {
        read = body.parse_mode === 'HTML' ? readHtml(body.text) : { text: body.text, entities: [] };
    } catch (broken) {
        ok(`Telegram accepts the markup of: ${body.text.slice(0, 80)}`, false, broken.message);
        return refuse(400, `Bad Request: ${broken.message}`);
    }
    const buttons = (body.reply_markup?.inline_keyboard || []).flat();
    const bad = !read.text.trim() || read.text.length > 4096 || buttons.some((button) => !button.text
        || !button.callback_data || Buffer.byteLength(button.callback_data) > 64
        || (button.style && !['danger', 'success', 'primary'].includes(button.style)));
    if (bad) {
        ok(`Telegram accepts the message: ${read.text.slice(0, 80)}`, false, JSON.stringify(buttons));
        return refuse(400, 'Bad Request: message or keyboard is invalid');
    }

    if (method === 'editMessageText') {
        const message = telegram.messages.find((item) => item.chat === body.chat_id && item.id === body.message_id);
        if (!message) return refuse(400, 'Bad Request: message to edit not found');
        if (message.text === read.text && JSON.stringify(message.buttons) === JSON.stringify(buttons)) {
            return refuse(400, 'Bad Request: message is not modified');
        }
        Object.assign(message, { ...read, buttons, edited: true });
        return Response.json({ ok: true, result: { message_id: message.id } });
    }
    const message = { id: telegram.nextId += 1, chat: body.chat_id, ...read, buttons };
    telegram.messages.push(message);
    return Response.json({ ok: true, result: { message_id: message.id } });
}

/* --------------------------------------------------------------- OpenAI */

export const ai = { queue: [], requests: [], fail: null };
let callNumber = 0;

function schemaError(schema, value, where) {
    if (schema.anyOf) {
        return schema.anyOf.some((option) => !schemaError(option, value, where)) ? null : `${where}: fits no option`;
    }
    const types = [].concat(schema.type);
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
    if (!types.includes(type) && !(type === 'integer' && types.includes('number'))) return `${where}: ${type} instead of ${types}`;
    if (schema.enum && !schema.enum.includes(value)) return `${where}: ${JSON.stringify(value)} is not allowed`;
    if (type === 'array') return value.map((item, index) => schemaError(schema.items, item, `${where}[${index}]`)).find(Boolean);
    if (type !== 'object') return null;
    const names = Object.keys(schema.properties);
    if (schema.additionalProperties !== false || names.join() !== schema.required.join()) return `${where}: not a strict schema`;
    const unknown = Object.keys(value).find((key) => !names.includes(key));
    if (unknown) return `${where}.${unknown}: unknown`;
    return names.map((key) => schemaError(schema.properties[key], value[key], `${where}.${key}`)).find(Boolean);
}

/* a test writes only what matters; the rest is empty, as a strict model would send it */
function filled(schema, value) {
    if (schema.anyOf) return value && filled(schema.anyOf[0], value);
    if (schema.properties && value && typeof value === 'object') {
        const empty = (item) => ({ boolean: false, array: [] }[item.type] ?? null);
        return Object.fromEntries(Object.entries(schema.properties).map(([key, item]) => [key,
            key in value ? filled(item, value[key]) : empty(item)]));
    }
    return Array.isArray(value) && schema.items ? value.map((item) => filled(schema.items, item)) : value;
}

/** The model will call this tool. `raw` skips the schema, as a broken model might. */
export const call = (name, args = {}, { raw = false } = {}) => (request) => {
    const tool = request.tools.find((item) => item.name === name);
    const value = raw || !tool ? args : filled(tool.parameters, args);
    if (!raw && tool) {
        const error = schemaError(tool.parameters, value, name);
        ok(`the scripted call of ${name} fits its schema`, !error, error);
    }
    return { type: 'function_call', id: `fc_${callNumber += 1}`, call_id: `call_${callNumber}`, name,
        arguments: typeof value === 'string' ? value : JSON.stringify(value) };
};
/** The model will answer in words. */
export const words = (text) => () => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
/** Each argument is one answer of the model, in order. */
export const model = (...steps) => { ai.queue.push(...steps); };

function openaiResponse(options) {
    const request = JSON.parse(options.body);
    ai.requests.push(request);
    ok('OpenAI gets the key in the header', options.headers.Authorization === `Bearer ${AI_KEY}`);
    const failure = ai.fail && ai.fail(request);
    if (failure) {
        const [status, error] = failure;
        return new Response(JSON.stringify({ error }), { status });
    }
    const step = ai.queue.shift();
    if (!step) ok('the model is asked only when the test expects it', false, request.input.at(-1).content || request.input.at(-1).output);
    const output = [{ type: 'reasoning', id: `rs_${callNumber}`, summary: [], encrypted_content: 'opaque' },
        (step || words('…'))(request)];
    return Response.json({ id: 'resp_test', status: 'completed', output, usage: { input_tokens: 3000, output_tokens: 200 } });
}

globalThis.fetch = async (url, options = {}) => {
    const address = String(url);
    const prefix = `https://api.telegram.org/bot${TOKEN}/`;
    if (address.startsWith(prefix)) return telegramMethod(address.slice(prefix.length), JSON.parse(options.body));
    if (address === 'https://api.openai.com/v1/responses') return openaiResponse(options);
    ok('no request leaves for another address', false, address);
    throw new TypeError('fetch failed');
};

/* --------------------------------------------------------------- Vercel */

const background = [];
export const vercel = { waitUntil: true };
Object.defineProperty(globalThis, Symbol.for('@vercel/request-context'), {
    value: { get: () => (vercel.waitUntil ? { waitUntil: (promise) => background.push(promise) } : {}) }
});
export async function idle() {
    while (background.length) await Promise.all(background.splice(0));
}

settings();
const { default: webhook } = await import('../../api/alfred.js');

/** One HTTP request to the webhook; resolves with the answer Telegram would get. */
export async function deliver(body, { secret = SECRET, method = 'POST' } = {}) {
    const answer = { status: 200, json: null };
    const res = {
        status(code) { answer.status = code; return res; },
        json(payload) { answer.json = payload; return res; }
    };
    await webhook({ method, headers: secret === null ? {} : { 'x-telegram-bot-api-secret-token': secret }, body }, res);
    return answer;
}

/* ------------------------------------------------------------ operators */

let updateId = 5000;
let messageId = 1;

export function messageUpdate(text, { from = OWNER, forwarded = false, reply = null, chat = null, date = null } = {}) {
    return {
        update_id: updateId += 1,
        message: {
            message_id: messageId += 1,
            from: { id: from, is_bot: false, first_name: 'Operator' },
            chat: chat || { id: from, type: 'private' },
            date: date ?? Math.floor(Date.now() / 1000),
            ...(forwarded ? { forward_origin: { type: 'user', date: 1, sender_user: { id: 5, is_bot: false, first_name: 'Manager' } } } : {}),
            ...(reply ? { reply_to_message: { message_id: reply.id, from: { id: 10000000, is_bot: !reply.human }, text: reply.text, entities: reply.entities } } : {}),
            ...(text === null ? { photo: [{}] } : { text })
        }
    };
}

export const buttonUpdate = (data, message, from = OWNER) => ({
    update_id: updateId += 1,
    callback_query: {
        id: String(updateId),
        from: { id: from, is_bot: false, first_name: 'Operator' },
        message: { message_id: message.id, chat: { id: message.chat, type: 'private' }, date: 1 },
        data
    }
});

/** Everything that appeared or changed in the chats while `work` ran. */
export async function watch(work) {
    const before = new Map(telegram.messages.map((item) => [item.id, item.text]));
    await work();
    await idle();
    return telegram.messages.filter((item) => before.get(item.id) !== item.text);
}

/** The operator sends one message; a second later the chat is quiet again. */
export async function say(text, options = {}) {
    later(5000);
    return watch(() => deliver(messageUpdate(text, options)));
}

/** A comment and forwarded messages, sent in one gesture and delivered one by one. */
export async function forward(texts, { comment = null, ...options } = {}) {
    later(5000);
    const date = Math.floor(Date.now() / 1000);
    const updates = [...(comment ? [messageUpdate(comment, { ...options, date })] : []),
        ...texts.map((text) => messageUpdate(text, { ...options, date, forwarded: true }))];
    return watch(async () => { for (const update of updates) await deliver(update); });
}

/** The newest message that has a button with this label. */
export function findButton(label, chat = OWNER) {
    for (const message of [...telegram.messages].reverse()) {
        const button = message.chat === chat && message.buttons.find((item) => item.text.includes(label));
        if (button) return { message, data: button.callback_data, style: button.style };
    }
    return null;
}

export async function press(label, { from = OWNER } = {}) {
    later(3000);
    const found = findButton(label, from);
    ok(`there is a button "${label}"`, Boolean(found), telegram.messages.at(-1)?.text);
    return found ? watch(() => deliver(buttonUpdate(found.data, found.message, from))) : [];
}

export const textOf = (messages) => messages.map((item) => item.text).join('\n---\n');
export const labels = (messages) => messages.flatMap((item) => item.buttons.map((button) => button.text));

/* ------------------------------------------------------------- students */

const { usernameToEmail } = await import('../../api/_lib/user-helpers.js');
let seeded = 0;

/** A learner the way create-user.js stores one. `days` null: no subscription; 'forever': no end date. */
export function student(name, login, { packs = ['A1A2'], days = 30, role = 'customer', ...fields } = {}) {
    const uid = `seed${String(seeded += 1).padStart(24, '0')}`;
    const active = days !== null;
    store.put(`users/${uid}`, {
        username: login, displayName: name, email: usernameToEmail(login), role,
        blocked: false, blockedReason: null, forcePasswordChange: false, accessPacks: packs, deviceHashes: [],
        subscription: {
            active, tariff: active ? 'PREMIUM' : null,
            startAt: active ? new Date(Date.now() - 5 * DAY) : null,
            endAt: typeof days === 'number' ? new Date(Date.now() + days * DAY) : null
        },
        createdBy: 'seed', createdAt: new Date(Date.now() - 60 * DAY), updatedAt: new Date(),
        ...fields
    });
    store.accounts.set(uid, { uid, email: usernameToEmail(login), password: 'the-learners-own', disabled: false });
    return uid;
}

export const user = (uid) => store.get(`users/${uid}`);
export const byLogin = (login) => store.list('users').find((item) => item.username === login && item.path.split('/').length === 2) || null;
export const daysLeft = (data) => (data?.subscription?.endAt
    ? Math.round(((data.subscription.endAt.toMillis() - Date.now()) / DAY) * 100) / 100 : null);
/* the tests let minutes pass, never hours */
export const about = (actual, expected) => actual !== null && Math.abs(actual - expected) < 0.06;

/** A clean world: no accounts, no chats, no script left over from the previous test. */
export function reset() {
    ok('the model was asked as often as the test expected', ai.queue.length === 0, `${ai.queue.length} answers left`);
    store.clear();
    Object.assign(ai, { queue: [], fail: null });
    Object.assign(telegram, { calls: [], messages: [], fail: null });
    vercel.waitUntil = true;
    later(60 * MINUTE);
    settings();
}

/** Nothing secret in what was sent to the model, stored in the database or written to the log. */
export function checkLeaks() {
    const places = { 'a request to OpenAI': JSON.stringify(ai.requests), 'the log': logs.join('\n') };
    const secrets = { 'the bot token': TOKEN, 'the webhook secret': SECRET, 'the OpenAI key': AI_KEY, 'a password': PASSWORD };
    for (const [place, content] of Object.entries(places)) {
        for (const [what, secret] of Object.entries(secrets)) ok(`${place} does not contain ${what}`, !content.includes(secret));
        ok(`${place} does not contain a phone number`, !/998[\s()-]*\d{2}[\s()-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/.test(content));
    }
}
export const storedOutsideAuth = () => store.dump();
