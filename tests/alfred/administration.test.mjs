/* ALFRED: finding students, subscriptions, account states, deletion, reports. */
import {
    DAY, DIRECTOR, MINUTE, OWNER, PASSWORD, about, buttonUpdate, byLogin, call, checkLeaks, daysLeft, deliver, eq, findButton,
    forward, labels, later, model, ok, press, report, reset, say, section, store, student, telegram, textOf, user, watch, words
} from './world.mjs';

process.stdout.write('\nALFRED: administration\n');

const find = (query) => call('find_student', { query });
const days = (students, amount, unit = 'day', direction = 'add') => call('change_days', { students, amount, unit, direction });
const state = (students, action, more = {}) => call('set_account_state', { students, action, ...more });
const subscribe = (student_, args) => call('set_subscription', { student: student_, courses: [], course_mode: 'replace', ...args });
const exists = (uid) => [Boolean(user(uid)), store.accounts.has(uid)];

/* --------------------------------------------------------------- people */
section('finding a student and staying on him');
{
    reset();
    const uid = student('Karimov Shaxzod', 'karimovshaxzod', { days: 20 });
    const aziz = student('Aliyev Aziz', 'aliyevaziz', { days: 20 });
    model(find('Shaxzod'));
    const card = await say('найди Shaxzod');
    ok('the card', /Karimov Shaxzod/.test(textOf(card)) && /осталось 20 дней/.test(textOf(card)), textOf(card));
    model(days(['CURRENT'], 10));
    ok('"ему" is the student on the card', /✅ Добавлено: 10 дней/.test(textOf(await say('добавь ему 10 дней'))) && about(daysLeft(user(uid)), 30));
    model(days(['CURRENT'], 10));
    const again = await say('добавь ему 10 дней');
    ok('the same order twice in ten minutes is questioned', about(daysLeft(user(uid)), 30) && /уже выполнена/.test(textOf(again)), textOf(again));
    await press('Отмена');
    ok('cancel changes nothing', about(daysLeft(user(uid)), 30));

    model(days(['Aliyev Aziz'], 2, 'week'));
    await say('Aliyev Azizga 2 hafta qo‘sh');
    ok('a student named in Uzbek, with a case ending', about(daysLeft(user(aziz)), 34), daysLeft(user(aziz)));
    model(days(['CURRENT'], 1, 'month'));
    await say('yana unga bir oy qo‘sh');
    ok('"unga" is the last one named', about(daysLeft(user(aziz)), 64) && about(daysLeft(user(uid)), 30), daysLeft(user(aziz)));

    later(40 * MINUTE);
    model(days(['CURRENT'], 5));
    const stale = await say('добавь ему 5 дней');
    ok('after a long pause the name is confirmed first', /Aliyev Aziz/.test(textOf(stale)) && labels(stale).some((l) => /Добавить/.test(l))
        && about(daysLeft(user(aziz)), 64), textOf(stale));

    await say('/new');
    model(days(['CURRENT'], 5));
    ok('with nobody in mind ALFRED asks who', /О каком ученике/.test(textOf(await say('добавь ему 5 дней'))));
    eq('/new empties the memory', store.get(`alfredChats/${OWNER}`).history.filter((item) => /Shaxzod/.test(item.text)), []);

    const reply = card[0];
    model(days(['CURRENT'], 3));
    await say('добавь 3 дня', { reply });
    ok('a reply to a card is about that card', about(daysLeft(user(uid)), 33), daysLeft(user(uid)));
}

