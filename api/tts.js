import { handleCors, sendJson, readBody } from './_lib/request.js';
import { rateLimit } from './_lib/rate-limit.js';

/* Spam guard, per IP. There is no daily quota: learners may repeat words as
   often as they like. 120 because every card a learner turns to asks for its
   audio and a class shares one IP; MAX_TEXT keeps the amount of text one IP can
   order per minute where it was (120 x 250 = 30 x 1000). The longest card is 45. */
const MAX_TEXT = 250;
const limiter = rateLimit({ max: 120, windowSec: 60, prefix: 'tts' });

/* ------------------------------------------------------------------ */
/*  In-memory cache: text → { buffer, timestamp }                     */
/*  Vercel cold-starts wipe it, but within a warm instance it avoids  */
/*  duplicate Azure calls for the same phrase.                        */
/* ------------------------------------------------------------------ */
const MAX_CACHE_SIZE = 500;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min
const cache = new Map();

function pruneCache() {
    if (cache.size <= MAX_CACHE_SIZE) return;
    const oldest = [...cache.entries()]
        .sort((a, b) => a[1].timestamp - b[1].timestamp);
    const toDelete = oldest.slice(0, oldest.length - MAX_CACHE_SIZE);
    for (const [key] of toDelete) cache.delete(key);
}

function getCached(text) {
    const entry = cache.get(text);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
        cache.delete(text);
        return null;
    }
    return entry.buffer;
}

/* ------------------------------------------------------------------ */
/*  Handler                                                           */
/* ------------------------------------------------------------------ */
export default async function handler(req, res) {
    /* CORS — allow browser calls */
    if (handleCors(req, res, ['POST'])) return;

    /* Rate limit */
    if (limiter(req, res)) return;

    /* Only POST */
    if (req.method !== 'POST') {
        return sendJson(res, 405, { error: 'Method not allowed' });
    }

    /* ---- validate env ---- */
    const speechKey = process.env.AZURE_SPEECH_KEY;
    const region    = process.env.AZURE_REGION;

    if (!speechKey || !region) {
        console.error('TTS: missing AZURE_SPEECH_KEY or AZURE_REGION');
        return sendJson(res, 500, { error: 'TTS service not configured' });
    }

    /* ---- validate body ---- */
    let body;
    try {
        body = await readBody(req);
    } catch {
        return sendJson(res, 400, { error: 'Invalid request body' });
    }

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const voice = body.voice === 'female' ? 'female' : 'male';

    if (!text) {
        return sendJson(res, 400, { error: 'Missing "text" field' });
    }

    if (text.length > MAX_TEXT) {
        return sendJson(res, 400, { error: `Text too long (max ${MAX_TEXT} chars)` });
    }

    /* ---- cache hit (keyed by text + voice) ---- */
    const cacheKey = `${voice}:${text}`;
    const cached = getCached(cacheKey);
    if (cached) {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('X-TTS-Cache', 'HIT');
        return res.end(cached);
    }

    /* ---- call Azure Speech REST API ---- */
    const voiceName = voice === 'female'
        ? 'ru-RU-SvetlanaNeural'
        : 'ru-RU-DmitryNeural';

    const ssml = [
        '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU">',
        `  <voice name="${voiceName}">`,
        `    ${escapeXml(text)}`,
        '  </voice>',
        '</speak>',
    ].join('');

    const url = `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;

    try {
        const azureRes = await fetch(url, {
            method: 'POST',
            headers: {
                'Ocp-Apim-Subscription-Key': speechKey,
                'Content-Type': 'application/ssml+xml',
                'X-Microsoft-OutputFormat': 'audio-24khz-160kbitrate-mono-mp3',
                'User-Agent': 'UzdaRusTTS',
            },
            body: ssml,
        });

        if (!azureRes.ok) {
            const detail = await azureRes.text().catch(() => '');
            console.error(`TTS Azure error ${azureRes.status}: ${detail}`);
            /* 503 = Azure's own rate/quota limit, kept apart from our guard (429) */
            const limited = azureRes.status === 429 || /quota/i.test(detail);
            return sendJson(res, limited ? 503 : 502, {
                error: limited ? 'Azure limit reached' : 'TTS synthesis failed',
                providerStatus: azureRes.status,
            });
        }

        const arrayBuf = await azureRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);

        /* store in cache */
        cache.set(cacheKey, { buffer, timestamp: Date.now() });
        pruneCache();

        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('X-TTS-Cache', 'MISS');
        return res.end(buffer);
    } catch (err) {
        console.error('TTS fetch error:', err);
        return sendJson(res, 502, { error: 'TTS service unavailable' });
    }
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */
function escapeXml(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
