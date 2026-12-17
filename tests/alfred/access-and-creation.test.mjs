/* ALFRED: who may talk to the bot, and creating accounts, one or many. */
import {
    DAY, DIRECTOR, MINUTE, OWNER, PASSWORD, STRANGER, about, ai, buttonUpdate, byLogin, call, checkLeaks, daysLeft, deliver, eq,
    faults, findButton, forward, idle, labels, later, logs, messageUpdate, model, ok, press, report, reset, say, section,
    settings, store, student, telegram, textOf, user, vercel, watch, words
} from './world.mjs';

process.stdout.write('\nALFRED: access and creation\n');

const FORM = 'Ergashev Ibroxim\n+998901234567\nB1B2 daraja\n100% to‘lov\n2 oylik dostup';
const accounts = () => store.list('users').filter((item) => item.path.split('/').length === 2);
const chat = (id) => store.get(`alfredChats/${id}`);

/* ------------------------------------------------------------------ door */
section('the webhook');
{
    eq('GET is refused', (await deliver({}, { method: 'GET' })).status, 405);
    eq('no secret header', (await deliver(messageUpdate(FORM), { secret: null })).status, 401);
    eq('a wrong secret', (await deliver(messageUpdate(FORM), { secret: 'test-only-webhook-secres' })).status, 401);
    settings({ ALFRED_TELEGRAM_WEBHOOK_SECRET: '' });
    eq('no secret configured: the bot is off', (await deliver(messageUpdate(FORM), { secret: '' })).status, 503);
    settings({ ALFRED_TELEGRAM_BOT_TOKEN: '' });
    eq('no token configured: the bot is off', (await deliver(messageUpdate(FORM))).status, 503);
    await idle();
    eq('none of these reached Telegram or the database', [telegram.calls.length, store.documents.size], [0, 0]);

    settings();
    for (const junk of [null, [], {}, { update_id: 'x' }, { update_id: 1 }, { update_id: 2, message: {} }, { update_id: 3, edited_message: {} }]) {
        eq(`junk is answered and ignored: ${JSON.stringify(junk)}`, (await deliver(junk || undefined)).status, 200);
    }
    await idle();
    eq('junk leaves no trace', store.documents.size, 0);
}

section('who may command');
{
    reset();
    student('Karimov Shaxzod', 'karimovshaxzod');
    const before = store.dump();
    const answer = await say(FORM, { from: STRANGER });
    await say('/stats', { from: STRANGER });
    await say('удали karimovshaxzod', { from: STRANGER });
    eq('a stranger gets no answer to commands', answer.length, 0);
    ok('a stranger learns only his own number', /Telegram ID: 700000009/.test(textOf(await say('/start', { from: STRANGER }))));
    await watch(() => deliver(buttonUpdate(`s:block:${accounts()[0].path.split('/')[1]}`, { id: 1, chat: STRANGER }, STRANGER)));
    eq('nothing a stranger does touches the database', store.dump(), before);
    eq('or costs an AI request', ai.requests.length, 0);

    settings({ ALFRED_ALLOWED_USER_IDS: `${OWNER},${DIRECTOR},${STRANGER}` });
    eq('three operators configured: nobody is let in', (await say(FORM)).length, 0);
    settings({ ALFRED_ALLOWED_USER_IDS: '@sardor' });
    eq('a user name instead of a number: nobody is let in', (await say(FORM)).length, 0);
    settings({ ALFRED_ALLOWED_USER_IDS: '' });
    eq('an empty list: nobody is let in', (await say(FORM)).length, 0);

    settings();
    const group = { id: -100500, type: 'supergroup' };
    await say(FORM, { chat: group });
    eq('in a group the owner\'s form is ignored', accounts().length, 1);
    ok('a command in a group is refused', /только в личном чате/.test(textOf(await say('/stats', { chat: group }))));
    ok('both operators are let in', /Аккаунт создан|Akkaunt yaratildi/.test(textOf(await say(FORM, { from: DIRECTOR }))));
}

section('every update once, the answer to Telegram first');
{
    reset();
    later(5000);
    const update = messageUpdate(FORM);
    let settled = false;
    const shown = await watch(async () => {
        eq('Telegram has its answer', (await deliver(update)).status, 200);
        settled = accounts().length > 0;
    });
    ok('before the work is finished', !settled && shown.length === 1);
    const again = await watch(async () => { await deliver(update); await deliver(update); });
    eq('the same update repeated by Telegram does nothing', [again.length, accounts().length], [0, 1]);

    reset();
    vercel.waitUntil = false;
    later(5000);
    await deliver(messageUpdate(FORM));
    eq('without waitUntil the work is done before the answer', accounts().length, 1);
}

