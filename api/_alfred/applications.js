/**
 * applications.js — names, logins and the application forms managers forward:
 *
 *     Ergashev Ibroxim
 *     +998XXXXXXXXX
 *     B1B2 daraja
 *     100% to‘lov
 *     2 oylik dostup
 *
 * The parser works with a CLOSED vocabulary: a message counts as a form only
 * when every word in it is a name, a course, a term, a payment note, a phone
 * or an ordinary word of such forms. One word it does not know and the message
 * goes to the model instead, so a sentence is never mistaken for a student.
 */
import { foldWord, splitWords, toLatin, unifyApostrophes } from './text.js';
import { takePacks, takeTerms } from './terms.js';

/* ------------------------------------------------------------------ names */

const PARTICLES = new Set(['ogli', 'ugli', 'qizi', 'kizi']);
const SURNAME = /(?:ov|ova|ev|eva|skiy|skaya|zoda)$/;
const PATRONYMIC = /(?:ovich|evich|ovna|evna|ichna|ogli|ugli|qizi|kizi)$/;

const bare = (word) => unifyApostrophes(word).toLowerCase().replace(/'/g, '');

function displayWord(word) {
    const latin = unifyApostrophes(toLatin(word)).toLowerCase();
    const shaped = latin.replace(/([og])'/g, '$1‘').replace(/'/g, '’');
    if (PARTICLES.has(bare(latin))) return shaped;
    return shaped.replace(/(^|-)(\p{L})/gu, (match, dash, letter) => dash + letter.toUpperCase());
}

/** Words of a name; a double surname keeps its hyphen and stays one word. */
function nameWords(rawName) {
    return unifyApostrophes(rawName)
        .split(/[^\p{L}\p{M}'-]+/u)
        .map((word) => word.replace(/^['-]+|['-]+$/g, ''))
        .filter(Boolean);
}

/** Surname first: "Ibroxim Ergashev" and "Ergashev Ibroxim" are one person. */
function surnameFirst(words) {
    const isSurname = words.map((word) => SURNAME.test(bare(toLatin(word))));
    if (isSurname[0] || words.length < 2) return words;
    const at = isSurname.indexOf(true);
    if (at === 1 || (at === 2 && words.length === 3)) {
        return [words[at], ...words.filter((_, index) => index !== at)];
    }
    return words;
}

/**
 * @returns {{ name: string, login: string, words: number }}
 *   name   "Ergashev Ibroxim" — Latin, capitalised, the way certificates print it
 *   login  "ergashevibroxim"  — surname and first name, letters and digits only
 */
export function identityFrom(rawName) {
    const words = surnameFirst(nameWords(rawName).slice(0, 5));
    const login = words.slice(0, 2).map((word) => toLatin(word)).join('')
        .normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')
        .toLowerCase().replace(/[^a-z0-9]/g, '');
    return {
        name: words.map(displayWord).join(' ').slice(0, 80),
        login: login.slice(0, 40),
        words: words.filter((word) => !PARTICLES.has(bare(toLatin(word)))).length
    };
}

export function isValidLogin(login) {
    return /^[a-z0-9][a-z0-9._-]{2,39}$/.test(String(login || ''));
}

/* ------------------------------------------------------------------ forms */

const FORM_WORDS = new Set([
    /* Uzbek */
    'alfred', 'salom', 'assalomu', 'alaykum', 'iltimos', 'yangi', 'oquvchi', 'oquvchilar', 'oquvchini', 'oquvchilarni',
    'oquvchiga', 'oquvchilarga', 'akkaunt', 'akkauntlar', 'akkauntini', 'akkauntlarini', 'account', 'hisob', 'royxat',
    'royxatga', 'shu', 'shularga', 'shularni', 'bu', 'bularga', 'bularni', 'ularga', 'ushbu', 'quyidagi', 'mana', 'hammasini', 'hammasiga', 'uchun', 'kurs', 'kursi',
    'kursiga', 'kursga', 'daraja', 'darajasi', 'darajaga', 'tolov', 'tolovi', 'tolangan', 'tolagan', 'tolandi', 'toliq',
    'qildi', 'qilingan', 'dostup', 'dostupi', 'oylik', 'oy', 'kun', 'kunlik', 'muddat', 'muddati', 'tel', 'telefon',
    'telefoni', 'raqam', 'raqami', 'nomer', 'ism', 'ismi', 'familiya', 'familiyasi', 'fio', 'ariza', 'arizalar', 'login',
    'va', 'ta', 'bilan', 'obuna',
    /* Russian */
    'альфред', 'привет', 'здравствуйте', 'пожалуйста', 'новый', 'нового', 'новые', 'новых', 'ученик', 'ученика', 'ученику',
    'ученики', 'учеников', 'ученикам', 'аккаунт', 'аккаунта', 'аккаунты', 'этот', 'этого', 'этому', 'эти', 'этих', 'этим', 'всех', 'всем', 'для',
    'на', 'с', 'и', 'по', 'вот', 'курс', 'курса', 'курсе', 'уровень', 'уровня', 'срок', 'сроком', 'доступ', 'доступа',
    'доступом', 'оплата', 'оплату', 'оплачено', 'оплатил', 'оплатила', 'полная', 'полностью', 'тел', 'телефон', 'номер',
    'фио', 'имя', 'фамилия', 'заявка', 'заявки', 'список', 'логин', 'месяц', 'месяца', 'месяцев', 'дней', 'подписка'
]);

/* Words that ask for an account. They also make a header line trustworthy. */
const CREATE_WORDS = new Set([
    'yarat', 'yarating', 'yaratib', 'yaratish', 'och', 'oching', 'ochib', 'ochish', 'ber', 'bering', 'qil', 'qiling',
    'создай', 'создать', 'создайте', 'заведи', 'заведите', 'завести', 'зарегистрируй', 'зарегистрируйте', 'открой', 'откройте',
    'сделай', 'сделайте', 'оформи', 'оформите'
]);

/* Two words are not a name just because the lists above do not know them. */
const NOT_NAMES = new Set([
    'ещё', 'еще', 'один', 'одного', 'одному', 'два', 'двух', 'три', 'трёх', 'трех', 'мне', 'нам', 'ему', 'ей', 'им', 'он', 'она', 'они',
    'нужен', 'нужна', 'нужно', 'надо', 'можно', 'срочно', 'сегодня', 'завтра', 'тоже', 'также', 'брат', 'сестра',
    'yana', 'bitta', 'ikkita', 'uchta', 'menga', 'bizga', 'unga', 'kerak', 'bor', 'tezroq', 'bugun', 'ertaga', 'ham', 'akasi', 'singlisi'
]);

/**
 * Surname and first name, with a patronymic at most, each word capitalised. A
 * looser reading would turn "создай ещё один аккаунт" or "Ergashev Ibroxim
 * Toshkent" into a student; such lines are left to the model.
 */
function isFullName(words, labelled) {
    const plain = words.map((word) => bare(toLatin(word)));
    if (words.some((word, index) => word.replace(/'/g, '').length < 2 || inSet(NOT_NAMES, bare(word))
        || !(labelled || /^\p{Lu}/u.test(word) || PARTICLES.has(plain[index])))) return false;
    if (words.length === 2) return !PARTICLES.has(plain[1]);
    if (words.length === 3) return plain.some((word) => PATRONYMIC.test(word) && !PARTICLES.has(word));
    return words.length === 4 && PARTICLES.has(plain[3]);
}

const PARTIAL_WORDS = new Set([
    'yarim', 'yarmi', 'yarmini', 'qarz', 'qarzi', 'qoldi', 'qoldiq', 'avans', 'zaklad', 'половина', 'половину', 'частично',
    'частичная', 'долг', 'остаток', 'аванс', 'предоплата', 'рассрочка'
]);

const inSet = (set, word) => set.has(word) || set.has(bare(toLatin(word)));

const LABELS = [
    ['surname', /^(?:familiya(?:si)?|фамилия)\s*[:=–—-]\s*/iu],
    ['first', /^(?:ism(?:i)?|имя)\s*[:=–—-]\s*/iu],
    ['full', /^(?:f\.?\s?i\.?\s?(?:o|sh)\.?|ф\.?\s?и\.?\s?о\.?|ism[\s-]+familiya(?:si)?|familiya[\s-]+ism(?:i)?|имя[\s-]+фамилия|фамилия[\s-]+имя|o'quvchi|oquvchi|ученик|студент)\s*[:=–—-]\s*/iu]
];

/** One line of a form, taken apart. `name` and `unknown` are what is left over. */
function readLine(rawLine) {
    let line = unifyApostrophes(rawLine)
        .replace(/[\p{Extended_Pictographic}\uFE0F\u20E3*•▪►_#|]+/gu, ' ')
        .trim()
        .replace(/^№?\s*\d{1,2}\s*[.)]\s*/, '')
        .replace(/^[-–—]\s*/, '');

    let label = null;
    for (const [kind, pattern] of LABELS) {
        if (pattern.test(line)) {
            label = kind;
            line = line.replace(pattern, '');
            break;
        }
    }

    let login = null;
    line = line.replace(/(?:login|логин)\s*[:=–—-]\s*([a-z0-9._-]{3,40})/iu, (match, value) => {
        login = value.toLowerCase();
        return ' ';
    });

    line = line
        .replace(/\[(?:телефон|номер|email|скрыто)\]/gu, ' [tel] ')
        .replace(/\+?998[\dxх*()\s-]{7,}/giu, ' [tel] ')
        .replace(/\d[\d\s.,]*\s*(?:so'm|som|sum|сум|сўм|uzs|mln|млн|ming|минг|тыс|\$|usd)(?!\p{L})\p{L}*/giu, ' ');
    const hasPhone = line.includes('[tel]');
    line = line.replace(/\[tel\]/g, ' ');

    let percent = null;
    line = line.replace(/(\d{1,3})\s*(?:%|foiz|процент\p{L}*)/giu, (match, value) => {
        percent = Number(value);
        return ' ';
    });

    const { packs, rest: withoutPacks } = takePacks(line);
    const { days, rest } = takeTerms(withoutPacks);

    const left = [];
    let unknown = false;
    let command = false;
    let formWord = false;
    let partial = percent !== null && percent < 100;
    for (const match of rest.matchAll(/\p{L}[\p{L}\p{M}'-]*|\d+/gu)) {
        const word = bare(match[0]);
        if (/^\d/.test(word)) unknown = true;
        else if (inSet(PARTIAL_WORDS, word)) partial = true;
        else if (inSet(CREATE_WORDS, word)) command = true;
        else if (inSet(FORM_WORDS, word)) formWord = true;
        else left.push(match[0]);
    }

    const info = { packs, days, percent, partial, login, hasPhone, command, formWord, name: null, part: null, unknown };
    if ((label === 'surname' || label === 'first') && left.length === 1) info.part = { [label]: left[0] };
    else if (isFullName(left, label === 'full')) info.name = left.join(' ');
    else if (left.length) info.unknown = true;
    return info;
}

const newEntry = () => ({ name: '', surname: null, first: null, packs: [], days: null, percent: null, partial: false, login: null });

/** Put what a line says into an application; a second, different value is a conflict. */
function attach(entry, info) {
    let conflict = false;
    if (info.packs.length) {
        conflict = entry.packs.length > 0 && entry.packs.join() !== info.packs.join();
        entry.packs = info.packs;
    }
    for (const days of info.days) {
        if (entry.days !== null && entry.days !== days) conflict = true;
        entry.days = days;
    }
    if (info.percent !== null) entry.percent = info.percent;
    if (info.partial) entry.partial = true;
    if (info.login) entry.login = info.login;
    return !conflict;
}

/**
 * Read application forms out of one or several messages.
 *
 * @param {string[]} messages  texts in order; a forwarded batch is one message per form
 * @returns {null | { rows: object[], asked: boolean }}  null: not (only) a form — let the model read it
 */
export function parseApplications(messages) {
    const rows = [];
    const defaults = newEntry();
    let clear = true;
    let asked = false;
    let phones = 0;
    let trustedHeader = false;

    for (const message of messages) {
        for (const block of String(message).split(/\n\s*\n/)) {
            const infos = block.split('\n').filter((line) => line.trim()).map(readLine);
            const people = infos.filter((info) => info.name).length;
            const firstRow = rows.length;
            let entry = null;
            let waiting = [];

            for (const info of infos) {
                if (info.unknown) clear = false;
                if (info.command) asked = true;
                if (info.hasPhone) phones += 1;

                if (info.name || info.part) {
                    const startsNew = !entry
                        || (info.name && entry.name)
                        || (info.part && Object.keys(info.part).some((key) => entry[key]));
                    if (startsNew) {
                        entry = newEntry();
                        rows.push(entry);
                        /* a lone form may put the course above the name */
                        if (people <= 1) waiting.forEach((early) => { clear = attach(entry, early) && clear; });
                        waiting = people <= 1 ? [] : waiting;
                    }
                    if (info.name) entry.name = info.name;
                    else Object.assign(entry, info.part);
                }

                if (entry) clear = attach(entry, info) && clear;
                else waiting.push(info);
            }

            /* Of several people in one block some have a course and some do not: the
               odd one is as likely a remark ("ertaga boshlaydi") as a student. */
            const here = rows.slice(firstRow);
            if (here.length > 1 && here.some((row) => row.packs.length) && here.some((row) => !row.packs.length)) clear = false;

            /* attributes without a person: a header for everybody, or the tail of the previous form */
            const loose = waiting.filter((info) => info.packs.length || info.days.length || info.login
                || info.percent !== null || info.partial);
            if (!loose.length) continue;
            const tail = people === 0 && rows.length ? rows[rows.length - 1] : null;
            if (tail && !tail.packs.length && tail.days === null) {
                loose.forEach((info) => { clear = attach(tail, info) && clear; });
            } else {
                if (tail) clear = false;
                loose.forEach((info) => { clear = attach(defaults, info) && clear; });
                if (loose.some((info) => info.command || info.formWord)) trustedHeader = true;
            }
        }
    }

    for (const row of rows) {
        if (!row.name) row.name = [row.surname, row.first].filter(Boolean).join(' ');
    }

    const ownCourse = rows.filter((row) => row.packs.length).length;
    if (defaults.packs.length && ownCourse && !trustedHeader) clear = false;
    if (defaults.login) clear = false;

    if (!clear || !rows.length || rows.some((row) => !row.name)) return null;
    const anyCourse = ownCourse > 0 || defaults.packs.length > 0;
    const anyDetail = phones > 0 || asked || rows.some((row) => row.days !== null || row.percent !== null || row.partial)
        || defaults.days !== null;
    if (!(phones > 0 && anyDetail) && !(anyCourse && anyDetail)) return null;

    return {
        asked,
        rows: rows.map((row) => ({
            name: row.name,
            packs: row.packs.length ? row.packs : defaults.packs,
            days: row.days ?? defaults.days,
            percent: row.percent ?? defaults.percent,
            partial: row.partial || (row.percent === null && defaults.partial),
            login: row.login
        }))
    };
}

/** "Создай аккаунты этим ученикам", "Shularga akkaunt och": the forms themselves come in the next messages. */
export function announcesForms(text) {
    const infos = String(text).split('\n').filter((line) => line.trim()).map(readLine);
    return infos.every((info) => !info.unknown && !info.name && !info.part)
        && infos.some((info) => info.command || (info.formWord && !info.packs.length && !info.days.length));
}

/* --------------------------------------------------------------- evidence */

/* Ergashevning, Ergashevga, Ergashevni, Ergashevdan — and Каримовой, Алиеву, Мадине */
const UZBEK_CASE = /(?:ning|dan|ga|ni)$/;
const RUSSIAN_CASE = /(?:oi|ei|om|em|im|uiu|iu|u|a|e|i|o)$/;

function without(ending, word) {
    const stem = word.replace(ending, '');
    return stem.length >= 3 ? stem : word;
}

/** Does `word` (folded, as typed) mean the name word `target`, whatever case ending it carries? */
export function sameName(word, target) {
    return word === target
        || without(UZBEK_CASE, word) === target
        || without(RUSSIAN_CASE, word) === without(RUSSIAN_CASE, target);
}

/**
 * The name as the operator typed it. The model reports names; this finds them
 * in the message again, so an invented or "corrected" one cannot pass.
 * @returns {string|null} the name in the operator's own spelling, null if any word is missing
 */
export function nameInText(rawName, text) {
    const source = splitWords(text).map((word) => ({ word, key: foldWord(word) }));
    const found = [];
    for (const word of splitWords(rawName)) {
        const key = foldWord(word);
        if (!key) continue;
        const exact = source.find((item) => item.key === key);
        if (exact) found.push(exact.word);
        else if (source.some((item) => sameName(item.key, key))) found.push(word);
        else return null;
    }
    return found.length ? found.join(' ') : null;
}
