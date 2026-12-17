/**
 * texts.js — everything ALFRED says on its own, in Russian and in Uzbek.
 * Each entry is [Russian, Uzbek]; an entry that needs values is a function.
 */

export function plural(n, one, few, many) {
    const tail = Math.abs(n) % 100;
    if (tail > 10 && tail < 20) return many;
    if (tail % 10 === 1) return one;
    return tail % 10 > 1 && tail % 10 < 5 ? few : many;
}

const dni = (n) => `${n} ${plural(n, 'день', 'дня', 'дней')}`;
const kun = (n) => `${n} kun`;
const people = (n) => `${n} ${plural(n, 'ученик', 'ученика', 'учеников')}`;

const TEXT = {
    days: [dni, kun],
    people: [people, (n) => `${n} nafar o‘quvchi`],

    /* ---- service messages ---- */
    help: [
        '<b>ALFRED</b>, администратор UzdaRus. Пишите обычными словами, по-русски или по-узбекски.\n\n'
        + '<b>Ученики</b>\n'
        + '• Создай аккаунт Ergashev Ibroxim, B1B2, 2 месяца\n'
        + '• перешлите одну или сразу много заявок, я покажу список и создам всех\n'
        + '• Найди Shaxzod\n'
        + '• Сбрось пароль ergashevibroxim\n'
        + '• Сбрось устройства / Удали аккаунт\n\n'
        + '<b>Доступ</b>\n'
        + '• Добавь ему 10 дней / Убавь на 5 дней\n'
        + '• Поставь доступ до 1 марта / Переведи на B1B2\n'
        + '• Заморозь, разморозь, заблокируй, разблокируй\n'
        + '• Добавь 3 дня всем ученикам A1A2\n\n'
        + '<b>Отчёты</b>\n'
        + '• У кого заканчивается подписка на этой неделе?\n'
        + '• Кто давно не заходил? Кто заморожен? Есть ли дубликаты?\n'
        + '• Покажи прогресс Каримовой Мадины\n'
        + '• Сколько у нас учеников?\n'
        + '• Найди сертификат UZD-A1-2026-000123\n\n'
        + 'Команды: /find, /stats, /expiring, /journal, /new (начать с чистого листа).\n'
        + 'Удаление, блокировку, сброс пароля и массовые изменения я выполняю только после кнопки.',

        '<b>ALFRED</b>, UzdaRus administratori. Oddiy so‘zlar bilan yozing: o‘zbekcha yoki ruscha.\n\n'
        + '<b>O‘quvchilar</b>\n'
        + '• Ergashev Ibroximga akkaunt och, B1B2, 2 oylik\n'
        + '• bitta yoki birdaniga ko‘p arizani forward qiling, ro‘yxatni ko‘rsatib, hammasini yarataman\n'
        + '• Shaxzodni top\n'
        + '• ergashevibroxim parolini tikla\n'
        + '• Qurilmalarini tozala / Akkauntni o‘chir\n\n'
        + '<b>Dostup</b>\n'
        + '• Unga 10 kun qo‘sh / 5 kun kamaytir\n'
        + '• Dostupni 1-martgacha qil / B1B2 ga o‘tkaz\n'
        + '• Muzlat, muzlatishdan chiqar, blokla, blokdan chiqar\n'
        + '• A1A2 dagi hammaga 3 kun qo‘sh\n\n'
        + '<b>Hisobotlar</b>\n'
        + '• Bu hafta kimning obunasi tugaydi?\n'
        + '• Kim anchadan beri kirmagan? Kim muzlatilgan? Dublikatlar bormi?\n'
        + '• Karimova Madinaning natijalarini ko‘rsat\n'
        + '• Nechta o‘quvchimiz bor?\n'
        + '• UZD-A1-2026-000123 sertifikatini top\n\n'
        + 'Buyruqlar: /find, /stats, /expiring, /journal, /new (yangidan boshlash).\n'
        + 'O‘chirish, bloklash, parol tiklash va ommaviy o‘zgarishlar faqat tugma bosilgandan keyin bajariladi.'
    ],
    private_only: ['Я работаю только в личном чате.', 'Men faqat shaxsiy chatda ishlayman.'],
    text_only: ['Понимаю только текст. Пришлите команду или заявку словами.', 'Men faqat matnni tushunaman. Buyruq yoki arizani matn bilan yuboring.'],
    busy: ['Ещё выполняю предыдущую команду. Повторите через минуту.', 'Oldingi buyruq hali bajarilmoqda. Bir daqiqadan keyin qayta yuboring.'],
    too_many: ['Слишком много команд подряд. Подождите минуту.', 'Buyruqlar juda tez kelyapti. Bir daqiqa kuting.'],
    too_long: ['Сообщение слишком длинное. Пришлите заявки частями, до 50 за раз.', 'Xabar juda uzun. Arizalarni bo‘lib yuboring, bir martada 50 tagacha.'],
    db_down: ['База данных сейчас не отвечает. Повторите команду чуть позже.', 'Ma’lumotlar bazasi hozir javob bermayapti. Buyruqni birozdan keyin qayta yuboring.'],
    crashed: ['Внутренняя ошибка, команда прервалась. Прежде чем повторять, откройте карточку ученика и проверьте, что изменилось.',
        'Ichki xato, buyruq uzilib qoldi. Qayta yuborishdan oldin o‘quvchi kartasini ochib, nima o‘zgarganini tekshiring.'],
    interrupted: ['Обработка одной из прошлых команд прервалась. Я не повторяю её сам, чтобы не выполнить дважды. Проверьте ученика и, если нужно, отправьте команду ещё раз.',
        'Oldingi buyruqlardan birini bajarish uzilib qoldi. Ikki marta bajarilmasligi uchun uni o‘zim takrorlamayman. O‘quvchini tekshiring va kerak bo‘lsa, buyruqni qayta yuboring.'],
    cleared: ['Начинаем с чистого листа: история переписки и незавершённые подтверждения удалены.', 'Yangidan boshlaymiz: suhbat tarixi va tugallanmagan tasdiqlar o‘chirildi.'],
    stale_button: ['Эта кнопка больше не действует. Отправьте команду ещё раз.', 'Bu tugma endi ishlamaydi. Buyruqni qayta yuboring.'],
    used_button: ['Эта кнопка уже сработала.', 'Bu tugma allaqachon bosilgan.'],
    cancelled: ['Отменено. Ничего не изменено.', 'Bekor qilindi. Hech narsa o‘zgarmadi.'],
    working: ['⏳ Выполняю…', '⏳ Bajarilmoqda…'],
    not_understood: ['Не понял команду. Напишите одной фразой, что сделать и с каким учеником.', 'Buyruqni tushunmadim. Nima qilish va qaysi o‘quvchi bilan ekanini bitta gapda yozing.'],
    nothing_done: ['В этом сообщении я ничего не менял. Напишите команду одной фразой, например: «добавь Ergashev Ibroxim 10 дней».',
        'Bu xabar bo‘yicha hech narsani o‘zgartirmadim. Buyruqni bitta gapda yozing, masalan: «Ergashev Ibroximga 10 kun qo‘sh».'],

    /* ---- the model ---- */
    ai_off: ['OpenAI ещё не подключён: на сервере нет ключа OPENAI_API_KEY.', 'OpenAI hali ulanmagan: serverda OPENAI_API_KEY kaliti yo‘q.'],
    ai_failed: ['AI сейчас не отвечает. Ничего не изменено, повторите команду чуть позже.', 'AI hozir javob bermayapti. Hech narsa o‘zgarmadi, buyruqni birozdan keyin qayta yuboring.'],
    ai_rejected: ['OpenAI отклонил запрос. Проверьте ключ, баланс и название модели в настройках. Ничего не изменено.',
        'OpenAI so‘rovni rad etdi. Sozlamalarda kalit, balans va model nomini tekshiring. Hech narsa o‘zgarmadi.'],
    ai_limit: ['Дневной лимит обращений к AI исчерпан.', 'AI uchun kunlik limit tugadi.'],
    without_ai: ['Без AI работают готовые заявки, кнопки и команды /find, /stats, /expiring, /journal.', 'AI siz tayyor arizalar, tugmalar va /find, /stats, /expiring, /journal buyruqlari ishlaydi.'],

    /* ---- who ---- */
    who: ['О каком ученике речь? Напишите фамилию и имя или логин.', 'Qaysi o‘quvchi haqida gap ketyapti? Familiya va ismini yoki loginini yozing.'],
    not_found: [(q) => `Не нашёл ученика «${q}».`, (q) => `«${q}» degan o‘quvchi topilmadi.`],
    similar: ['Похожие:', 'O‘xshashlari:'],
    choose: [(q) => `По запросу «${q}» подходят несколько учеников. Кого выбрать?`, (q) => `«${q}» bo‘yicha bir nechta o‘quvchi topildi. Qaysi biri kerak?`],
    more_matches: [(n) => `…и ещё ${n}. Уточните имя или логин.`, (n) => `…va yana ${n} ta. Ism yoki loginni aniqlashtiring.`],
    unresolved: ['Не включены, уточните:', 'Kiritilmadi, aniqlashtiring:'],
    unresolved_many: ['подходят несколько', 'bir nechtasi mos keladi'],
    unresolved_none: ['не найден', 'topilmadi'],
    too_many_delete: [(max) => `Удаляю только поштучно: у каждого аккаунта своя кнопка, не больше ${max} за одно сообщение.`,
        (max) => `Faqat bittadan o‘chiraman: har bir akkauntning o‘z tugmasi bor, bitta xabarda ko‘pi bilan ${max} ta.`],
    group_empty: ['В этой группе сейчас нет учеников.', 'Bu guruhda hozir o‘quvchi yo‘q.'],
    group_large: [(n, max) => `В группе ${people(n)}, а за один раз можно изменить не больше ${max}. Сузьте условие.`,
        (n, max) => `Guruhda ${n} nafar o‘quvchi bor, bir martada esa ko‘pi bilan ${max} nafarni o‘zgartirish mumkin. Shartni aniqlashtiring.`],

    /* ---- student card ---- */
    login: ['Логин', 'Login'],
    password: ['Пароль', 'Parol'],
    course: ['Курс', 'Kurs'],
    access: ['Доступ', 'Dostup'],
    subscription: ['Подписка', 'Obuna'],
    devices: ['Устройства', 'Qurilmalar'],
    no_course: ['не назначен', 'tanlanmagan'],
    until: [(date) => `до ${date}`, (date) => `${date} gacha`],
    left: [(n) => `осталось ${dni(n)}`, (n) => `${kun(n)} qoldi`],
    ended: [(date) => `закончился ${date}`, (date) => `${date} da tugagan`],
    no_subscription: ['подписки нет', 'obuna yo‘q'],
    unlimited: ['бессрочный', 'muddatsiz'],
    frozen_since: [(date) => `❄️ Заморожен с ${date}, дни сохраняются`, (date) => `❄️ ${date} dan beri muzlatilgan, kunlar saqlanadi`],
    blocked: ['⛔ Заблокирован', '⛔ Bloklangan'],
    blocked_devices: ['⛔ Заблокирован: превышен лимит устройств', '⛔ Bloklangan: qurilmalar limiti oshgan'],
    password_waiting: ['Временный пароль ещё не сменён', 'Vaqtinchalik parol hali almashtirilmagan'],

    /* ---- buttons ---- */
    b_cancel: ['Отмена', 'Bekor qilish'],
    b_add: [(n) => `➕ ${dni(n)}`, (n) => `➕ ${kun(n)}`],
    b_analytics: ['📊 Прогресс', '📊 Natijalar'],
    b_freeze: ['❄️ Заморозить', '❄️ Muzlatish'],
    b_unfreeze: ['▶️ Разморозить', '▶️ Muzlatishdan chiqarish'],
    b_block: ['⛔ Заблокировать', '⛔ Bloklash'],
    b_unblock: ['✅ Разблокировать', '✅ Blokdan chiqarish'],
    b_password: ['🔑 Сбросить пароль', '🔑 Parolni tiklash'],
    b_devices: ['📱 Сбросить устройства', '📱 Qurilmalarni tozalash'],
    b_delete: ['🗑 Удалить', '🗑 O‘chirish'],
    b_card: ['👤 Карточка', '👤 Karta'],
    y_days: ['✅ Добавить', '✅ Qo‘shish'],
    y_days_less: ['✅ Уменьшить', '✅ Kamaytirish'],
    y_restart: ['✅ Открыть с сегодня', '✅ Bugundan ochish'],
    y_old_date: ['От старой даты', 'Eski sanadan'],
    y_create: ['✅ Создать', '✅ Yaratish'],
    y_create_n: [(n) => `✅ Создать (${n})`, (n) => `✅ Yaratish (${n})`],
    y_create_as: [(login) => `✅ Создать как ${login}`, (login) => `✅ ${login} qilib yaratish`],
    y_extend: [(n) => `➕ Продлить ему на ${dni(n)}`, (n) => `➕ Unga ${n} kun qo‘shish`],
    y_open: [(course, n) => `➕ Открыть ему ${course} на ${dni(n)}`, (course, n) => `➕ Unga ${course} ni ${n} kunga ochish`],
    y_subscription: ['✅ Изменить', '✅ O‘zgartirish'],
    y_close: ['✅ Закрыть доступ', '✅ Dostupni yopish'],
    y_delete: ['🗑 Подтвердить удаление', '🗑 O‘chirishni tasdiqlash'],
    y_block_instead: ['⛔ Лучше заблокировать', '⛔ Yaxshisi bloklash'],
    course_a: ['A1A2', 'A1A2'],
    course_b: ['B1B2', 'B1B2'],
    both_courses: ['Оба курса', 'Ikkala kurs'],

    /* ---- questions before an operation ---- */
    q_days: [(n) => `Добавить ${dni(n)}?`, (n) => `${kun(n)} qo‘shilsinmi?`],
    q_days_less: [(n) => `Уменьшить срок на ${dni(n)}?`, (n) => `Muddat ${n} kunga qisqartirilsinmi?`],
    q_restart: [(n) => `Подписка уже закончилась. Открыть доступ на ${dni(n)} с сегодняшнего дня?`, (n) => `Obuna tugagan. Bugundan boshlab ${n} kunga dostup ochilsinmi?`],
    q_freeze: ['Заморозить?', 'Muzlatilsinmi?'],
    q_unfreeze: ['Разморозить?', 'Muzlatishdan chiqarilsinmi?'],
    q_block: ['Заблокировать?', 'Bloklansinmi?'],
    q_unblock: ['Разблокировать?', 'Blokdan chiqarilsinmi?'],
    q_password: ['Сбросить пароль?', 'Parol tiklansinmi?'],
    q_devices: ['Сбросить привязанные устройства?', 'Biriktirilgan qurilmalar tozalansinmi?'],
    q_subscription: ['Изменить подписку?', 'Obuna o‘zgartirilsinmi?'],
    q_close: ['Закрыть доступ?', 'Dostup yopilsinmi?'],
    q_delete: ['Удалить аккаунт навсегда?', 'Akkaunt butunlay o‘chirilsinmi?'],
    q_create: ['Создать аккаунт?', 'Akkaunt yaratilsinmi?'],
    q_course: [(name) => `Какой курс открыть для ${name}?`, (name) => `${name} uchun qaysi kurs ochilsin?`],
    q_term: ['Действующей подписки нет. На какой срок открыть доступ?', 'Amaldagi obuna yo‘q. Dostup qancha muddatga ochilsin?'],
    q_full_name: ['Для логина нужны фамилия и имя. Напишите их вместе, например: Ergashev Ibroxim.', 'Login uchun familiya va ism kerak. Ikkalasini yozing, masalan: Ergashev Ibroxim.'],

    n_freeze: ['Доступ закроется, оплаченные дни сохранятся.', 'Dostup yopiladi, to‘langan kunlar saqlanadi.'],
    n_unfreeze: ['Срок сдвинется на время заморозки.', 'Muddat muzlatilgan vaqtga suriladi.'],
    n_block: ['Доступ закроется, а дни подписки продолжат идти.', 'Dostup yopiladi, obuna kunlari esa o‘taveradi.'],
    n_unblock: ['Привязанные устройства тоже сбросятся.', 'Biriktirilgan qurilmalar ham tozalanadi.'],
    n_password: ['Старый пароль перестанет работать, новый временный придёт сюда.', 'Eski parol ishlamay qoladi, yangi vaqtinchalik parol shu yerga keladi.'],
    n_devices_blocked: ['Аккаунт сейчас заблокирован, сброс устройств его разблокирует.', 'Akkaunt hozir bloklangan, qurilmalar tozalansa, blokdan chiqadi.'],
    n_delete: ['Профиль, прогресс и вход будут удалены. Вернуть их нельзя.', 'Profil, natijalar va kirish huquqi o‘chiriladi. Ularni qaytarib bo‘lmaydi.'],
    n_close: [(n) => `Оставшиеся ${dni(n)} пропадут. Чтобы их сохранить, лучше заморозить.`, (n) => `Qolgan ${kun(n)} yo‘qoladi. Saqlab qolish uchun muzlatgan ma’qul.`],
    n_ends_now: ['Доступ закроется сразу.', 'Dostup darhol yopiladi.'],
    n_frozen: ['Аккаунт заморожен: доступ откроется после разморозки.', 'Akkaunt muzlatilgan: dostup muzlatishdan chiqarilgach ochiladi.'],
    n_no_course: ['Курс ученику не назначен, без него доступ не откроется.', 'O‘quvchiga kurs tanlanmagan, kurssiz dostup ochilmaydi.'],
    n_repeat: ['⚠️ Такая же операция с этим учеником уже выполнена несколько минут назад.', '⚠️ Bu o‘quvchi bilan xuddi shunday amal bir necha daqiqa oldin bajarilgan.'],
    n_repeat_many: [(n) => `⚠️ ${people(n)} из списка уже получили то же самое несколько минут назад.`, (n) => `⚠️ Ro‘yxatdagi ${n} nafar o‘quvchiga bir necha daqiqa oldin xuddi shu amal bajarilgan.`],
    n_group_rest: [(n) => `Без действующей подписки или с бессрочным доступом: ${people(n)}, их не меняю.`, (n) => `Amaldagi obunasi yo‘q yoki dostupi muddatsiz: ${n} nafar, ularni o‘zgartirmayman.`],
    n_partial: ['⚠️ Оплата неполная', '⚠️ To‘lov to‘liq emas'],
    n_similar: [(line) => `⚠️ Похожий ученик уже есть: ${line}`, (line) => `⚠️ O‘xshash o‘quvchi bor: ${line}`],
    n_taken: [(login) => `Логин ${login} уже занят`, (login) => `${login} logini band`],
    n_taken_hint: ['Если это тот же человек, продлите ему доступ. Если однофамилец, создайте новый аккаунт под другим логином.',
        'Agar bu o‘sha odam bo‘lsa, dostupini uzaytiring. Ismdoshi bo‘lsa, boshqa login bilan yangi akkaunt yarating.'],
    was: ['Сейчас', 'Hozir'],
    becomes: ['Станет', 'Keyin'],

    /* ---- results ---- */
    r_days: [(n) => `Добавлено: ${dni(n)}`, (n) => `${kun(n)} qo‘shildi`],
    r_days_less: [(n) => `Срок уменьшен на ${dni(n)}`, (n) => `Muddat ${n} kunga qisqartirildi`],
    r_freeze: ['Аккаунт заморожен', 'Akkaunt muzlatildi'],
    r_unfreeze: ['Аккаунт разморожен', 'Akkaunt muzlatishdan chiqarildi'],
    r_block: ['Аккаунт заблокирован', 'Akkaunt bloklandi'],
    r_unblock: ['Аккаунт разблокирован, устройства сброшены', 'Akkaunt blokdan chiqarildi, qurilmalar tozalandi'],
    r_password: ['Пароль сброшен', 'Parol yangilandi'],
    r_devices: ['Устройства сброшены', 'Qurilmalar tozalandi'],
    r_subscription: ['Подписка изменена', 'Obuna o‘zgartirildi'],
    r_close: ['Доступ закрыт', 'Dostup yopildi'],
    r_delete: ['Аккаунт удалён', 'Akkaunt o‘chirildi'],
    r_create: ['Аккаунт создан', 'Akkaunt yaratildi'],
    r_many: [(done, all) => `Выполнено: ${done} из ${all}`, (done, all) => `Bajarildi: ${all} tadan ${done} tasi`],
    password_once: ['Пароль временный: при первом входе ученик задаст свой.', 'Parol vaqtinchalik: birinchi kirishda o‘quvchi o‘z parolini qo‘yadi.'],
    password_shared: [(p) => `Временный пароль для всех: <code>${p}</code>`, (p) => `Hamma uchun vaqtinchalik parol: <code>${p}</code>`],

    failed: ['Не выполнено', 'Bajarilmadi'],
    f_gone: ['такого аккаунта уже нет', 'bunday akkaunt endi yo‘q'],
    f_changed: ['данные аккаунта изменились, отправьте команду заново', 'akkaunt ma’lumotlari o‘zgargan, buyruqni qayta yuboring'],
    f_already: ['уже в этом состоянии, менять нечего', 'allaqachon shu holatda, o‘zgartirish shart emas'],
    f_unlimited: ['у ученика бессрочный доступ, дни к нему не прибавляются', 'o‘quvchining dostupi muddatsiz, unga kun qo‘shilmaydi'],
    f_unlimited_course: ['у ученика бессрочный доступ. Укажите срок, например «B1B2 до 1 марта», иначе курс не поменять', 'o‘quvchining dostupi muddatsiz. Muddatni yozing, masalan «B1B2, 1-martgacha», aks holda kursni o‘zgartirib bo‘lmaydi'],
    f_no_days: ['действующей подписки нет, уменьшать нечего', 'amaldagi obuna yo‘q, kamaytirib bo‘lmaydi'],
    f_taken: ['логин уже занят', 'login band'],
    f_refused: ['сервер отклонил операцию', 'server amalni rad etdi'],
    f_failed: ['сервер вернул ошибку, данные не изменились', 'server xato qaytardi, ma’lumotlar o‘zgarmadi'],
    f_unknown: ['сервер не ответил, и проверить результат не удалось. Откройте карточку ученика, прежде чем повторять', 'server javob bermadi va natijani tekshirib bo‘lmadi. Qayta yuborishdan oldin o‘quvchi kartasini oching'],
    f_unverified: ['сервер ответил «готово», но в базе изменение не видно. Проверьте карточку ученика', 'server «tayyor» dedi, lekin bazada o‘zgarish ko‘rinmadi. O‘quvchi kartasini tekshiring'],
    f_partial: ['профиль удалён, но учётная запись для входа осталась: логин останется занятым', 'profil o‘chirildi, lekin kirish yozuvi qolgan: login band bo‘lib qoladi'],
    f_dry: ['🧪 тестовый режим: изменения не вносятся', '🧪 sinov rejimi: o‘zgarishlar kiritilmaydi'],

    /* ---- creation preview ---- */
    preview: [(all, ready) => `📋 Заявок: ${all}. Готовы к созданию: ${ready}.`, (all, ready) => `📋 Arizalar: ${all}. Yaratishga tayyor: ${ready}.`],
    i_name: ['нужны фамилия и имя', 'familiya va ism kerak'],
    i_invented: ['этого имени нет в вашем сообщении', 'bu ism xabaringizda yo‘q'],
    i_course: ['не указан курс', 'kurs ko‘rsatilmagan'],
    i_repeat: ['повтор в этом же списке', 'shu ro‘yxatda takrorlangan'],
    i_taken: [(line) => `уже есть: ${line}`, (line) => `allaqachon bor: ${line}`],
    i_similar: [(line) => `похож на: ${line}`, (line) => `o‘xshashi bor: ${line}`],
    i_partial: ['оплата неполная', 'to‘lov to‘liq emas'],
    too_many_rows: [(max) => `За один раз создаю не больше ${max} аккаунтов. Пришлите остальных отдельно.`, (max) => `Bir martada ko‘pi bilan ${max} ta akkaunt yarataman. Qolganlarini alohida yuboring.`],

    /* ---- reports ---- */
    l_all: ['Все ученики', 'Barcha o‘quvchilar'],
    l_active: ['Учатся сейчас', 'Hozir o‘qiyotganlar'],
    l_expiring: [(d) => `Подписка заканчивается (${dni(d)})`, (d) => `Obunasi tugayotganlar (${kun(d)})`],
    l_expired: ['Подписка закончилась', 'Obunasi tugaganlar'],
    l_no_access: ['Без действующего доступа', 'Amaldagi dostupi yo‘qlar'],
    l_frozen: ['Заморожены', 'Muzlatilganlar'],
    l_blocked: ['Заблокированы', 'Bloklanganlar'],
    l_inactive: [(d) => `Не заходили больше ${d} ${plural(d, 'дня', 'дней', 'дней')}`, (d) => `${d} kundan beri kirmaganlar`],
    l_never_opened: ['Ни разу не занимались', 'Hali biror marta ham shug‘ullanmaganlar'],
    l_new: [(d) => `Новые за ${dni(d)}`, (d) => `Oxirgi ${d} kundagi yangilar`],
    l_temporary_password: ['Ещё не сменили временный пароль', 'Vaqtinchalik parolni almashtirmaganlar'],
    l_duplicates: ['Одинаковые имена', 'Bir xil ismlar'],
    nobody: ['Таких учеников нет.', 'Bunday o‘quvchilar yo‘q.'],
    last_seen: [(date) => `был(а) ${date}`, (date) => `oxirgi marta ${date}`],
    never_seen: ['ещё не занимался(ась)', 'hali shug‘ullanmagan'],
    created: [(date) => `создан ${date}`, (date) => `${date} da yaratilgan`],

    stats_title: ['📊 Ученики UzdaRus', '📊 UzdaRus o‘quvchilari'],
    s_total: ['Всего', 'Jami'],
    s_active: ['С действующей подпиской', 'Amaldagi obuna bilan'],
    s_expiring: ['Закончится за 7 дней', '7 kun ichida tugaydi'],
    s_expired: ['Закончился', 'Tugagan'],
    s_none: ['Без подписки', 'Obunasiz'],
    s_frozen: ['Заморожены', 'Muzlatilgan'],
    s_blocked: ['Заблокированы', 'Bloklangan'],
    s_course: [(all, active) => `${all}, с действующей подпиской ${active}`, (all, active) => `${all}, amaldagi obunasi bori ${active}`],
    s_both: ['на обоих курсах', 'ikkala kursda'],
    s_new: ['Новые: 7 дней / 30 дней', 'Yangilar: 7 kun / 30 kun'],
    s_seen: ['Занимались: сегодня / 30 дней', 'Shug‘ullanganlar: bugun / 30 kun'],
    s_progress: ['Средний прогресс', 'O‘rtacha natija'],
    s_hard: ['Самые трудные темы', 'Eng qiyin mavzular'],

    a_progress: ['Общий прогресс', 'Umumiy natija'],
    a_topics: [(done, all) => `${done} из ${all} тем`, (done, all) => `${all} mavzudan ${done} tasi`],
    a_exam_passed: ['экзамен сдан', 'imtihon topshirilgan'],
    a_exam_failed: ['экзамен не сдан', 'imtihondan o‘tmagan'],
    a_time: ['Время занятий: сегодня / 7 дней / всего', 'Dars vaqti: bugun / 7 kun / jami'],
    a_exercises: ['Упражнения, средний результат', 'Mashqlar, o‘rtacha natija'],
    a_speech: ['Произношение, средняя оценка', 'Talaffuz, o‘rtacha baho'],
    a_words: ['Выучено слов', 'O‘rganilgan so‘zlar'],
    a_exams: ['Сдано экзаменов', 'Topshirilgan imtihonlar'],
    a_certificates: ['Сертификаты', 'Sertifikatlar'],
    a_last: ['Последняя активность', 'Oxirgi faollik'],
    a_none: ['пока нет', 'hali yo‘q'],
    time: [(h, m) => (h ? `${h} ч ${m} мин` : `${m} мин`), (h, m) => (h ? `${h} soat ${m} daq` : `${m} daq`)],

    certificates: [(q) => `🎓 Сертификаты по запросу «${q}»`, (q) => `🎓 «${q}» bo‘yicha sertifikatlar`],
    no_certificates: [(q) => `Сертификатов по запросу «${q}» нет.`, (q) => `«${q}» bo‘yicha sertifikat topilmadi.`],

    journal: ['🧾 Последние действия', '🧾 Oxirgi amallar'],
    journal_empty: ['Журнал пока пуст.', 'Jurnal hozircha bo‘sh.'],
    j_days: ['дни', 'kunlar'], j_subscription: ['подписка', 'obuna'], j_freeze: ['заморозка', 'muzlatish'],
    j_unfreeze: ['разморозка', 'muzlatishdan chiqarish'], j_block: ['блокировка', 'bloklash'], j_unblock: ['разблокировка', 'blokdan chiqarish'],
    j_password: ['сброс пароля', 'parolni tiklash'], j_devices: ['сброс устройств', 'qurilmalarni tozalash'],
    j_delete: ['удаление', 'o‘chirish'], j_create: ['создание', 'yaratish']
};

export function t(lang, key, ...args) {
    const pair = TEXT[key];
    if (!pair) throw new Error(`No text: ${key}`);
    const value = pair[lang === 'uz' ? 1 : 0];
    return typeof value === 'function' ? value(...args) : value;
}

/** Shown to people who are not operators: their own number and nothing else. */
export function strangerText(userId) {
    return 'Это закрытый служебный бот. / Bu yopiq xizmat boti.\n'
        + `Telegram ID: <code>${userId}</code>`;
}

export const COMMANDS = {
    ru: [
        ['help', 'Что умеет ALFRED'], ['find', 'Найти ученика: /find имя'], ['stats', 'Общая статистика'],
        ['expiring', 'У кого заканчивается подписка'], ['journal', 'Последние действия'], ['new', 'Начать с чистого листа']
    ],
    uz: [
        ['help', 'ALFRED nimalarni biladi'], ['find', 'O‘quvchini topish: /find ism'], ['stats', 'Umumiy statistika'],
        ['expiring', 'Kimning obunasi tugayapti'], ['journal', 'Oxirgi amallar'], ['new', 'Yangidan boshlash']
    ]
};
