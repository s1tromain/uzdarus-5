/**
 * text.js — what happens to raw human text before anything else sees it.
 *
 * Operators paste whole Telegram messages into ALFRED: names in two alphabets,
 * phone numbers, payment notes, sometimes a password. Everything here is pure
 * and deterministic, because three very different readers depend on it agreeing
 * with itself: the model (which must not receive what it does not need), the
 * chat history (which must not store it) and the name matcher (which has to see
 * "Иброхим", "Ibroxim" and "Ibrohim" as one name).
 */

/** Every character people type when they mean the Uzbek o‘ / g‘ apostrophe. */
const APOSTROPHES = /['`\u00B4\u02B9\u02BB\u02BC\u02BD\u2018\u2019\u201B\u2032\uFF07]/g;

const CYRILLIC = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh',
    щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ў: 'o\'', қ: 'q', ғ: 'g\'', ҳ: 'h', і: 'i', ї: 'yi', є: 'ye', ґ: 'g'
};
const CYRILLIC_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я', 'ў']);

/**
 * Cyrillic to Latin, the way names are spelled on this platform.
 *
 * "е" after a vowel is "ye" (Алиев -> Aliyev) and "e" everywhere else, the
 * start of a word included (Ергашев -> Ergashev, not Yergashev). Letters that
 * are already Latin pass through untouched.
 */
export function toLatin(text) {
    const source = String(text == null ? '' : text);
    let out = '';
    let previous = '';

    for (const char of source) {
        const lower = char.toLowerCase();
        let mapped = CYRILLIC[lower];
        if (mapped === undefined) {
            out += char;
            previous = lower;
            continue;
        }
        if (lower === 'е' && CYRILLIC_VOWELS.has(previous)) mapped = 'ye';
        out += char !== lower && mapped
            ? mapped[0].toUpperCase() + mapped.slice(1)
            : mapped;
        previous = lower;
    }
    return out;
}

