/* ============================================================================
 * Firestore and Firebase Auth in memory, for the ALFRED tests.
 * ----------------------------------------------------------------------------
 * Takes the place of api/_firebaseAdmin.js (see world.mjs), so the bot and the
 * real admin handlers run unchanged and no real account can be reached.
 *
 * It is strict where the real service is strict: undefined values, nested
 * arrays, oversized documents, create() over an existing document, update() of
 * a missing one and queries that would need a composite index all fail here
 * the way they would fail in production.
 * ==========================================================================*/

const OPERATION = Symbol('FieldValue');
const pause = () => new Promise((resolve) => setImmediate(resolve));
const failure = (code, message) => Object.assign(new Error(`${code} ${message}`), { code });

export class Timestamp {
    constructor(ms) { this.ms = ms; }
    toMillis() { return this.ms; }
    toDate() { return new Date(this.ms); }
    static now() { return new Timestamp(Date.now()); }
    static fromDate(date) { return new Timestamp(date.getTime()); }
    static fromMillis(ms) { return new Timestamp(ms); }
}

export const FieldValue = {
    serverTimestamp: () => ({ [OPERATION]: 'time' }),
    increment: (n) => ({ [OPERATION]: 'increment', n }),
    delete: () => ({ [OPERATION]: 'delete' })
};

const isDate = (value) => Object.prototype.toString.call(value) === '[object Date]';
const isMap = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && !(value instanceof Timestamp) && !isDate(value) && !value[OPERATION];

/* ------------------------------------------------------------- database */

const documents = new Map();

/** Tests set these: `fail(kind, path)` returns an Error to throw, `delay(kind, path)` a promise to wait for. */
export const faults = { fail: null, delay: null };

async function touch(kind, path) {
    await pause();
    if (faults.delay) await faults.delay(kind, path);
    const error = faults.fail && faults.fail(kind, path);
    if (error) throw error;
}

function encode(value, where) {
    if (value === undefined) throw new Error(`Cannot use "undefined" as a Firestore value (${where})`);
    if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return value;
    if (value instanceof Timestamp) return value;
    if (isDate(value)) return new Timestamp(value.getTime());
    if (Array.isArray(value)) {
        if (value.some(Array.isArray)) throw new Error(`Nested arrays are not supported (${where})`);
        return value.map((item, index) => encode(item, `${where}[${index}]`));
    }
    if (typeof value === 'object' && !value[OPERATION]) {
        if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
            throw new Error(`Cannot store an object with a custom prototype (${where})`);
        }
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item, `${where}.${key}`)]));
    }
    throw new Error(`Cannot store this value (${where})`);
}

function assign(target, key, value, merge, where) {
    if (value && value[OPERATION] === 'delete') delete target[key];
    else if (value && value[OPERATION] === 'time') target[key] = Timestamp.now();
    else if (value && value[OPERATION] === 'increment') target[key] = (typeof target[key] === 'number' ? target[key] : 0) + value.n;
    else if (isMap(value)) {
        const next = merge && isMap(target[key]) ? { ...target[key] } : {};
        for (const [name, item] of Object.entries(value)) assign(next, name, item, merge, `${where}.${name}`);
        target[key] = next;
    } else target[key] = encode(value, where);
}

function write(path, data, { merge = false, update = false } = {}) {
    const next = merge || update ? { ...(documents.get(path) || {}) } : {};
    for (const [key, value] of Object.entries(data)) {
        const names = update ? key.split('.') : [key];
        const last = names.pop();
        let target = next;
        for (const name of names) {
            target[name] = { ...(isMap(target[name]) ? target[name] : {}) };
            target = target[name];
        }
        assign(target, last, value, merge, `${path}.${key}`);
    }
    if (JSON.stringify(next).length > 1024 * 1024) throw failure(3, `document ${path} is larger than 1 MiB`);
    documents.set(path, next);
}

const copy = (value) => {
    if (Array.isArray(value)) return value.map(copy);
    if (isMap(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]));
    return value;
};

const snapshot = (path) => ({
    id: path.split('/').pop(),
    ref: doc(path),
    exists: documents.has(path),
    data: () => copy(documents.get(path))
});

const apply = {
    set: (path, data, options) => write(path, data, options),
    create(path, data) {
        if (documents.has(path)) throw failure(6, `ALREADY_EXISTS: ${path}`);
        write(path, data);
    },
    update(path, data) {
        if (!documents.has(path)) throw failure(5, `NOT_FOUND: ${path}`);
        write(path, data, { update: true });
    },
    delete: (path) => { documents.delete(path); }
};

let counter = 0;
const autoId = () => `auto${String(counter += 1).padStart(16, '0')}`;

function doc(path) {
    const run = (kind) => async (...args) => {
        await touch(kind, path);
        apply[kind](path, ...args);
    };
    return {
        id: path.split('/').pop(),
        path,
        collection: (name) => collection(`${path}/${name}`),
        async get() { await touch('get', path); return snapshot(path); },
        set: run('set'),
        create: run('create'),
        update: run('update'),
        delete: run('delete')
    };
}

const comparable = (value) => {
    if (value instanceof Timestamp) return value.ms;
    return isDate(value) ? value.getTime() : value;
};
const TESTS = {
    '==': (a, b) => a === b,
    '<': (a, b) => typeof a === typeof b && a < b,
    '<=': (a, b) => typeof a === typeof b && a <= b,
    '>': (a, b) => typeof a === typeof b && a > b,
    '>=': (a, b) => typeof a === typeof b && a >= b
};

