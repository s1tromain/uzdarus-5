/**
 * terms.js — courses, terms and dates the way people type them.
 *
 * The rules are the platform's: a month is 30 days, two and a half months are
 * 75, a year (and "12 months") is 365 like the preset in the admin panel.
 */
import { unifyApostrophes } from './text.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const PACKS = ['A1A2', 'B1B2'];
export const MAX_TERM_DAYS = 1100;

/* Uzbekistan has one time zone, UTC+5, and no daylight saving. */
const ZONE_MS = 5 * 60 * 60 * 1000;

/* ---------------------------------------------------------------- courses */

/* "A1A2", "a1-a2", "В1В2" typed with Cyrillic letters. A letter before it
   means the digits belong to a word ("Kamola1"), not to a level. */
const LEVEL = /(?<!\p{L})([aаbв])([12])(?!\d)/giu;

/** @returns {{ packs: string[], rest: string }} `rest` is the text without the levels. */
export function takePacks(text) {
    const found = new Set();
    const rest = String(text).replace(LEVEL, (match, letter) => {
        found.add(/[aа]/i.test(letter) ? 'A1A2' : 'B1B2');
        return ' ';
    });
    return { packs: PACKS.filter((pack) => found.has(pack)), rest };
}

export function normalizePackList(value) {
    const list = Array.isArray(value) ? value : [value];
    return PACKS.filter((pack) => list.includes(pack));
}

/* ------------------------------------------------------------------ terms */

const UNITS = {
    month: ['oy', 'oylik', 'oyga', 'oyli', 'oyni', 'oylikka', 'ой', 'ойлик', 'ойга', 'месяц', 'месяца', 'месяцев',
        'месяцу', 'мес', 'month', 'months'],
    day: ['kun', 'kunlik', 'kunga', 'kunni', 'kunlikka', 'кун', 'кунлик', 'кунга', 'день', 'дня', 'дней', 'дн', 'сутки',
        'суток', 'day', 'days'],
    week: ['hafta', 'haftalik', 'haftaga', 'ҳафта', 'ҳафталик', 'ҳафтага', 'хафта', 'хафталик', 'неделя', 'недели',
        'недель', 'неделю', 'нед', 'week', 'weeks'],
    year: ['yil', 'yillik', 'yilga', 'йил', 'йиллик', 'йилга', 'год', 'года', 'лет', 'year', 'years']
};
const UNIT_OF = new Map(Object.entries(UNITS).flatMap(([unit, words]) => words.map((word) => [word, unit])));

const ONES = {
    bir: 1, ikki: 2, uch: 3, tort: 4, besh: 5, olti: 6, yetti: 7, sakkiz: 8, toqqiz: 9,
    бир: 1, икки: 2, уч: 3, тўрт: 4, турт: 4, беш: 5, олти: 6, етти: 7, саккиз: 8, тўққиз: 9,
    один: 1, одну: 1, одна: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9,
    полтора: 1.5, полторы: 1.5, десять: 10, одиннадцать: 11, двенадцать: 12, пятнадцать: 15
};
const TENS = {
    on: 10, yigirma: 20, ottiz: 30, qirq: 40, ellik: 50, oltmish: 60, yetmish: 70, sakson: 80, toqson: 90,
    ўн: 10, ун: 10, йигирма: 20, ўттиз: 30, қирқ: 40, эллик: 50, олтмиш: 60, саксон: 80, тўқсон: 90,
    двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90
};
const HALF = new Set(['yarim', 'ярим']);
const WHOLE = { полгода: 180, полмесяца: 15 };
const IMPLIED_ONE = new Set(['на', 'ещё', 'еще', 'yana', 'яна']);

/** Days in `amount` units; null when the amount makes no sense. */
export function toDays(amount, unit) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return null;
    let days = null;
    if (unit === 'day') days = Number.isInteger(n) ? n : null;
    if (unit === 'week') days = Math.round(n * 7);
    if (unit === 'month') days = n % 12 === 0 ? (n / 12) * 365 : Math.round(n * 30);
    if (unit === 'year') days = n === 0.5 ? 180 : Math.round(n * 365);
    return days && days <= MAX_TERM_DAYS ? days : null;
}