section('several students with one name');
{
    reset();
    const vali = student('Aliyev Vali', 'aliyevvali', { days: 10 });
    const aziz = student('Aliyev Aziz', 'aliyevaziz', { days: 10 });
    model(days(['Алиев'], 15));
    let shown = await say('добавь Алиеву 15 дней');
    ok('ALFRED shows both and asks', labels(shown).length === 3 && /Кого выбрать/.test(textOf(shown)), textOf(shown));
    ok('nobody is changed meanwhile', about(daysLeft(user(vali)), 10) && about(daysLeft(user(aziz)), 10));
    await press('Aliyev Vali');
    ok('the chosen one gets the days, the other does not', about(daysLeft(user(vali)), 25) && about(daysLeft(user(aziz)), 10));

    model(days(['aliyevaziz'], 15));
    shown = await say('добавь Алиеву 15 дней');
    ok('the model cannot choose between namesakes', /Кого выбрать/.test(textOf(shown)) && about(daysLeft(user(aziz)), 10), textOf(shown));
    await press('Отмена');
    model(find('aliyevaziz'), days(['aliyevaziz'], 12));
    await say('/new');
    await say('покажи aliyevaziz');
    shown = await say('добавь Алиеву 12 дней');
    ok('not even the one just discussed, without asking', /Добавить 12 дней\?/.test(textOf(shown)) && about(daysLeft(user(aziz)), 10), textOf(shown));

    model(find('Aliev'));
    shown = await say('есть у нас Aliev?');
    ok('a search with several answers is a list', /1\. Aliyev Aziz/.test(textOf(shown)) && /2\. Aliyev Vali/.test(textOf(shown)), textOf(shown));
    model(state(['aliyevvali'], 'freeze'));
    shown = await say('второго заморозь');
    ok('"the second one" comes from the list', /Aliyev Vali/.test(textOf(shown)) && user(vali).accountFreeze === undefined, textOf(shown));

    model(find('Rustamov Bek'));
    ok('nobody found is said plainly', /Не нашёл ученика «Rustamov Bek»/.test(textOf(await say('найди Rustamov Bek'))));
    model(find('Alieb Vali'));
    shown = await say('найди Alieb Vali');
    ok('a typo brings similar students, not an action', /Похожие/.test(textOf(shown)) && labels(shown).some((l) => /Aliyev Vali/.test(l)), textOf(shown));
}

/* -------------------------------------------------------- subscriptions */
section('days and subscriptions');
{
    reset();
    const uid = student('Karimov Shaxzod', 'karimovshaxzod', { days: 30 });
    const old = student('Tosheva Nigora', 'toshevanigora', { days: -20 });
    model(days(['karimovshaxzod'], 5, 'day', 'remove'));
    const shown = await say('убавь karimovshaxzod на 5 дней');
    ok('taking days away needs a button', about(daysLeft(user(uid)), 30) && labels(shown).some((l) => /Уменьшить/.test(l)), textOf(shown));
    await press('Уменьшить');
    ok('and then works', about(daysLeft(user(uid)), 25), daysLeft(user(uid)));

    model(days(['toshevanigora'], 30));
    ok('an ended subscription: ALFRED explains', /закончилась/.test(textOf(await say('добавь toshevanigora 30 дней'))) && daysLeft(user(old)) < 0);
    await press('Открыть с сегодня');
    ok('the days count from today', about(daysLeft(user(old)), 30), daysLeft(user(old)));

    model(subscribe('CURRENT', { courses: ['B1B2'] }));
    await say('переведи её на B1B2');
    await press('Изменить');
    ok('the course changes, the term stays', user(old).accessPacks.join() === 'B1B2' && about(daysLeft(user(old)), 30));

    model(subscribe('CURRENT', { courses: ['A1A2'], course_mode: 'add' }));
    await say('добавь ей ещё A1A2');
    await press('Изменить');
    eq('a course can be added to the present one', user(old).accessPacks, ['A1A2', 'B1B2']);

    const until = new Date(Date.now() + 100 * DAY).toISOString().slice(0, 10);
    model(subscribe('CURRENT', { until }));
    await say(`поставь ей доступ до ${until}`);
    await press('Изменить');
    ok('an exact date', Math.abs(daysLeft(user(old)) - 100) < 1.1, daysLeft(user(old)));

    model(subscribe('CURRENT', { close: true }));
    const closing = await say('закрой ей доступ');
    ok('closing warns about the days that are lost', /пропадут/.test(textOf(closing)) && user(old).subscription.active, textOf(closing));
    await press('Закрыть доступ');
    eq('closed', user(old).subscription.active, false);

    model(subscribe('CURRENT', { courses: ['A1A2'] }));
    await say('открой ей A1A2');
    await press('60 дней');
    ok('a course without a term: the term is asked', user(old).subscription.active && about(daysLeft(user(old)), 60), daysLeft(user(old)));

    const forever = student('Nazarov Jasur', 'nazarovjasur', { days: 'forever' });
    model(days(['nazarovjasur'], 10));
    ok('unlimited access is not shortened by adding days', /бессрочный/.test(textOf(await say('добавь nazarovjasur 10 дней')))
        && user(forever).subscription.endAt === null);
}

