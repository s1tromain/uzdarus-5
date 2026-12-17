/**
 * telegram.js — the few Bot API methods ALFRED needs.
 *
 * The token is part of every URL, so no URL and no raw network error is ever
 * logged: only the method name, the status and Telegram's own description.
 */

const API = 'https://api.telegram.org';

/* Telegram counts 4096 characters after entity parsing; the margin covers tags. */
const MESSAGE_LIMIT = 3800;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/** Split on line breaks. No tag in ALFRED's messages spans two lines. */
export function splitMessage(html, limit = MESSAGE_LIMIT) {
    const parts = [];
    let part = '';
    for (const line of String(html).split('\n')) {
        for (let rest = line; ;) {
            const piece = rest.slice(0, limit);
            if (part && part.length + 1 + piece.length > limit) {
                parts.push(part);
                part = '';
            }
            part = part ? `${part}\n${piece}` : piece;
            rest = rest.slice(limit);
            if (!rest) break;
        }
    }
    if (part.trim()) parts.push(part);
    return parts.length ? parts : ['…'];
}

/* Telegram refuses the whole message when one button carries more than this. */
const BUTTON_DATA_LIMIT = 64;

/** [[{ text, data, style }]] -> Telegram's inline keyboard. */
function inlineKeyboard(rows) {
    const inline = (rows || [])
        .map((row) => (row || []).filter(({ data }) => Buffer.byteLength(data) <= BUTTON_DATA_LIMIT))
        .filter((row) => row.length)
        .map((row) => row.map(({ text, data, style }) => ({
            text,
            callback_data: data,
            ...(style ? { style } : {})
        })));
    return inline.length ? { inline_keyboard: inline } : undefined;
}

export function createTelegram(token) {
    async function call(method, payload, { timeoutMs = 10000 } = {}) {
        for (let attempt = 0; ; attempt += 1) {
            let response;
            let data = null;
            try {
                response = await fetch(`${API}/bot${token}/${method}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(timeoutMs)
                });
                data = await response.json().catch(() => null);
            } catch (error) {
                if (attempt < 1) continue;
                throw Object.assign(new Error(`Telegram ${method}: no connection`), { status: 0 });
            }

            if (response.ok && data && data.ok) return data.result;

            const wait = Number(data?.parameters?.retry_after) || 0;
            if (response.status === 429 && attempt < 2 && wait <= 10) {
                await sleep(Math.max(1, wait) * 1000);
                continue;
            }
            if (response.status >= 500 && attempt < 1) {
                await sleep(400);
                continue;
            }
            const description = String(data?.description || '').slice(0, 200);
            throw Object.assign(new Error(`Telegram ${method}: ${response.status} ${description}`), {
                status: response.status,
                description
            });
        }
    }

    /* If Telegram ever rejects the markup, the operator still gets the text. */
    async function withPlainFallback(method, payload) {
        try {
            return await call(method, payload);
        } catch (error) {
            if (error.status !== 400 || !/parse entities/i.test(error.description || '')) throw error;
            const { parse_mode: ignored, ...plain } = payload;
            plain.text = payload.text.replace(/<[^>]+>/g, '')
                .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
            return call(method, plain);
        }
    }

    async function send(chatId, html, keyboard) {
        const parts = splitMessage(html);
        let sent = null;
        for (let i = 0; i < parts.length; i += 1) {
            sent = await withPlainFallback('sendMessage', {
                chat_id: chatId,
                text: parts[i],
                parse_mode: 'HTML',
                link_preview_options: { is_disabled: true },
                reply_markup: i === parts.length - 1 ? inlineKeyboard(keyboard) : undefined
            });
        }
        return sent;
    }

    return {
        send,

        /** Replace a message; buttons that are not given again disappear. */
        async edit(chatId, messageId, html, keyboard) {
            const [first, ...others] = splitMessage(html);
            try {
                await withPlainFallback('editMessageText', {
                    chat_id: chatId,
                    message_id: messageId,
                    text: first,
                    parse_mode: 'HTML',
                    link_preview_options: { is_disabled: true },
                    reply_markup: others.length ? undefined : inlineKeyboard(keyboard)
                });
            } catch (error) {
                if (/not modified/i.test(error.description || '')) return;
                await send(chatId, html, keyboard);
                return;
            }
            if (others.length) await send(chatId, others.join('\n'), keyboard);
        },

        /** Stops the spinner on a pressed button. Too late is not an error. */
        answer(callbackId, text) {
            return call('answerCallbackQuery', {
                callback_query_id: callbackId,
                ...(text ? { text: String(text).slice(0, 190) } : {})
            }).catch(() => null);
        },

        typing(chatId) {
            return call('sendChatAction', { chat_id: chatId, action: 'typing' }, { timeoutMs: 4000 })
                .catch(() => null);
        },

        /** The "/" menu, visible in this chat only. */
        setCommands(chatId, commands) {
            return call('setMyCommands', {
                commands,
                scope: { type: 'chat', chat_id: chatId }
            }).catch(() => null);
        }
    };
}