function wordTokens(text) {
    const source = unifyApostrophes(text);
    return [...source.matchAll(/\d+(?:[.,]\d+)?|\p{L}[\p{L}\p{M}']*/gu)].map((match) => ({
        word: match[0].toLowerCase().replace(/'/g, ''),
        start: match.index,
        end: match.index + match[0].length
    }));
}

const digits = (word) => (/^\d/.test(word) ? Number(word.replace(',', '.')) : null);

/** The number written just before the unit: "2", "ikki yarim", "2 с половиной", "o'n besh". */
function numberBefore(tokens, index, source) {
    const near = (i) => i >= 0 && /^[\s\-–]{0,3}$/.test(source.slice(tokens[i].end, tokens[i + 1].start))
        && !source.slice(tokens[i].end, tokens[i + 1].start).includes('\n');
    const at = (i) => (near(i) ? tokens[i].word : null);

    const last = at(index - 1);
    if (last === null) return null;

    const simple = (i) => {
        const word = at(i);
        if (word === null) return null;
        if (digits(word) !== null) return { value: digits(word), from: i };
        if (ONES[word] !== undefined) {
            const ten = at(i - 1);
            return ten !== null && TENS[ten] !== undefined && ONES[word] < 10
                ? { value: TENS[ten] + ONES[word], from: i - 1 }
                : { value: ONES[word], from: i };
        }
        return TENS[word] !== undefined ? { value: TENS[word], from: i } : null;
    };

    if (HALF.has(last)) {
        const whole = simple(index - 2);
        return whole ? { value: whole.value + 0.5, from: whole.from } : { value: 0.5, from: index - 1 };
    }
    if (last === 'половиной' && at(index - 2) === 'с') {
        const whole = simple(index - 3);
        return whole ? { value: whole.value + 0.5, from: whole.from } : null;
    }
    return simple(index - 1);
}

/**
 * Every term in a text: "2 oylik" -> 60, "1,5 месяца" -> 45, "на неделю" -> 7.
 * @returns {{ days: number[], rest: string }}
 */
export function takeTerms(text) {
    const source = String(text);
    const tokens = wordTokens(source);
    const spans = [];

    tokens.forEach((token, index) => {
        if (WHOLE[token.word]) {
            spans.push({ days: WHOLE[token.word], start: token.start, end: token.end });
            return;
        }
        const unit = UNIT_OF.get(token.word);
        if (!unit) return;
        let number = numberBefore(tokens, index, source);
        if (!number && ['месяц', 'неделю', 'год'].includes(token.word)
            && index > 0 && IMPLIED_ONE.has(tokens[index - 1].word)) {
            number = { value: 1, from: index };
        }
        const days = number ? toDays(number.value, unit) : null;
        if (days) spans.push({ days, start: tokens[number.from].start, end: token.end });
    });

    let rest = source;
    for (const span of [...spans].reverse()) {
        rest = `${rest.slice(0, span.start)} ${rest.slice(span.end)}`;
    }
    return { days: spans.map((span) => span.days), rest };
}

/* ------------------------------------------------------------------ dates */

const two = (n) => String(n).padStart(2, '0');

function millis(value) {
    if (value == null) return null;
    if (typeof value === 'number') return value;
    if (typeof value.toMillis === 'function') return value.toMillis();
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? null : ms;
}

/** 15.02.2027, in Tashkent time. */
export function formatDate(value) {
    const ms = millis(value);
    if (ms === null) return '—';
    const d = new Date(ms + ZONE_MS);
    return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

export function formatDateTime(value) {
    const ms = millis(value);
    if (ms === null) return '—';
    const d = new Date(ms + ZONE_MS);
    return `${formatDate(ms)} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** The calendar day in Tashkent, YYYY-MM-DD — keys of the daily counters. */
export function dayKey(nowMs = Date.now()) {
    return new Date(nowMs + ZONE_MS).toISOString().slice(0, 10);
}

/** "2027-02-15" -> the last second of that day in Tashkent; null when invalid, past or absurdly far. */
export function endOfDay(isoDay, nowMs = Date.now()) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDay || '').trim());
    if (!match) return null;
    const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59) - ZONE_MS;
    if (Number.isNaN(ms) || dayKey(ms) !== match[0]) return null;
    return ms > nowMs && ms - nowMs <= MAX_TERM_DAYS * DAY_MS ? new Date(ms) : null;
}