section('many students at once');
{
    reset();
    const a = [1, 2, 3].map((n) => student(`Aliyev Test${'abc'[n - 1]}`, `aliyevtest${n}`, { days: 10 * n }));
    const b = student('Botirov Testd', 'botirovtestd', { packs: ['B1B2'], days: 10 });
    const gone = student('Sodiqov Teste', 'sodiqovteste', { days: -3 });
    model(call('change_days', { group: { status: 'active', course: 'A1A2' }, direction: 'add', amount: 3, unit: 'day' }));
    const shown = await say('добавь 3 дня всем активным на A1A2');
    ok('a preview with the names first', /3 ученика/.test(textOf(shown)) && a.every((uid, i) => about(daysLeft(user(uid)), 10 * (i + 1))), textOf(shown));
    const done = await press('Добавить');
    ok('then everybody in the group', /Выполнено: 3 из 3/.test(textOf(done)) && a.every((uid, i) => about(daysLeft(user(uid)), 10 * (i + 1) + 3)), textOf(done));
    ok('and nobody else', about(daysLeft(user(b)), 10) && daysLeft(user(gone)) < 0);

    const all = (status, amount) => call('change_days', { group: { status }, direction: 'add', amount, unit: 'day' });
    model(all('all', 3));
    const everybody = textOf(await say('добавь всем 3 дня'));
    ok('"everybody" does not reopen what has ended', /4 ученика/.test(everybody) && /Без действующей подписки[^\n]*1 ученик/.test(everybody)
        && !/Sodiqov/.test(everybody), everybody);
    ok('and an accidental repetition is pointed out', /⚠️ 3 ученика из списка уже получили/.test(everybody), everybody);
    await press('Отмена');
    model(all('expired', 7));
    await say('у кого закончилась, добавь 7 дней');
    await press('Добавить');
    ok('unless exactly those are meant', about(daysLeft(user(gone)), 7) && about(daysLeft(user(b)), 10), daysLeft(user(gone)));

    model(state(['aliyevtest1', 'Botirov', 'Nobody Here'], 'freeze'));
    const named = await say('заморозь aliyevtest1, Botirov и Nobody Here');
    ok('who was not found is listed, not skipped', /Nobody Here: не найден/.test(textOf(named)) && /2 ученика/.test(textOf(named)), textOf(named));
    await press('Заморозить');
    ok('the others are frozen', user(a[0]).accountFreeze?.frozen && user(b).accountFreeze?.frozen && !user(a[1]).accountFreeze?.frozen);
}

/* -------------------------------------------------------- account state */
section('freeze, block, password, devices');
{
    reset();
    const uid = student('Karimova Madina', 'karimovamadina', { days: 30, deviceHashes: ['one', 'two'] });
    model(state(['Karimova Madina'], 'freeze', { reason: 'уехала' }));
    await say('заморозь Каримову Мадину, она уехала');
    await press('Заморозить');
    ok('frozen', user(uid).accountFreeze.frozen === true);
    later(10 * DAY);
    model(state(['CURRENT'], 'unfreeze'));
    await say('разморозь её');
    await press('Разморозить').catch(() => []);
    ok('ten days of pause cost nothing', user(uid).accountFreeze.frozen === false && about(daysLeft(user(uid)), 30), daysLeft(user(uid)));

    model(state(['karimovamadina'], 'block'));
    const shown = await say('заблокируй karimovamadina');
    ok('blocking needs a button', user(uid).blocked === false && findButton('Заблокировать').style === 'danger', textOf(shown));
    await press('Заблокировать');
    eq('blocked by the administrator', [user(uid).blocked, user(uid).blockedReason], [true, 'ADMIN_BLOCK']);
    model(state(['karimovamadina'], 'block'));
    ok('blocking twice is refused', /уже в этом состоянии/.test(textOf(await say('заблокируй karimovamadina'))));
    model(state(['karimovamadina'], 'unblock'));
    await say('разблокируй karimovamadina');
    eq('one clear order is enough to unblock', [user(uid).blocked, user(uid).deviceHashes.length], [false, 0]);

    model(call('reset_password', { student: 'karimovamadina' }));
    await say('сбрось пароль karimovamadina');
    eq('a password is not reset without a button', store.accounts.get(uid).password, 'the-learners-own');
    const result = textOf(await press('Сбросить пароль'));
    ok('the new one is shown once, here', result.includes(PASSWORD) && store.accounts.get(uid).password === PASSWORD
        && user(uid).forcePasswordChange === true, result);
    ok('and stored nowhere', !store.dump().includes(PASSWORD));

    store.put(`users/${uid}`, { ...user(uid), deviceHashes: ['phone', 'laptop'] });
    model(call('clear_devices', { student: 'CURRENT' }));
    await say('сбрось ей устройства');
    await press('Сбросить устройства');
    eq('devices are unlinked', user(uid).deviceHashes, []);

    const buttons = [['Прогресс', /Общий прогресс/], ['30 дней', /Добавить 30 дней\?/]];
    for (const [label, expected] of buttons) {
        await say('/find karimovamadina');
        ok(`the card button "${label}"`, expected.test(textOf(await press(label))));
    }
    ok('a button on the card asks before it changes anything', about(daysLeft(user(uid)), 30));
}

