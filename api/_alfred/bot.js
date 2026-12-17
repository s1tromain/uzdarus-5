/**
 * bot.js — one Telegram update, from the door to the answer.
 *
 * Order matters here: who is writing is checked before anything is stored,
 * the update is registered before anything is done, the operator's turn is
 * awaited before the dialogue is read, and a confirmation is struck off in the
 * database before its operation starts. Together these make every update and
 * every button work at most once, however often Telegram repeats them.
 */
import { announcesForms, isValidLogin, parseApplications } from './applications.js';
import { AiError, think } from './assistant.js';
import { BackendUnavailable, readByLogin } from './backend.js';
import { parseListData, personLine } from './cards.js';
import { LIMITS } from './config.js';
import { orderCreation, rowsFromForms, runCreation } from './creation.js';
import { loadStudents, matchStudents } from './directory.js';
import { placeOrder, runItem } from './orders.js';
import { setFocus } from './people.js';
import { showJournal, showList, showStats } from './reports.js';
import { Busy, openChat } from './store.js';
import { createTelegram, escapeHtml } from './telegram.js';
import { DAY_MS, PACKS } from './terms.js';
import { asForwarded, cleanIncomingText, detectLanguage, maskSensitive } from './text.js';
import { COMMANDS, strangerText, t } from './texts.js';
import { runTool } from './tools.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HISTORY_TEXT = 900;

/* How long to wait for the rest of a command. Forwarded forms arrive one by one,
   and each may have to wake a sleeping copy of this function first. */
const TYPED_WAIT_MS = 900;
const MORE_COMING_MS = 3000;
const moreMayCome = ({ text, forwarded }) => forwarded || text.length > 3000 || announcesForms(text);

/* ---------------------------------------------------------------- input */

const readText = (message) => maskSensitive(cleanIncomingText(message.text || message.caption || '', LIMITS.textLength));

/** "Создай" in reply to a message with an application: the application is part of the command. */
function quotedText(message) {
    const replied = message.reply_to_message;
    return replied?.from && !replied.from.is_bot ? readText(replied) || null : null;
}

/** A reply to one of ALFRED's cards is about the student on that card. */
function loginInReply(message) {
    const replied = message.reply_to_message;
    if (!replied?.from?.is_bot || !replied.text) return null;
    const marked = (replied.entities || [])
        .filter((entity) => entity.type === 'code')
        .map((entity) => replied.text.slice(entity.offset, entity.offset + entity.length))
        .filter((value) => isValidLogin(value) && /[a-z]/.test(value));
    return new Set(marked).size === 1 ? marked[0] : null;
}

/** The parts of an update ALFRED uses; null for everything it does not handle. */
export function readEvent(update) {
    const updateId = update?.update_id;
    if (!Number.isSafeInteger(updateId)) return null;

    const query = update.callback_query;
    const message = query ? query.message : update.message;
    const from = query ? query.from : update.message?.from;
    const chat = message?.chat;
    if (!from || from.is_bot || !chat) return null;

    const event = {
        updateId,
        fromId: String(from.id),
        chatId: chat.id,
        isPrivate: chat.type === 'private' && String(chat.id) === String(from.id),
        messageId: message.message_id
    };
    if (query) return { ...event, kind: 'button', callbackId: query.id, data: String(query.data || ''), text: '' };

    const text = readText(message);
    const forwarded = Boolean(message.forward_origin);
    const command = forwarded ? null : /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]+))?$/i.exec(text);
    return {
        ...event,
        kind: command ? 'command' : 'message',
        command: command ? command[1].toLowerCase() : null,
        argument: command ? (command[2] || '').trim() : '',
        text,
        forwarded,
        replyLogin: loginInReply(message),
        quoted: command ? null : quotedText(message),
        sentAt: (Number(message.date) || 0) * 1000
    };
}

/* ----------------------------------------------------------------- turn */

