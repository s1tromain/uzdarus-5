import { handleCors, sendJson } from './_lib/request.js';
import { rateLimit } from './_lib/rate-limit.js';

const limiter = rateLimit({ max: 10, windowSec: 60, prefix: 'speech-token' });

/**
 * GET /api/speech-token
 *
 * Returns a short-lived (10 min) Azure Speech token so the browser
 * can use the Speech SDK without exposing the subscription key.
 *
 * Spam guard: 10 req/min per IP. There is no daily quota: learners may practise
 * as much as they like (the client reuses one token for 8 minutes).
 *
 * Env vars: AZURE_SPEECH_KEY, AZURE_REGION
 */
export default async function handler(req, res) {
    if (handleCors(req, res, ['GET'])) return;

    if (limiter(req, res)) return;

    if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const speechKey = process.env.AZURE_SPEECH_KEY;
    const region    = process.env.AZURE_REGION;

    if (!speechKey || !region) {
        console.error('speech-token: missing AZURE_SPEECH_KEY or AZURE_REGION');
        return sendJson(res, 500, { error: 'Speech service not configured' });
    }

    try {
        const tokenRes = await fetch(
            `https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
            {
                method: 'POST',
                headers: {
                    'Ocp-Apim-Subscription-Key': speechKey,
                    'Content-Length': '0',
                },
            }
        );

        if (!tokenRes.ok) {
            const detail = await tokenRes.text().catch(() => '');
            console.error(`speech-token Azure error ${tokenRes.status}: ${detail}`);
            /* 503 = Azure's own rate/quota limit, kept apart from our guard (429) */
            const limited = tokenRes.status === 429 || /quota/i.test(detail);
            return sendJson(res, limited ? 503 : 502, {
                error: limited ? 'Azure limit reached' : 'Failed to obtain speech token',
                providerStatus: tokenRes.status,
            });
        }

        const token = await tokenRes.text();

        return sendJson(res, 200, { token, region });
    } catch (err) {
        console.error('speech-token fetch error:', err);
        return sendJson(res, 502, { error: 'Speech service unavailable' });
    }
}