/* -------------------------------------------------------------- creation */
section('one account');
{
    reset();
    const shown = textOf(await say(FORM));
    const created = byLogin('ergashevibroxim');
    for (const part of ['Ergashev Ibroxim', 'ergashevibroxim', PASSWORD, 'B1B2', 'осталось 60 дней|60 kun qoldi']) {
        ok(`the answer shows ${part}`, new RegExp(part).test(shown), shown);
    }
    eq('the account', [created.displayName, created.role, created.accessPacks, created.forcePasswordChange, created.createdBy],
        ['Ergashev Ibroxim', 'customer', ['B1B2'], true, 'telegram:700000001']);
    ok('60 days of access', about(daysLeft(created), 60), daysLeft(created));
    eq('the password works for the first sign-in', [...store.accounts.values()][0].password, PASSWORD);
    eq('a complete form needs no AI', ai.requests.length, 0);
    ok('the platform\'s own audit log has it', store.list('adminAuditLogs').some((item) => item.action === 'create-user' && item.actorUid === 'telegram:700000001'));
    const [entry] = store.list('alfredActions');
    eq('the journal has it with the Telegram ID', [entry.operation, entry.telegramUserId, entry.ok, entry.targetUsername],
        ['create', '700000001', true, 'ergashevibroxim']);
    ok('the password is not stored in the database', !store.dump().includes(PASSWORD));
    ok('the phone is not stored in the database', !/90\s?123/.test(store.dump()));
    ok('the text of a handled message is dropped', store.list(`alfredChats/${OWNER}`).every((item) => item.state === 'done' && !item.text));

    reset();
    await say('Создай аккаунт\nКаримова Мадина Алишер кизи\nA1A2, 2,5 месяца');
    const cyrillic = byLogin('karimovamadina');
    ok('a Cyrillic name becomes Latin', /^Karimova Madina/.test(cyrillic?.displayName || ''), JSON.stringify(accounts().map((item) => item.username)));
    ok('two and a half months are 75 days', cyrillic && about(daysLeft(cyrillic), 75));

    reset();
    model(call('create_students', { students: [{ name: 'Эргашева Камола', courses: ['A1A2'], amount: 3, unit: 'month' }] }));
    const spoken = textOf(await say('Альфред, нужен аккаунт для Эргашевой Камолы, она берёт а1а2 на 3 месяца, уже оплатила'));
    const kamola = byLogin('ergashevakamola');
    ok('a sentence goes through the model', Boolean(kamola) && about(daysLeft(kamola), 90), spoken);

    reset();
    settings({ ALFRED_TEMP_PASSWORD: 'random' });
    const random = /(?:Пароль|Parol): (\d{10})/.exec(textOf(await say(FORM)));
    ok('random passwords on request', random && random[1] !== PASSWORD && [...store.accounts.values()][0].password === random[1]);
    ok('a random password is not stored either', random && !store.dump().includes(random[1]) && !logs.join().includes(random[1]));
}

section('a reply to an application');
{
    reset();
    const shown = await say('создай', { reply: { id: 7, text: FORM, human: true } });
    ok('"создай" in reply to a form reads the form, and asks', accounts().length === 0 && /Создать аккаунт\?/.test(textOf(shown)), textOf(shown));
    await press('Создать');
    ok('created after the button', Boolean(byLogin('ergashevibroxim')));
    reset();
    const long = await say('Создай аккаунт Ergashev Ibroxim A1A2 3 года');
    ok('three years at once are confirmed first', accounts().length === 0 && labels(long).some((label) => /Создать/.test(label)), textOf(long));
}