/** Everything one command needs, and the only way it can speak or remember. */
function openTurn({ event, config, telegram, store, state, parts = [] }) {
    const turn = {
        operatorId: event.fromId,
        chatId: event.chatId,
        config,
        telegram,
        store,
        state,
        parts,
        text: parts.map((part) => part.text).join('\n\n'),
        forwarded: parts.some((part) => part.forwarded),
        ctx: { operatorId: event.fromId, updateId: event.updateId, config },
        lang: state.lang || 'ru',
        notes: [],
        wrote: 0,
        said: 0,

        async say(html, keyboard, messageId) {
            turn.said += 1;
            if (messageId) await telegram.edit(event.chatId, messageId, html, keyboard);
            else await telegram.send(event.chatId, html, keyboard);
        },
        /** A server record: for the model in this turn, for the history afterwards. */
        note(text, data) {
            turn.notes.push({ text, data });
            turn.remember('server', text);
        },
        remember(who, text) {
            turn.log.push({ who, text: String(text).slice(0, HISTORY_TEXT), at: Date.now() });
        },
        log: []
    };
    return turn;
}

function tooFast(state) {
    const now = Date.now();
    const rate = state.rate && now - state.rate.from < 60000 ? state.rate : { from: now, count: 0 };
    rate.count += 1;
    state.rate = rate;
    return rate.count > LIMITS.turnsPerMinute;
}

/* ------------------------------------------------------------- commands */

async function runCommand(turn, name, argument) {
    const { lang } = turn;
    switch (name) {
        case 'start':
        case 'help':
            await turn.say(t(lang, 'help'));
            await turn.telegram.setCommands(turn.chatId, COMMANDS[lang].map(([command, description]) => ({ command, description })));
            return undefined;
        case 'id':
            return turn.say(strangerText(turn.operatorId));
        case 'new':
            Object.assign(turn.state, { history: [], focus: null, shown: [], pending: {} });
            return turn.say(t(lang, 'cleared'));
        case 'stats':
            return showStats(turn);
        case 'journal':
            return showJournal(turn);
        case 'expiring':
            return showList(turn, { filter: 'expiring', course: null, days: Number.parseInt(argument, 10) || null });
        case 'find':
            return argument
                ? runTool(turn, 'find_student', JSON.stringify({ query: argument }))
                : turn.say(t(lang, 'who'));
        default:
            return turn.say(t(lang, 'help'));
    }
}

/* -------------------------------------------------------------- buttons */

const CARD_DAYS = { d30: 30, d60: 60 };
const CARD_ORDERS = new Set(['card', 'progress', 'freeze', 'unfreeze', 'block', 'unblock', 'password', 'devices', 'delete']);

async function pressConfirmed(turn, id, variant, messageId) {
    const { state, telegram, chatId } = turn;
    const item = Object.hasOwn(state.pending, id) ? state.pending[id] : null;
    if (!item) {
        if (state.used.includes(id)) return turn.say(t(turn.lang, 'used_button'));
        return turn.say(t(turn.lang, 'stale_button'), [], messageId);
    }

    /* struck off before it runs: a second press or a repeated update finds nothing */
    delete state.pending[id];
    state.used.push(id);
    await turn.store.save(state);
    turn.lang = item.lang || turn.lang;

    if (item.op === 'choose') {
        const option = item.options[Number(variant)];
        if (!option) return turn.say(t(turn.lang, 'stale_button'), [], messageId);
        await telegram.edit(chatId, messageId, `👤 ${personLine(option)}`);
        return placeOrder(turn, { ...item.next, students: [option] });
    }

    if (item.extend && variant === 'extend') {
        await telegram.edit(chatId, messageId, `👤 ${personLine(item.extend)}`);
        const { days, packs } = item.extend;
        return placeOrder(turn, packs
            ? { op: 'subscription', packs, addPacks: true, days, keepLonger: true, students: [item.extend] }
            : { op: 'days', days, amountSeen: true, students: [item.extend] });
    }

    if (item.needs === 'course') {
        const packs = variant === 'ALL' ? PACKS : PACKS.filter((pack) => pack === variant);
        if (!packs.length) return turn.say(t(turn.lang, 'stale_button'), [], messageId);
        const [row] = item.rows;
        await telegram.edit(chatId, messageId, `👤 <b>${escapeHtml(row.name)}</b> · ${packs.join(' + ')}`);
        return orderCreation(turn, [{ ...row, packs }], { confirmed: true });
    }
    if (item.op === 'create' && item.rows.some((row) => !row.packs.length)) {
        /* "create under another login" was pressed, but the course is still unknown */
        await telegram.edit(chatId, messageId, `👤 ${personLine({ name: item.rows[0].name, username: item.rows[0].login })}`);
        return orderCreation(turn, item.rows, { confirmed: true });
    }

    const ready = { ...item };
    if (item.needs === 'term') {
        const days = Number(variant);
        if (![30, 60, 90, 180].includes(days)) return turn.say(t(turn.lang, 'stale_button'), [], messageId);
        ready.endMs = Date.now() + days * DAY_MS;
    }
    if (variant === 'old') ready.fromOldDate = true;
    if (variant === 'block' && item.op === 'delete') ready.op = 'block';

    await telegram.edit(chatId, messageId, t(turn.lang, 'working')).catch(() => null);
    return ready.op === 'create' ? runCreation(turn, ready, messageId) : runItem(turn, ready, messageId);
}

