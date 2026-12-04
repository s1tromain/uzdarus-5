/* ============================================================================
 * shared-normalizer.js — THE answer normaliser for the whole platform.
 *
 * Every course grades free-text answers by comparing normalised strings. Until
 * this file existed each course carried its own copy of that function; they
 * agreed by luck, not by construction, and one had already drifted (A1's
 * topic-6 variant did not strip the em dash, so "Я — был" was judged
 * differently there than anywhere else).
 *
 * One implementation now serves A1, A2, B1, B2, the shared exercise UI and the
 * sentence builder. If the rule ever needs to change it changes once, and every
 * course changes with it.
 *
 * THE RULE — what a learner may vary without being marked wrong:
 *   case                "Был"      == "был"
 *   ё / е               "ёлка"     == "елка"
 *   punctuation         "был."     == "был"      . , ! ? ; : ( ) " ' « » — – -
 *   spacing             "  был  "  == "был"
 *   how the DEVICE typed the same characters (v2, below)
 * Everything else must match exactly.
 *
 * v2 — THE KEYBOARD IS NOT THE LEARNER.
 * A B1 learner on a Samsung phone answered «✔» in a "write ✓ if the sentence
 * is correct" exercise and scored 0/10. The key accepted "✔" (U+2714). The
 * phone's emoji panel types "✔️": U+2714 followed by the invisible VARIATION
 * SELECTOR-16 (U+FE0F) that only asks for emoji presentation. The two look
 * identical on screen and were compared code unit for code unit, so nothing
 * the learner could see was different and nothing the learner could do fixed
 * it.
 *
 * So v2 removes what a keyboard adds without the learner choosing it, and
 * folds what different keyboards type for the same character:
 *   invisible format characters   variation selectors, zero-width space and
 *                                 joiners, bidi marks, word joiner, soft
 *                                 hyphen, BOM
 *   Unicode composition (NFKC)    "и" + U+0306 == "й", full-width forms,
 *                                 "…" == "...", no-break space == space
 *   stress marks on Cyrillic      "до́ма" == "дома"   (U+0300 / U+0301)
 *   typographic apostrophes       ’ ‘ ‚ ‛ ʻ ʼ ` ´ ′  -> '   (iOS smart
 *                                 punctuation, the Uzbek oʻ / gʻ letters)
 *   typographic quotes            “ ” „ ‟ ″ ‹ ›      -> "
 *   typographic dashes            ‐ ‑ ‒ ― −          -> -
 * Every one of these lands on a character the rule above ALREADY ignored or
 * on the same letter, so v2 accepts nothing that v1 would have called a
 * different word.
 *
 * CHECK MARKS. Some exercises say "write ✓ if the sentence is correct,
 * otherwise write the correction", and their key lists a check mark. Phones
 * offer several: ✓ ✔ ✅ ☑ 🗸 🗹 √, each with or without a presentation
 * selector. Where — and ONLY where — an accepted answer is itself a check
 * mark, every one of them is that answer. A check mark typed into any other
 * exercise is compared like any other text, so the rule cannot leak into a
 * task where a symbol means something else.
 *
 *   UzNormalize(value)                -> normalised string
 *   UzNormalize.matches(given, key)   -> boolean, against ONE accepted answer
 *   UzNormalize.matchAny(given, keys) -> boolean, against any accepted answer
 *                                        (a blank answer never matches)
 *   UzNormalize.isCheckmark(value)    -> boolean, value is one check mark
 *   UzNormalize.CHECK                 -> "✓", the canonical check mark
 *   UzNormalize.VERSION               -> 2
 *
 * Changing this rule changes grading for every course at once. Do not fork it.
 * ==========================================================================*/
(function (global) {
    'use strict';

    if (!global || global.UzNormalize) return;

    /* Never part of what the learner meant to type. The last alternative is
       the supplementary variation selectors U+E0100–U+E01EF. */
    var INVISIBLE = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFE00-\uFE0F\uFEFF]|\uDB40[\uDD00-\uDDEF]/g;
    /* The same apostrophe, quote or hyphen as typed by another keyboard. */
    var APOSTROPHES = /[\u2018\u2019\u201A\u201B\u02B9\u02BB\u02BC\u0060\u00B4\u2032]/g;
    var QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u02BA\u2039\u203A]/g;
    var DASHES = /[\u2010\u2011\u2012\u2015\u2212]/g;
    /* A stress mark after a Cyrillic letter, once the text is decomposed. */
    var STRESS = /([\u0400-\u04FF])[\u0300\u0301]+/g;
    var PUNCT = /[.,!?;:()"'\u00AB\u00BB\u2014\u2013\-]/g;
    /* ✓ ✔ ✅ ☑ √ and the astral 🗸 🗹, alone. */
    var CHECK_ONLY = /^(?:[\u2713\u2714\u2705\u2611\u221A]|\uD83D[\uDDF8\uDDF9])$/;
    var CAN_COMPOSE = typeof ''.normalize === 'function';

    function normalize(value) {
        var s = String(value == null ? '' : value)
            .replace(INVISIBLE, '')
            .replace(APOSTROPHES, "'")
            .replace(QUOTES, '"')
            .replace(DASHES, '-');
        if (CAN_COMPOSE) {
            try { s = s.normalize('NFD').replace(STRESS, '$1').normalize('NFKC'); }
            catch (e) { /* an engine without the tables keeps the v1 rule */ }
        }
        return s
            .toLowerCase()
            .replace(/\u0451/g, '\u0435')
            .replace(PUNCT, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /** One check mark and nothing else, however the keyboard typed it. */
    function isCheckmark(value) {
        return CHECK_ONLY.test(normalize(value));
    }

    /** True when `given` is the accepted answer `expected` under the rule. */
    function matches(given, expected) {
        var g = normalize(given);
        /* the check-mark family applies only where the KEY is a check mark */
        if (CHECK_ONLY.test(g)) return isCheckmark(expected);
        return g === normalize(expected);
    }

    /** True when `given` is any of the accepted answers. A blank never is. */
    function matchAny(given, expected) {
        if (!normalize(given)) return false;
        var list = Array.isArray(expected) ? expected : [expected];
        for (var i = 0; i < list.length; i++) {
            if (matches(given, list[i])) return true;
        }
        return false;
    }

    normalize.matches = matches;
    normalize.matchAny = matchAny;
    normalize.isCheckmark = isCheckmark;
    normalize.CHECK = '\u2713';
    normalize.VERSION = 2;

    global.UzNormalize = normalize;

    /* CommonJS too, so tests can require it without a DOM. Under this repo's
       "type": "module" a require() loads it as ESM instead; the global above
       is set either way, which is why `this` is no longer the only fallback. */
    if (typeof module !== 'undefined' && module.exports) module.exports = normalize;
})(typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this));