section('what is missing is asked');
{
    reset();
    const shown = await say('Ergashev Ibroxim\n+998901234567\n100% to‘lov');
    ok('no course: a question with both courses', labels(shown).includes('A1A2') && labels(shown).includes('B1B2'), textOf(shown));
    eq('nothing is created before the answer', accounts().length, 0);
    await press('B1B2');
    eq('the button completes the request', byLogin('ergashevibroxim')?.accessPacks, ['B1B2']);

    reset();
    model(call('create_students', { students: [{ name: 'Madina', courses: ['A1A2'] }] }));
    ok('a first name alone is not enough', /фамилия и имя/.test(textOf(await say('создай аккаунт Madina A1A2'))) && accounts().length === 0);

    reset();
    model(call('create_students', { students: [{ name: 'Petrov Ivan', courses: ['A1A2'] }] }),
        words('Как зовут ученика? Напишите фамилию и имя.'));
    ok('a name the model made up is rejected', /Как зовут/.test(textOf(await say('создай ещё один аккаунт на A1A2'))) && accounts().length === 0);

    reset();
    const partial = await say('Ergashev Ibroxim\nB1B2\n50% to‘lov\n2 oylik');
    ok('partial payment is not created silently', accounts().length === 0 && /Оплата неполная|To‘lov to‘liq emas/.test(textOf(partial)), textOf(partial));
}

section('an account that already exists');
{
    reset();
    const uid = student('Ergashev Ibroxim', 'ergashevibroxim', { packs: ['B1B2'], days: 10 });
    let shown = await say(`Создай аккаунт\n${FORM}`);
    ok('no duplicate, a question instead', accounts().length === 1 && /уже занят/.test(textOf(shown)), textOf(shown));
    await press('Продлить ему на 60 дней');
    ok('the same person: the term is extended', about(daysLeft(user(uid)), 70), daysLeft(user(uid)));
    eq('and nothing is created', accounts().length, 1);

    later(20 * MINUTE);
    await say(`Создай аккаунт\n${FORM}`);
    await press('Создать как ergashevibroxim2');
    ok('a namesake gets his own login', Boolean(byLogin('ergashevibroxim2')));

    reset();
    const other = student('Ergashev Ibroxim', 'ergashevibroxim', { packs: ['A1A2'], days: 90 });
    shown = await say(`Создай аккаунт\n${FORM}`);
    ok('another course for a present student', labels(shown).some((label) => /Открыть ему B1B2 на 60 дней/.test(label)), labels(shown).join());
    shown = await press('Открыть ему B1B2');
    ok('is confirmed with the result on the card', /A1A2 \+ B1B2/.test(textOf(shown)), textOf(shown));
    await press('Изменить');
    eq('the second course is added', user(other).accessPacks, ['A1A2', 'B1B2']);
    ok('the longer term is kept', about(daysLeft(user(other)), 90), daysLeft(user(other)));

    reset();
    student('Ergashev Ibroxim', 'ergashevibroxim_old');
    shown = await say(`Создай аккаунт\n${FORM}`);
    ok('the same name under another login: a warning first', accounts().length === 1 && /Похожий ученик/.test(textOf(shown)), textOf(shown));
    await press('Создать');
    ok('created after the button', Boolean(byLogin('ergashevibroxim')));

    reset();
    student('Ergashev Ibroxim', 'ergashevibroxim_old');
    await say('Создай аккаунт\nErgashev Ibroxim\n+998901234567');
    await press('A1A2');
    eq('a namesake without a course is asked for the course', byLogin('ergashevibroxim')?.accessPacks, ['A1A2']);
}

