/**
 * _nav_test_kit.cjs — shared pieces of the course-navigation browser tests.
 *
 * Two boundaries are replaced, nothing else: identity/progress (paid-platform.js
 * becomes _cdp_progress_server.cjs, which models the real completion rule) and,
 * for the cabinet, firebase-client.js (a signed-in learner with the B1B2 pack).
 * The maintenance status is answered "not active" — left unanswered, the gate
 * covers every page and every hit-tested tap lands on it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { sleep } = require('./_cdp_driver.cjs');
const { progressServer } = require('./_cdp_progress_server.cjs');

const UID = 'u-nav';
const SIGN_IN = `localStorage.setItem('currentUser', JSON.stringify({ id: '${UID}', email: 'n@t.uz', role: 'student' }));`;
const B1_4 = { B1: { completedTopics: [1, 2, 3, 4] } };

const FIREBASE_STUB = `
export const auth = {}, db = {};
export const doc = () => ({}), updateDoc = async () => {}, serverTimestamp = () => 0;
export function onAuthStateChanged(a, cb) { setTimeout(() => cb({ uid: '${UID}', email: 'n@t.uz' }), 0); return () => {}; }
export const signInWithEmailAndPassword = async () => ({}), signOut = async () => {}, updatePassword = async () => {};
export const usernameToEmail = (u) => u;
export const getUserProfile = async () => ({ displayName: 'Nav Test', role: 'student', agreementAccepted: true,
    courses: { B1: { completedTopics: [1, 2, 3, 4] } } });
export const isPrivilegedRole = () => false, hasActiveSubscription = () => true;
export const canAccessPaid = (p, pack) => ({ allowed: pack === 'B1B2' });
export const saveLocalUser = () => {}, clearLocalUser = () => {};
export const getOrCreateDeviceId = () => 'dev', sha256Hex = async () => 'h', callApi = async () => ({});
export const invalidateUserProfileCache = () => {}, collection = () => ({});
export const getDocs = async () => ({ docs: [], empty: true, size: 0, forEach() {} });
export const isAccountFrozen = () => false, getFreezeState = () => ({});
export const getCoursePrerequisiteState = () => ({ satisfied: true });`;

const titleIs = (n) => `(function(){ var t = document.querySelector('#lessonContent .lesson-title'); return !!t && /^${n}\\./.test(t.textContent); })()`;
const FIELD = '.uz-step-host input[type="text"], .uz-step-host input:not([type]), .uz-step-host textarea';
const MODAL_OPEN = `(function(){ var m = document.querySelector('.uz-modal'); return !!m && !m.hidden; })()`;
/* The course pages hold a full-screen loading screen over everything for a
   moment after load, and it still catches taps for the half second it fades.
   An exercise reopened by a link can sit above it meanwhile, so its centre
   point is no proof it has gone: only its own computed style is. */
const SETTLED = `(function(){ var ls = document.querySelectorAll('.loading-screen');
  for (var i = 0; i < ls.length; i++) { var s = getComputedStyle(ls[i]);
    if (s.display !== 'none' && s.visibility !== 'hidden') return false; }
  return true; })()`;

async function until(p, expr, ms = 8000) {
    const t0 = Date.now();
    let v = null;
    while (Date.now() - t0 < ms) {
        try { v = await p.evaluate('return ' + expr + ';'); } catch (e) { v = null; }
        if (v) return v;
        await sleep(100);
    }
    return v;
}

const CENTER = (sel) => `
  var el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  var r = el.getBoundingClientRect(); var x = r.left + r.width / 2, y = r.top + r.height / 2;
  var top = document.elementFromPoint(x, y);
  return JSON.stringify({ x: x, y: y, mine: !!top && (top === el || el.contains(top)) });`;

/* A page may still be loading, or smooth-scrolling to what it just opened:
   tap only once the loading screen has gone and the target has stopped
   moving, as a finger would. */
async function tap(p, sel) {
    await until(p, SETTLED, 10000);
    let c = null, prev = null;
    for (let i = 0; i < 15; i++) {
        c = JSON.parse(await p.evaluate(CENTER(sel)) || 'null');
        if (!c) return { found: false, mine: false };
        if (prev && Math.abs(prev.x - c.x) < 0.5 && Math.abs(prev.y - c.y) < 0.5) break;
        prev = c;
        await sleep(100);
    }
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await sleep(80);
    return { found: true, mine: c.mine };
}

/** Everything a test needs on one tab. */
function kit(browser, p, base) {
    let seed = B1_4;
    const docs = [];
    const k = {
        p, docs,
        async init() {
            await p.route((u) => {
                if (/paid-platform\.js/.test(u)) return progressServer({ progress: seed, latencyMs: 20 });
                if (/\/api\/maintenance\?action=status/.test(u)) return JSON.stringify({ ok: true, maintenance: { active: false } });
                if (/\/firebase-client\.js(\?|$)/.test(u)) return FIREBASE_STUB;
                return null;
            });
            await p.onNewDocument('window.__alerts = []; window.alert = function (m) { window.__alerts.push(String(m)); };');
            browser.on('Network.requestWillBeSent', p.sessionId, (e) => { if (e.type === 'Document') docs.push(e.request.url); });
            await p.send('Network.enable');
            return k;
        },
        /** A clean device: storage cleared on the origin, then the page. */
        async fresh(url, s, { signedIn = true, waitMs = 300 } = {}) {
            seed = s;
            await p.goto(base + '__fresh__', { waitMs: 0 });
            await p.evaluate(`localStorage.clear(); sessionStorage.clear(); ${signedIn ? SIGN_IN : ''} return 1;`);
            await k.open(url, waitMs);
        },
        async open(url, waitMs = 300) {
            await p.goto(base + url, { waitMs });
            await until(p, SETTLED, 10000);
        },
        until: (expr, ms) => until(p, expr, ms),
        tap: (sel) => tap(p, sel),
        search: () => p.evaluate('return location.search;'),
        alerts: () => p.evaluate('return (window.__alerts || []).length;'),
        pointer: () => p.evaluate(`return localStorage.getItem('uzdarus:last-topic:${UID}');`).then((v) => (v ? JSON.parse(v) : null)),
        async shot(name) {
            if (!process.env.SHOT_DIR) return;
            const r = await p.send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(path.join(process.env.SHOT_DIR, name + '.png'), Buffer.from(r.data, 'base64'));
        }
    };
    return k;
}

module.exports = { UID, B1_4, titleIs, FIELD, MODAL_OPEN, SETTLED, until, tap, kit };