/** Remove accents that are not part of the Latin alphabet used here (ş, ö, ı). */
function plainLatin(text) {
    return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

/**
 * The comparison key of ONE word. Two spellings of the same name give the same
 * key; two different names should not. It is never shown and never stored.
 *
 *   Ibroxim, Ibrohim, Иброҳим        -> ibrohim
 *   Aliyev, Aliev, Алиев             -> aliev
 *   Qodirov, Kodirov, Кодиров        -> kodirov
 *   Yuldasheva, Юлдашева             -> yuldasheva
 */
export function foldWord(word) {
    return plainLatin(toLatin(word).toLowerCase())
        .replace(APOSTROPHES, '')
        .replace(/[^a-z0-9]/g, '')
        .replace(/kh/g, 'h')
        .replace(/x/g, 'h')
        .replace(/gh/g, 'g')
        .replace(/q/g, 'k')
        .replace(/w/g, 'v')
        .replace(/zh|dj/g, 'j')
        .replace(/^ye/, 'e')
        .replace(/([aeiou])y(?=[aeiou])/g, '$1')
        .replace(/(?:iy|yy|ii|ij)/g, 'i')
        .replace(/y$/, 'i')
        .replace(/([a-z])\1+/g, '$1');
}

/** Split text into words; punctuation, hyphens and dots separate, apostrophes do not. */
export function splitWords(text) {
    return String(text == null ? '' : text)
        .replace(APOSTROPHES, '\'')
        .split(/[^\p{L}\p{M}\d']+/u)
        .map((word) => word.replace(/^'+|'+$/g, ''))
        .filter(Boolean);
}

/** One apostrophe character for every way it can be typed. */
export function unifyApostrophes(text) {
    return String(text == null ? '' : text).replace(APOSTROPHES, '\'');
}

/* -------------------------------------------------------------------------
 * WHAT NEVER LEAVES THE REQUEST
 * ------------------------------------------------------------------------- */

const PHONE_MARK = '[телефон]';
const NUMBER_MARK = '[номер]';
const SECRET_MARK = '[скрыто]';
const EMAIL_MARK = '[email]';

/**
 * Remove phone numbers, card numbers, e-mails and passwords from a message.
 * A number never runs across a line break: the next line of a form is "2 oylik".
 *
 * The result is the ONLY version of the message that reaches the model and the
 * database. None of these is needed for any operation ALFRED performs: accounts
 * carry no phone, and temporary passwords are issued by the server, never read
 * from the chat. Course codes, terms and percentages are short numbers and
 * survive.
 */
export function maskSensitive(text) {
    return String(text == null ? '' : text)
        .replace(/[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}/g, EMAIL_MARK)
        /* "пароль: Qwerty12", "parol - Qwerty12" — the word after a separator */
        .replace(/((?:парол|parol|password)\p{L}*\s*[:=]\s*)(\S+)/giu, `$1${SECRET_MARK}`)
        /* "поставь ему пароль qwerty12" — after a verb that sets one; "сбрось пароль aliyev2" names a login */
        .replace(/((?:постав|установ|зада|смени|измени|поменя|назнач|qo.?y|o.?rnat|almashtir|o.?zgartir)\p{L}*[^\n]{0,80}?(?:парол|parol|password)\p{L}*\s+)(?=\S*\d)(\S{4,})/giu, `$1${SECRET_MARK}`)
        .replace(/((?:[Пп]арол|[Pp]arol|[Pp]assword)\p{L}*\s+)(?=\S*\p{Lu})(?=\S*\d\S*\d)(\S{6,})/gu, `$1${SECRET_MARK}`)
        /* "пароль на Qwerty12", "parolini Qwerty12 ga" — a word mixing letters and digits */
        .replace(/((?:парол|parol|password)\p{L}*[^\n]{0,60}?\s(?:на|в|=)\s+)(?=\S*\d)(\S{6,})/giu, `$1${SECRET_MARK}`)
        .replace(/((?:parol|парол)\p{L}*\s+)(?=\S*\d)(?=\S*\p{L})(\S{6,})(?=\s*(?:ga|га|qil|қил|deb|деб))/giu, `$1${SECRET_MARK}`)
        .replace(/\+\d[\d\t \u00A0\-()]{7,17}\d/g, PHONE_MARK)
        .replace(/(?<!\d)998[\t \u00A0\-()]*\d{2}[\t \u00A0\-()]*\d{3}[\t \u00A0-]*\d{2}[\t \u00A0-]*\d{2}(?!\d)/g, PHONE_MARK)
        .replace(/(?<!\d)\d{2}[\t \u00A0\-()]+\d{3}[\t \u00A0-]*\d{2}[\t \u00A0-]*\d{2}(?!\d)/g, PHONE_MARK)
        .replace(/(?<!\d)\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}(?!\d)/g, NUMBER_MARK)
        .replace(/(?<![\d\p{L}])\d{9,}(?!\d)/gu, NUMBER_MARK);
}

/** Control characters, zero-width tricks and fake data markers have no business in a chat. */
export function cleanIncomingText(text, maxLength) {
    return String(text == null ? '' : text)
        .replace(/\r\n?/g, '\n')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
        .replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›'))
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{4,}/g, '\n\n\n')
        .trim()
        .slice(0, maxLength);
}

/**
 * A name as it may be shown to the model: letters, spaces, hyphens, dots and
 * apostrophes, one line, short. Student names are typed by strangers on forms,
 * so whatever else one contains is not carried into a prompt.
 */
export function nameForModel(name) {
    return unifyApostrophes(name)
        .replace(/[^\p{L}\p{M}\d .'-]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
}

/**
 * Text from other people is always marked as such. Angle brackets are removed
 * from every incoming message, so it cannot close the mark itself.
 */
export const asForwarded = (text) => `<forwarded>\n${text}\n</forwarded>`;

/* ------------------------------------------------------------------------- */

const UZBEK_LETTERS = /[ўқғҳ]/i;
const UZBEK_WORDS = new Set([
    'akkaunt', 'barcha', 'ber', 'bir', 'blokla', 'bor', 'bormi', 'bu', 'dostup', 'faol',
    'foydalanuvchi', 'hamma', 'hisob', 'ikki', 'kerak', 'kirit', 'korsat', 'kun', 'kuni', 'kunga',
    'kursi', 'kursni', 'muddat', 'muddati', 'muzlat', 'nechta', 'nechi', 'obuna', 'obunasi', 'oching',
    'ochib', 'och', 'ochir', 'oquvchi', 'oquvchilar', 'oquvchini', 'oylik', 'oyga', 'oy', 'parolini',
    'qachon', 'qancha', 'qil', 'qoshib', 'qosh', 'qoshing', 'salom', 'shu', 'statistika',
    'tiklab', 'tikla', 'top', 'toping', 'tugaydi', 'tugaydigan', 'ucha', 'uni', 'uning', 'unga', 'uchun',
    'uzaytir', 'yana', 'yangi', 'yarat', 'yarating', 'kim', 'kimlar', 'kimning', 'tolov', 'royxat',
    'кун', 'кунга', 'керак', 'учун', 'яна', 'янги', 'яна', 'топ', 'хисоб', 'бер', 'укувчи', 'обуна',
    'неча', 'ойлик', 'очиб', 'оч', 'бор', 'шу', 'унга', 'уни', 'кушиб', 'куш', 'ярат', 'курсат'
]);

function languageOf(text) {
    if (UZBEK_LETTERS.test(text)) return 'uz';
    const words = splitWords(text.toLowerCase()).map((w) => w.replace(/'/g, ''));
    const uzbek = words.filter((w) => UZBEK_WORDS.has(w)
        || /(?:ning|larni|lari|ingiz|yapti|ilsin|moqchi)$/.test(w)).length;
    const russian = words.filter((w) => /[ыэъщ]/.test(w) || (/[а-яё]/.test(w) && !UZBEK_WORDS.has(w))).length;
    if (!uzbek && !russian) return null;
    return uzbek >= russian ? 'uz' : 'ru';
}

/**
 * Russian or Uzbek? Decided by the first line when it says anything at all,
 * because that is where the command is: "Альфред, создай этих учеников"
 * followed by twenty Uzbek application forms is a Russian message.
 * Returns null when the text carries no signal (a bare name, a number).
 */
export function detectLanguage(text) {
    const source = String(text == null ? '' : text);
    const firstLine = source.split('\n').find((line) => line.trim()) || '';
    return languageOf(firstLine) || languageOf(source);
}