section('many accounts');
const batch = (n) => Array.from({ length: n }, (_, i) => {
    const letter = String.fromCharCode(97 + i);
    return `${i % 2 ? 'Karimov' : 'Aliyev'} Student${letter}\n+99890123456${i % 10}\n${i % 3 ? 'A1A2' : 'B1B2'} daraja\n100% to‘lov\n${i % 4 ? 2 : 3} oylik dostup`;
});
{
    reset();
    const asked = ai.requests.length;
    let shown = await forward(batch(6), { comment: 'Альфред, создай аккаунты этим ученикам' });
    eq('a comment and six forwarded forms make one preview', shown.length, 1);
    ok('for all six', /Заявок: 6\. Готовы к созданию: 6/.test(textOf(shown)), textOf(shown));
    eq('nothing is created yet', accounts().length, 0);
    shown = await press('Создать (6)');
    eq('one button creates them all', accounts().length, 6);
    ok('the result names everybody', /Выполнено: 6 из 6/.test(textOf(shown)) && /karimovstudentb/.test(textOf(shown)), textOf(shown));
    ok('with the password', textOf(shown).includes(PASSWORD));
    ok('each with his own course and term', about(daysLeft(byLogin('aliyevstudenta')), 90)
        && byLogin('aliyevstudenta')?.accessPacks.join() === 'B1B2' && about(daysLeft(byLogin('karimovstudentb')), 60));
    eq('no AI request was needed', ai.requests.length, asked);

    const { message, data } = { message: shown[0], data: telegram.calls.filter((item) => item.method === 'sendMessage').map((item) => item.body.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data).find((item) => /^y:/.test(item || '')) };
    const repeated = await watch(() => deliver(buttonUpdate(data, message)));
    ok('the pressed button does not work twice', accounts().length === 6 && /уже сработала/.test(textOf(repeated)), textOf(repeated));

    reset();
    /* each message may have to wake the function up first */
    const date = Math.floor(Date.now() / 1000);
    shown = await watch(async () => {
        await deliver(messageUpdate('Создай аккаунты', { date }));
        for (const text of batch(3)) {
            await new Promise((resolve) => setTimeout(resolve, 1800));
            await deliver(messageUpdate(text, { date, forwarded: true }));
        }
    });
    ok('forms that arrive slowly still make one preview', shown.length === 1 && /Заявок: 3/.test(textOf(shown)), textOf(shown));

    reset();
    await say(batch(20).join('\n\n'));
    const { message: question, data: yes } = findButton('20');
    await watch(() => Promise.all([deliver(buttonUpdate(yes, question)), deliver(buttonUpdate(yes, question)), deliver(buttonUpdate(yes, question))]));
    eq('twenty in one message, the button pressed three times at once', [accounts().length, store.list('adminAuditLogs').length], [20, 20]);

    reset();
    student('Aliyev Studenta', 'aliyevstudenta');
    const mixed = [...batch(3), 'Aliyev Studentc\nA1A2\n2 oylik', 'Tursunov Doniyor\n+998901234567\n2 oylik'];
    shown = textOf(await forward(mixed));
    ok('only what is clear can be created', /Заявок: 5\. Готовы к созданию: 2/.test(shown), shown);
    ok('each obstacle is named', /1\. ⚠️ Aliyev Studenta: уже есть/.test(shown) && /4\. ⚠️ Aliyev Studentc: повтор/.test(shown)
        && /5\. ⚠️ Tursunov Doniyor: не указан курс/.test(shown), shown);
    await press('Создать (2)');
    eq('the rest is left alone', accounts().length, 3);

    reset();
    await say(batch(5).join('\n\n'));
    faults.fail = (kind, path) => (kind === 'auth.create' && path.startsWith('karimovstudentb') ? new Error('backend is down') : null);
    shown = textOf(await press('5'));
    ok('one failure does not stop or hide the others', accounts().length === 4 && /(?:4 из 5|5 tadan 4)/.test(shown)
        && /❌ Karimov Studentb/.test(shown), shown);

    reset();
    ok('more than fifty at once are refused', /не больше 50|50 ta akkaunt/.test(textOf(await say(
        Array.from({ length: 51 }, (_, i) => `Aliyev Bek${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} A1A2 2 oylik`).join('\n')))) && accounts().length === 0);
}

section('lost answers');
{
    reset();
    faults.fail = (kind, path) => (kind === 'create' && path.startsWith('adminAuditLogs') ? new Error('audit is down') : null);
    ok('a failed audit record does not undo the account', /✅/.test(textOf(await say(FORM))) && accounts().length === 1);

    reset();
    let broken = false;
    faults.fail = (kind, path) => {
        if (kind === 'set' && path.startsWith('users/')) { broken = true; return Object.assign(new Error('14 UNAVAILABLE'), { code: 14 }); }
        return null;
    };
    const shown = textOf(await say(FORM));
    ok('a failed write is reported as failed', broken && /❌/.test(shown) && !/✅/.test(shown), shown);
    eq('and leaves no half-made sign-in account', store.accounts.size, 0);

    reset();
    faults.fail = (kind, path) => (kind === 'query' && path === 'users' ? Object.assign(new Error('14 UNAVAILABLE'), { code: 14 }) : null);
    const down = textOf(await say(FORM));
    ok('the database is down: said plainly, nothing is claimed', /База данных|Ma’lumotlar bazasi/.test(down) && accounts().length === 0, down);
    faults.fail = null;
    ok('and the bot works again afterwards', /✅/.test(textOf(await say(FORM))));
}

section('trying the bot out: nothing is changed');
{
    reset();
    settings({ ALFRED_DRY_RUN: '1' });
    const shown = textOf(await say(FORM));
    ok('the dry run says so', /тестовый режим|sinov rejimi/.test(shown) && accounts().length === 0, shown);
}

ok('the chat record stays small', JSON.stringify(chat(OWNER) || {}).length < 20000);
checkLeaks();
report('access and creation');