section('deletion');
{
    reset();
    const uid = student('Ergashev Ibroxim', 'ergashevibroxim', { days: 30 });
    const other = student('Karimova Madina', 'karimovamadina');
    const boss = student('Direktor Olim', 'olim_admin', { role: 'admin' });
    store.put(`users/${uid}/quizResults/one`, { score: 80 });
    model(call('delete_students', { students: ['ergashevibroxim'] }));
    let shown = await say('удали аккаунт ergashevibroxim');
    ok('the question names the student and the consequences', /Ergashev Ibroxim/.test(textOf(shown)) && /Вернуть их нельзя/.test(textOf(shown)), textOf(shown));
    eq('nothing is deleted yet', exists(uid), [true, true]);
    await press('Отмена');
    eq('cancelled', exists(uid), [true, true]);

    model(call('delete_students', { students: ['ergashevibroxim'] }));
    await say('удали аккаунт ergashevibroxim');
    await press('Лучше заблокировать');
    eq('blocking instead of deleting', [...exists(uid), user(uid).blocked], [true, true, true]);

    model(call('delete_students', { students: ['ergashevibroxim'] }));
    await say('всё-таки удали ergashevibroxim');
    later(11 * MINUTE);
    shown = await press('Подтвердить удаление');
    ok('the button dies after ten minutes', exists(uid)[0] && /больше не действует/.test(textOf(shown)), textOf(shown));

    model(call('delete_students', { students: ['ergashevibroxim', 'karimovamadina'] }));
    shown = await say('удали ergashevibroxim и karimovamadina');
    eq('two accounts: two separate buttons', labels(shown).filter((label) => /Подтвердить/.test(label)).length, 2);
    shown = await press('Подтвердить удаление');
    eq('one press deletes one account, completely', [exists(uid), exists(other), store.list(`users/${other}`).length], [[true, true], [false, false], 0]);
    ok('and says so', /✅ Аккаунт удалён/.test(textOf(shown)), textOf(shown));

    model(call('delete_students', { students: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'] }));
    ok('mass deletion does not exist', /только поштучно/.test(textOf(await say('удали всех: a1 b2 c3 d4 e5 f6'))));

    model(call('delete_students', { students: ['olim_admin'] }));
    ok('a member of staff cannot even be found', /Не нашёл/.test(textOf(await say('удали olim_admin'))) && exists(boss)[0]);
    const staff = store.dump();
    const card = findButton('Подтвердить удаление');
    for (const op of ['delete', 'block', 'password', 'd30', 'freeze']) {
        ok(`a forged button "${op}" does not reach staff`, /такого аккаунта уже нет/.test(textOf(await watch(() => deliver(buttonUpdate(`s:${op}:${boss}`, card.message))))));
    }
    eq('and changes nothing about them', JSON.stringify(user(boss)), JSON.stringify(Object.fromEntries(JSON.parse(staff))[`users/${boss}`]));
}

section('two operators');
{
    reset();
    const uid = student('Karimov Shaxzod', 'karimovshaxzod', { days: 20 });
    model(call('delete_students', { students: ['karimovshaxzod'] }));
    await say('удали karimovshaxzod', { from: OWNER });
    const { data } = findButton('Подтвердить удаление', OWNER);
    const stolen = await watch(() => deliver(buttonUpdate(data, { id: 1, chat: DIRECTOR }, DIRECTOR)));
    ok('a question belongs to the one who was asked', exists(uid)[0] && /больше не действует|endi ishlamaydi/.test(textOf(stolen)), textOf(stolen));
    model(days(['CURRENT'], 5));
    ok('and each has his own "him"', /О каком ученике/.test(textOf(await say('добавь ему 5 дней', { from: DIRECTOR }))));
}

/* -------------------------------------------------------------- reports */
section('lists, statistics, certificates, journal');
{
    reset();
    ['Anvar', 'Bobur', 'Davron', 'Elbek', 'Farrux', 'Gulnora', 'Hasan', 'Islom', 'Jahongir', 'Komil', 'Laylo', 'Mirjalol', 'Nodir',
        'Oybek', 'Pulat', 'Rustam', 'Sanjar', 'Timur', 'Umida', 'Vohid', 'Yusuf', 'Zafar', 'Akrom', 'Botir', 'Dilshod']
        .forEach((name, i) => student(`Aliyev ${name}`, `aliyevname${i}`, { days: 3 + i }));
    student('Karimova Madina', 'karimovamadina', { packs: ['B1B2'], days: -2, forcePasswordChange: true });
    student('Karimova Madina', 'karimovamadina2', { days: null });
    const certified = student('Sobirov Temur', 'sobirovtemur', { blocked: true });
    const number = 'UZD-A1-2026-000123';
    const certificate = { certificateNumber: number, userId: certified, course: 'A1', status: 'active', issueDate: new Date(), userName: 'Sobirov Temur' };
    store.put(`users/${certified}/certificates/${number}`, certificate);
    store.put(`certificateRegistry/${number}`, certificate);

    const list = (filter, more = {}) => call('list_students', { filter, ...more });
    const expectations = [
        ['expiring', {}, 'у кого заканчивается подписка?', /\(7 дней\): 5/],
        ['expired', {}, 'у кого закончилась?', /закончилась: 1/],
        ['no_access', {}, 'кто без доступа?', /: 2/],
        ['blocked', {}, 'кто заблокирован?', /Sobirov Temur/],
        ['frozen', {}, 'кто заморожен?', /Таких учеников нет/],
        ['duplicates', {}, 'есть дубликаты?', /Одинаковые имена: 2/],
        ['temporary_password', {}, 'кто не сменил пароль?', /: 1/],
        ['never_opened', { course: 'B1B2' }, 'кто на B1B2 ни разу не занимался?', /B1B2: 1/],
        ['inactive', {}, 'кто давно не заходил?', /больше 14 дней/],
        ['new', {}, 'кто новый за неделю?', /Новые за 7 дней/]
    ];
    for (const [filter, more, phrase, expected] of expectations) {
        model(list(filter, more));
        const shown = textOf(await say(phrase));
        ok(`list: ${filter}`, expected.test(shown), shown);
    }
    model(list('all'));
    const first = await say('покажи всех');
    ok('a long list comes in pages', /28/.test(textOf(first)) && /\(1\/2\)/.test(textOf(first)) && labels(first).includes('▶️'), textOf(first).slice(0, 200));
    ok('the next page', /21\. /.test(textOf(await press('▶️'))));

    const stats = textOf(await say('/stats'));
    ok('statistics', /Всего: 28/.test(stats) && /A1A2: 27/.test(stats) && /B1B2: 1/.test(stats) && /Заблокированы: 1/.test(stats), stats);
    model(call('find_certificates', { query: number }));
    ok('a certificate by number', /Sobirov Temur/.test(textOf(await say(`найди сертификат ${number}`))));
    model(call('find_certificates', { query: 'sobirov' }));
    ok('a certificate by name', textOf(await say('сертификаты Sobirov')).includes(number));
    model(call('student_progress', { student: 'sobirovtemur' }));
    ok('progress of a student', /Общий прогресс/.test(textOf(await say('покажи прогресс sobirovtemur'))));

    model(call('change_days', { students: ['aliyevname3'], direction: 'add', amount: 4, unit: 'day', more_steps: true }),
        words('Доступ aliyevname3 продлён на 4 дня.'));
    const both = textOf(await say('добавь aliyevname3 4 дня и напиши итог одной фразой'));
    ok('a tool and an answer in one request', /✅/.test(both) && /продлён на 4 дня/.test(both), both);
    const journal = textOf(await say('/journal'));
    ok('the journal names the operation, the student and the operator', /дни \+4 · aliyevname3 · ID 700000001/.test(journal), journal);
    ok('expiring with a number of days', /\(30 дней\)/.test(textOf(await say('/expiring 30'))));
}

section('both languages');
{
    reset();
    student('Karimov Shaxzod', 'karimovshaxzod', { days: 20 });
    const uz = async (text, ...steps) => { model(...steps); return textOf(await say(text, { from: DIRECTOR })); };
    ok('Uzbek in, Uzbek out', /kun qoldi/.test(await uz('Shaxzodni top', find('Shaxzod'))));
    ok('Uzbek Cyrillic too', /10 kun qo‘shildi/.test(await uz('унга 10 кун қўш', days(['CURRENT'], 10))));
    ok('a Russian message switches back', /осталось 30 дней/.test(await uz('покажи его карточку', find('CURRENT'))));
    ok('a bare name keeps the language of the conversation', /осталось/.test(await uz('Karimov Shaxzod', find('Karimov Shaxzod'))));
    const shown = textOf(await forward(['Ergashev Ibroxim\n+998901234567\nB1B2 daraja\n2 oylik dostup'], { from: DIRECTOR }));
    ok('a forwarded Uzbek form does not change it', /Создать аккаунт\?/.test(shown) && byLogin('ergashevibroxim') === null, shown);
}

ok('every message had a chat of an operator', telegram.messages.every((item) => [OWNER, DIRECTOR].includes(item.chat)));
checkLeaks();
report('administration');