async function pressButton(turn, data, messageId) {
    const [kind, first = '', ...rest] = data.split(':');

    if (kind === 'y') return pressConfirmed(turn, first, rest[0], messageId);

    if (kind === 'n') {
        if (!Object.hasOwn(turn.state.pending, first)) {
            if (turn.state.used.includes(first)) return turn.say(t(turn.lang, 'used_button'));
            return turn.say(t(turn.lang, 'stale_button'), [], messageId);
        }
        turn.lang = turn.state.pending[first].lang || turn.lang;
        delete turn.state.pending[first];
        turn.state.used.push(first);
        turn.note('The operator pressed Cancel. Nothing was changed.');
        return turn.say(t(turn.lang, 'cancelled'), [], messageId);
    }

    if (kind === 's' && rest[0]) {
        const student = { uid: rest.join(':') };
        if (CARD_DAYS[first]) return placeOrder(turn, { op: 'days', days: CARD_DAYS[first], students: [student], ask: true });
        if (CARD_ORDERS.has(first)) return placeOrder(turn, { op: first, students: [student], ask: true });
    }

    if (kind === 'l') {
        const { spec, page } = parseListData([first, ...rest]);
        return showList(turn, spec, { page, messageId });
    }
    return turn.say(t(turn.lang, 'stale_button'));
}

/* ------------------------------------------------------------- messages */

async function answerMessage(turn) {
    const forms = parseApplications(turn.parts.map((part) => part.text));
    if (forms) {
        /* a pasted Uzbek form says nothing about the language of the person who pasted it */
        turn.lang = turn.state.lang || turn.lang;
        return orderCreation(turn, rowsFromForms(forms.rows));
    }

    try {
        return await think(turn);
    } catch (error) {
        if (!(error instanceof AiError)) throw error;
        turn.note(`The AI service did not answer (${error.kind}).`);

        /* a bare name or login still works without the model */
        const query = turn.text.trim();
        if (!turn.forwarded && query.split(/\s+/).length <= 3) {
            const { found, exact } = matchStudents(query, await loadStudents(turn.operatorId));
            if (found.length && exact) return runTool(turn, 'find_student', JSON.stringify({ query }));
        }
        return turn.say(`${t(turn.lang, `ai_${error.kind}`)}\n${t(turn.lang, 'without_ai')}`);
    }
}

/** What the dialogue remembers of a message: the operator's words and a little of what was forwarded. */
function forHistory(parts) {
    const join = (forwarded) => parts.filter((part) => part.forwarded === forwarded).map((part) => part.text).join('\n');
    const others = join(true).slice(0, 300);
    const own = join(false).slice(0, others ? 400 : 700);
    return [own, others && asForwarded(others)].filter(Boolean).join('\n');
}

async function focusOnReply(turn, login) {
    const found = login ? await readByLogin(login) : null;
    if (found?.student) setFocus(turn, found.student);
}

/* --------------------------------------------------------------- update */

async function answerEvent(turn, event, burst) {
    if (tooFast(turn.state)) return turn.say(t(turn.lang, 'too_many'));
    if (event.kind === 'button') return pressButton(turn, event.data, event.messageId);
    if (event.kind === 'command') return runCommand(turn, event.command, event.argument);
    if (!turn.parts.length) return turn.say(t(turn.lang, 'text_only'));
    if (turn.text.length > LIMITS.textLength) return turn.say(t(turn.lang, 'too_long'));
    await focusOnReply(turn, burst.map((entry) => entry.replyLogin).find(Boolean));
    turn.remember('operator', forHistory(turn.parts));
    return answerMessage(turn);
}