function query(path, { filters = [], order = null, max = Infinity } = {}) {
    const next = (change) => query(path, { filters, order, max, ...change });
    return {
        where(field, operator, value) {
            if (!TESTS[operator]) throw new Error(`The fake does not know the operator ${operator}`);
            return next({ filters: [...filters, { field, operator, value: comparable(value) }] });
        },
        orderBy: (field, direction = 'asc') => next({ order: { field, direction } }),
        limit: (n) => next({ max: n }),
        async get() {
            await touch('query', path);
            const ranged = new Set(filters.filter((f) => f.operator !== '==').map((f) => f.field));
            if (order) ranged.add(order.field);
            const equal = filters.filter((f) => f.operator === '==' && !ranged.has(f.field));
            if (ranged.size > 1 || (ranged.size === 1 && equal.length)) throw failure(9, 'The query requires a composite index');

            let found = [...documents.keys()]
                .filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
                .map(snapshot);
            found = found.filter((snap) => filters.every(({ field, operator, value }) => TESTS[operator](comparable(snap.data()[field]), value)));
            if (order) {
                const sign = order.direction === 'desc' ? -1 : 1;
                found = found.filter((snap) => order.field in snap.data())
                    .sort((a, b) => sign * (comparable(a.data()[order.field]) - comparable(b.data()[order.field])));
            }
            const docs = found.slice(0, max);
            return { docs, size: docs.length, empty: docs.length === 0, forEach: (visit) => docs.forEach(visit) };
        }
    };
}

function collection(path) {
    return {
        ...query(path),
        path,
        doc: (id) => {
            const name = id === undefined ? autoId() : id;
            if (typeof name !== 'string' || !name || name.includes('/')) throw new Error(`Bad document id in ${path}: ${String(name)}`);
            return doc(`${path}/${name}`);
        },
        async add(data) {
            const ref = doc(`${path}/${autoId()}`);
            await ref.create(data);
            return ref;
        }
    };
}

function writer() {
    const operations = [];
    const queue = (kind) => (ref, ...args) => { operations.push([kind, ref.path, args]); };
    return {
        set: queue('set'),
        create: queue('create'),
        update: queue('update'),
        delete: queue('delete'),
        commit() {
            for (const [kind, path, args] of operations) apply[kind](path, ...args);
        }
    };
}

/* Transactions run one after another: that is the guarantee the real ones give. */
let previous = Promise.resolve();

const adminDb = {
    collection,
    doc,
    batch() {
        const batch = writer();
        return { ...batch, async commit() { await touch('batch', ''); batch.commit(); } };
    },
    runTransaction(work) {
        const turn = previous.then(async () => {
            await touch('transaction', '');
            const changes = writer();
            const result = await work({ ...changes, get: (ref) => ref.get() });
            changes.commit();
            return result;
        });
        previous = turn.catch(() => null);
        return turn;
    },
    async recursiveDelete(ref) {
        await touch('delete', ref.path);
        for (const path of [...documents.keys()]) {
            if (path === ref.path || path.startsWith(`${ref.path}/`)) documents.delete(path);
        }
    }
};

/* ----------------------------------------------------------------- auth */

const accounts = new Map();
const missing = () => Object.assign(new Error('There is no user record'), { code: 'auth/user-not-found' });
const account = (uid) => {
    if (!accounts.has(uid)) throw missing();
    return accounts.get(uid);
};

const adminAuth = {
    async getUser(uid) { await touch('auth.get', uid); return { ...account(uid) }; },
    async getUserByEmail(email) {
        await touch('auth.get', email);
        const found = [...accounts.values()].find((item) => item.email === email);
        if (!found) throw missing();
        return { ...found };
    },
    async createUser(data) {
        await touch('auth.create', data.email);
        if ([...accounts.values()].some((item) => item.email === data.email)) {
            throw Object.assign(new Error('The email address is already in use'), { code: 'auth/email-already-exists' });
        }
        const uid = `uid${String(counter += 1).padStart(25, '0')}`;
        accounts.set(uid, { uid, ...data });
        return { uid };
    },
    async setCustomUserClaims(uid, claims) { await touch('auth.claims', uid); account(uid).claims = claims; },
    async updateUser(uid, data) { await touch('auth.update', uid); Object.assign(account(uid), data); },
    async deleteUser(uid) { await touch('auth.delete', uid); account(uid); accounts.delete(uid); },
    async verifyIdToken() { throw new Error('the bot never presents an ID token'); }
};

/* -------------------------------------------------------------- control */

export const store = {
    accounts,
    documents,
    get: (path) => copy(documents.get(path)),
    put: (path, data) => write(path, data),
    list: (prefix) => [...documents.keys()].filter((key) => key.startsWith(`${prefix}/`)).map((key) => ({ path: key, ...copy(documents.get(key)) })),
    /** Everything that is stored, as one string: what a leak check searches. */
    dump: () => JSON.stringify([...documents.entries()]),
    clear() { documents.clear(); accounts.clear(); faults.fail = null; faults.delay = null; }
};

export function initAdmin() {
    return { adminAuth, adminDb, FieldValue, Timestamp };
}
export default { initAdmin };