/** @returns {Promise<number[]>} the updates this run has dealt with */
async function handleEvent(job) {
    const { event, config, telegram, store } = job;

    if (event.kind === 'button') await telegram.answer(event.callbackId);
    if (event.kind === 'message') {
        telegram.typing(event.chatId);
        await sleep(moreMayCome(event) ? MORE_COMING_MS : TYPED_WAIT_MS);
        if (await store.hasFollower(event.updateId)) return [];
    }

    const taken = await store.take(event.updateId);
    if (!taken) return [];
    job.locked = true;

    const { burst, abandoned } = taken;
    const state = await store.load();
    const parts = burst.filter((entry) => entry.kind === 'message').flatMap(({ text, forwarded, quoted }) => [
        ...(quoted ? [{ text: quoted, forwarded: true }] : []),
        ...(text ? [{ text, forwarded }] : [])
    ]);
    const turn = openTurn({ event, config, telegram, store, state, parts });
    const own = parts.filter((part) => !part.forwarded).map((part) => part.text).join('\n');
    turn.lang = detectLanguage(event.kind === 'command' ? event.argument : own) || state.lang || 'ru';
    if (abandoned) await telegram.send(event.chatId, t(turn.lang, 'interrupted'));

    await settle(job, turn, () => answerEvent(turn, event, burst));
    return burst.map((entry) => entry.updateId);
}

/** Run the command, then always write the dialogue back and free the operator's lock. */
async function settle(job, turn, work) {
    const { state, store } = turn;
    try {
        await work();
    } catch (error) {
        await reportFailure(turn, error).catch(() => null);
    }
    state.lang = turn.lang;
    state.history.push(...turn.log);
    try {
        await store.save(state, { release: true });
        job.locked = false;
    } catch (error) {
        /* the answer is already on the screen; only the memory of it is lost */
        console.error('[ALFRED_SAVE]', error?.message || error);
    }
}

/** Firestore failures carry a numeric gRPC code. */
const isDatabaseError = (error) => error instanceof BackendUnavailable || Number.isInteger(error?.code);

async function reportFailure(turn, error) {
    const key = isDatabaseError(error) ? 'db_down' : 'crashed';
    console.error('[ALFRED_FAILED]', key, error?.message || error);
    turn.note(key === 'db_down' ? 'The database did not answer, the command was not completed.' : 'The command broke off with an internal error.');
    await turn.say(t(turn.lang, key));
}

async function runJob(job) {
    const { event, telegram } = job;
    let handled = [event.updateId];
    try {
        handled = await handleEvent(job);
    } catch (error) {
        const busy = error instanceof Busy;
        console.error('[ALFRED_UPDATE]', busy ? 'busy' : error?.message || error);
        const lang = detectLanguage(event.text) || 'ru';
        await telegram.send(event.chatId, t(lang, busy ? 'busy' : 'db_down')).catch(() => null);
    }
    if (job.locked) await job.store.unlock().catch(() => null);
    await job.store.finish(handled).catch(() => null);
    if (event.updateId % 25 === 0) await job.store.sweep().catch(() => null);
}

/**
 * At the door: who is it, and is it new?
 * @returns {Promise<null | (() => Promise<void>)>} the work to do once Telegram has its answer
 */
export async function acceptUpdate(update, config) {
    const event = readEvent(update);
    if (!event) return null;
    const telegram = createTelegram(config.token);

    if (!config.operators.has(event.fromId)) {
        if (event.kind === 'button') await telegram.answer(event.callbackId);
        else if (event.isPrivate && ['start', 'id'].includes(event.command)) {
            await telegram.send(event.chatId, strangerText(event.fromId));
        }
        return null;
    }
    if (!event.isPrivate) {
        if (event.kind === 'button') await telegram.answer(event.callbackId, t('ru', 'private_only'));
        else if (event.kind === 'command') await telegram.send(event.chatId, t('ru', 'private_only'));
        return null;
    }

    const job = { event, config, telegram, store: null, locked: false };
    try {
        job.store = openChat(event.fromId);
        const { kind, text, forwarded = false, replyLogin = null, quoted = null, sentAt = 0 } = event;
        const isNew = await job.store.register(event.updateId, { kind, text, forwarded, replyLogin, quoted, sentAt });
        return isNew ? () => runJob(job) : null;
    } catch (error) {
        console.error('[ALFRED_UPDATE]', error?.message || error);
        await telegram.send(event.chatId, t(detectLanguage(event.text) || 'ru', 'db_down')).catch(() => null);
        return null;
    }
}
