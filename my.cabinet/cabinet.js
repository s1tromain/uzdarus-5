import {
    auth,
    db,
    doc,
    updateDoc,
    serverTimestamp,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut,
    updatePassword,
    usernameToEmail,
    getUserProfile,
    isPrivilegedRole,
    hasActiveSubscription,
    canAccessPaid,
    saveLocalUser,
    clearLocalUser,
    getOrCreateDeviceId,
    sha256Hex,
    callApi,
    invalidateUserProfileCache,
    collection,
    getDocs,
    isAccountFrozen,
    getFreezeState,
    getCoursePrerequisiteState
} from '../firebase-client.js';
import { getTariffDisplayName } from '../tariff-display.js';
import { pickContinueTarget, renderContinueLearning, completedTopicIds } from './continue-learning.js';

const COURSE_TOTAL_TOPICS = Object.freeze({
    A1: 12,
    A2: 16,
    B1: 20,
    B2: 16
});

const COURSE_CONFIG = Object.freeze({
    A1: {
        title: 'A1 kursi',
        description: 'Boshlang‘ich daraja materiallari',
        href: '../paid-courses/a1-course.html'
    },
    A2: {
        title: 'A2 kursi',
        description: 'Asosiy daraja materiallari',
        href: '../paid-courses/a2-course.html'
    },
    B1: {
        title: 'B1 kursi',
        description: 'O‘rta daraja materiallari',
        href: '../paid-courses/b1-course.html'
    },
    B2: {
        title: 'B2 kursi',
        description: 'Yuqori-o‘rta daraja materiallari',
        href: '../paid-courses/b2-course.html'
    }
});

const PACKAGE_CONFIG = Object.freeze({
    A1A2: {
        title: 'Pack 1: A1-A2',
        description: 'A1 va A2 kurslarining progress holati',
        href: './a1-a2.html',
        courses: ['A1', 'A2']
    },
    B1B2: {
        title: 'Pack 2: B1-B2',
        description: 'B1 va B2 kurslarining progress holati',
        href: './b1-b2.html',
        courses: ['B1', 'B2']
    }
});

// Course visibility. A course listed here is shown as "Tez orada" and its card
// is disabled BEFORE the subscription is consulted — createCourseCard() checks
// `comingSoon` first and only falls through to `hasAccess` when it is false.
//
// So this set is an editorial release switch, not an access rule: it must list
// only courses that genuinely have no lessons yet. A2 and B2 were listed here
// from Phase 5, when neither had content. Both now ship authored lessons
// (A2 topics 1-5, B2 topics 1-5), so leaving them here made paying customers
// with an active A1A2 / B1B2 pack see "Tez orada" instead of "Kursni ochish" —
// their subscription was computed correctly and then discarded.
//
// Empty means: nothing is force-hidden, every course card is decided by the
// subscription alone. Add a course code here only while it has no lessons.
const COMING_SOON_COURSES = Object.freeze(new Set());
const COMING_SOON_LABEL = 'Tez orada';

const COURSE_TO_PACK = Object.freeze({
    A1: 'A1A2',
    A2: 'A1A2',
    B1: 'B1B2',
    B2: 'B1B2'
});

function isCourseComingSoon(courseCode, privilegedRole) {
    if (privilegedRole) {
        return false;
    }

    return COMING_SOON_COURSES.has(courseCode);
}

function getVocabLearnedCount(courseProgress) {
    const learned = courseProgress?.vocabulary?.learnedWords;
    if (!learned || typeof learned !== 'object') {
        return 0;
    }

    return Object.values(learned).reduce((sum, value) => {
        const numeric = Number(value);
        return sum + (Number.isFinite(numeric) && numeric > 0 ? numeric : 0);
    }, 0);
}

function showNotice(element, text, type = 'error') {
    if (!element) {
        return;
    }

    element.textContent = text;
    element.classList.remove('error', 'success');
    element.classList.add(type, 'show');
}

function clearNotice(element) {
    if (!element) {
        return;
    }

    element.textContent = '';
    element.classList.remove('show', 'error', 'success');
}

function resolveFirebaseAuthCode(error) {
    const directCode = typeof error?.code === 'string' ? error.code : '';
    if (directCode.startsWith('auth/')) {
        return directCode;
    }

    const message = String(error?.message || '');
    const match = message.match(/auth\/[a-z-]+/i);
    return match ? match[0].toLowerCase() : '';
}

function mapLoginErrorMessage(error) {
    const code = resolveFirebaseAuthCode(error);

    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        return 'Login yoki parol noto‘g‘ri';
    }

    if (code === 'auth/too-many-requests') {
        return 'Juda ko‘p urinish. Keyinroq qayta urinib ko‘ring';
    }

    if (code === 'auth/network-request-failed') {
        return 'Internet aloqasi mavjud emas';
    }

    if (error?.message === 'Profil topilmadi. Moderatsiyaga murojaat qiling.') {
        return error.message;
    }

    return 'Xatolik yuz berdi. Keyinroq qayta urinib ko‘ring';
}

function getRedirectTarget(defaultPath = './dashboard.html') {
    const params = new URLSearchParams(window.location.search);
    return params.get('redirect') || defaultPath;
}

async function registerCurrentDevice() {
    const deviceId = getOrCreateDeviceId();
    const deviceIdHash = await sha256Hex(deviceId);
    return callApi('/api/auth/register-device', 'POST', { deviceIdHash });
}

function formatDate(dateValue) {
    if (!dateValue) {
        return '-';
    }

    const date = typeof dateValue?.toDate === 'function' ? dateValue.toDate() : new Date(dateValue);
    if (Number.isNaN(date.getTime())) {
        return '-';
    }

    return date.toLocaleDateString('uz-UZ');
}

function normalizeRole(rawRole) {
    const role = String(rawRole || '').trim().toLowerCase();
    return role === 'user' ? 'customer' : role;
}

/** Date + time, for the moment a freeze started. Uses the same locale as
    formatDate() so the cabinet reads consistently. */
function formatDateTime(dateValue) {
    if (!dateValue) {
        return '-';
    }

    const date = typeof dateValue?.toDate === 'function' ? dateValue.toDate() : new Date(dateValue);
    if (Number.isNaN(date.getTime())) {
        return '-';
    }

    return `${date.toLocaleDateString('uz-UZ')} ${date.toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit'
    })}`;
}

function getDaysLeft(dateValue) {
    const date = typeof dateValue?.toDate === 'function' ? dateValue.toDate() : new Date(dateValue);
    if (!dateValue || Number.isNaN(date.getTime())) {
        return null;
    }

    const diffMs = date.getTime() - Date.now();
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

function getCompletedTopicsCount(courseProgress) {
    if (!courseProgress) {
        return 0;
    }

    if (Array.isArray(courseProgress)) {
        return new Set(courseProgress).size;
    }

    const directCompleted = courseProgress.completedTopics;
    if (Array.isArray(directCompleted)) {
        return new Set(directCompleted).size;
    }

    if (directCompleted && typeof directCompleted === 'object') {
        return Object.values(directCompleted).filter((item) => {
            if (typeof item === 'boolean') {
                return item;
            }

            if (item && typeof item === 'object') {
                return Boolean(item.completed);
            }

            return Boolean(item);
        }).length;
    }

    const objectProgress = courseProgress.userProgress;
    if (objectProgress && typeof objectProgress === 'object') {
        return Object.values(objectProgress).filter((item) => item?.completed).length;
    }

    return 0;
}

function getCourseProgress(profile, courseCode) {
    const totalTopics = COURSE_TOTAL_TOPICS[courseCode] || 0;
    const courseProgress = profile?.courses?.[courseCode] || null;
    const completedTopicsRaw = getCompletedTopicsCount(courseProgress);
    const completedTopics = Math.max(0, Math.min(totalTopics, completedTopicsRaw));
    const progressPercent = totalTopics > 0
        ? Math.round((completedTopics / totalTopics) * 100)
        : 0;

    return {
        completedTopics,
        totalTopics,
        progressPercent
    };
}

function buildProfileMeta(profile, role, privilegedRole) {
    if (privilegedRole) {
        return `@${profile.username || ''} • ${profile.role || 'customer'} • To‘liq ruxsat`;
    }

    if (role === 'moderator') {
        return `@${profile.username || ''} • moderator • Admin panel ruxsati`;
    }

    /* The platform sells one paid plan. getTariffDisplayName turns every stored
       value that ever meant "paid" — STARTER, START, TURBO and older names
       still sitting in documents — into PREMIUM, so nobody sees a plan that no
       longer exists while the storage migration catches up. */
    const tariffLabel = getTariffDisplayName(profile.subscription?.tariff, 'Tarif yo‘q');
    return `@${profile.username || ''} • ${profile.role || 'customer'} • ${tariffLabel} (${formatDate(profile.subscription?.endAt)} gacha)`;
}

function buildCountdownText(profile, role, privilegedRole) {
    if (privilegedRole) {
        return 'Muddatsiz';
    }

    if (role === 'moderator') {
        return 'Staff akkaunt: customer obuna hisobi qo‘llanmaydi';
    }

    const daysLeft = getDaysLeft(profile.subscription?.endAt);
    return daysLeft && daysLeft > 0
        ? `Qolgan: ${daysLeft} kun`
        : 'Muddati tugagan';
}

function applySubscriptionBadge(profile, role, privilegedRole, activeSubscription, badgeElement) {
    if (!badgeElement) {
        return;
    }

    if (profile.blocked && !privilegedRole) {
        badgeElement.textContent = 'Bloklangan';
        badgeElement.className = 'status-pill status-inactive';
        return;
    }

    if (privilegedRole) {
        badgeElement.textContent = 'To‘liq ruxsat';
        badgeElement.className = 'status-pill status-active';
        return;
    }

    if (role === 'moderator') {
        badgeElement.textContent = 'Staff';
        badgeElement.className = 'status-pill status-active';
        return;
    }

    if (activeSubscription) {
        badgeElement.textContent = 'Obuna faol';
        badgeElement.className = 'status-pill status-active';
        return;
    }

    badgeElement.textContent = 'Obuna faol emas';
    badgeElement.className = 'status-pill status-inactive';
}

function attachLogoutHandler(button) {
    if (!button) {
        return;
    }

    button.addEventListener('click', async () => {
        await signOut(auth);
        clearLocalUser();
        window.location.href = './index.html';
    });
}

function mapAccessReasonToDashboardStatus(reason) {
    if (reason === 'blocked') {
        return 'blocked';
    }

    /* Kept distinct from 'expired' all the way to the URL: the dashboard
       decides what to show from the live profile, and a frozen learner must
       never be told their subscription ran out. */
    if (reason === 'frozen') {
        return 'frozen';
    }

    if (reason === 'subscription') {
        return 'expired';
    }

    return 'no-access';
}

async function ensureAuthenticated({ requirePasswordReset = false } = {}) {
    return new Promise((resolve, reject) => {
        const unsubscribe = onAuthStateChanged(auth, async (user) => {
            unsubscribe();

            try {
                if (!user) {
                    window.location.href = './index.html';
                    return;
                }

                const profile = await getUserProfile(user.uid);
                if (!profile) {
                    await signOut(auth);
                    clearLocalUser();
                    window.location.href = './index.html';
                    return;
                }

                saveLocalUser(user, profile);

                if (requirePasswordReset && !profile.forcePasswordChange) {
                    window.location.href = './dashboard.html';
                    return;
                }

                if (!requirePasswordReset && profile.forcePasswordChange) {
                    window.location.href = './change-password.html';
                    return;
                }

                resolve({ user, profile });
            } catch (error) {
                reject(error);
            }
        }, reject);
    });
}

async function initLoginPage() {
    const loginForm = document.getElementById('loginForm');
    const loginError = document.getElementById('loginError');
    const loginBtn = document.getElementById('loginBtn');

    if (!loginForm) {
        return;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('logout') === '1') {
        await signOut(auth).catch(() => null);
        clearLocalUser();
        params.delete('logout');
        const query = params.toString();
        const cleanUrl = query ? `./index.html?${query}` : './index.html';
        window.history.replaceState({}, '', cleanUrl);
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
        unsubscribe();

        if (!user) {
            return;
        }

        const profile = await getUserProfile(user.uid);
        if (!profile) {
            return;
        }

        saveLocalUser(user, profile);

        if (profile.forcePasswordChange) {
            window.location.href = './change-password.html';
            return;
        }

        const redirect = getRedirectTarget('./dashboard.html');
        window.location.href = redirect;
    });

    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearNotice(loginError);

        const formData = new FormData(loginForm);
        const username = String(formData.get('username') || '').trim();
        const password = String(formData.get('password') || '');

        if (!username || !password) {
            showNotice(loginError, 'Login va parolni kiriting.');
            return;
        }

        loginBtn.disabled = true;
        loginBtn.textContent = 'Tekshirilmoqda...';

        try {
            const email = usernameToEmail(username);
            const credential = await signInWithEmailAndPassword(auth, email, password);
            const profile = await getUserProfile(credential.user.uid);

            if (!profile) {
                throw new Error('Profil topilmadi. Moderatsiyaga murojaat qiling.');
            }

            saveLocalUser(credential.user, profile);

            if (profile.forcePasswordChange) {
                window.location.href = './change-password.html';
                return;
            }

            const registerResult = await registerCurrentDevice();
            if (registerResult?.blocked) {
                window.location.href = './dashboard.html?status=blocked';
                return;
            }

            const redirect = getRedirectTarget('./dashboard.html');
            window.location.href = redirect;
        } catch (error) {
            showNotice(loginError, mapLoginErrorMessage(error));
        } finally {
            loginBtn.disabled = false;
            loginBtn.textContent = 'Kirish';
        }
    });
}

async function initChangePasswordPage() {
    const form = document.getElementById('changePasswordForm');
    const errorNotice = document.getElementById('changeError');
    const successNotice = document.getElementById('changeSuccess');
    const button = document.getElementById('changeBtn');

    if (!form) {
        return;
    }

    const { user, profile } = await ensureAuthenticated({ requirePasswordReset: true });

    if (!profile.forcePasswordChange) {
        window.location.href = './dashboard.html';
        return;
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearNotice(errorNotice);
        clearNotice(successNotice);

        const formData = new FormData(form);
        const newPassword = String(formData.get('newPassword') || '');
        const confirmPassword = String(formData.get('confirmPassword') || '');

        if (newPassword.length < 8) {
            showNotice(errorNotice, 'Parol kamida 8 ta belgidan iborat bo‘lishi kerak.');
            return;
        }

        if (newPassword !== confirmPassword) {
            showNotice(errorNotice, 'Parollar bir xil emas.');
            return;
        }

        button.disabled = true;
        button.textContent = 'Saqlanmoqda...';

        try {
            await updatePassword(user, newPassword);
            await updateDoc(doc(db, 'users', user.uid), {
                forcePasswordChange: false,
                updatedAt: serverTimestamp(),
                lastPasswordChangeAt: serverTimestamp()
            });

            await registerCurrentDevice();
            showNotice(successNotice, 'Parol muvaffaqiyatli yangilandi.', 'success');
            setTimeout(() => {
                window.location.href = './dashboard.html';
            }, 700);
        } catch (error) {
            showNotice(errorNotice, error.message || 'Parolni yangilashda xatolik yuz berdi.');
        } finally {
            button.disabled = false;
            button.textContent = 'Parolni saqlash';
        }
    });
}

function createPackCard({ title, description, href, enabled }) {
    const card = document.createElement('article');
    card.className = 'pack-card';

    const titleElement = document.createElement('h3');
    titleElement.textContent = title;

    const descriptionElement = document.createElement('p');
    descriptionElement.textContent = description;

    card.appendChild(titleElement);
    card.appendChild(descriptionElement);

    if (enabled) {
        const link = document.createElement('a');
        link.className = 'btn';
        link.href = href;
        link.textContent = 'Paketni ochish';
        card.appendChild(link);
    } else {
        const button = document.createElement('button');
        button.className = 'btn btn-secondary';
        button.type = 'button';
        button.disabled = true;
        button.textContent = 'Ruxsat yo‘q';
        card.appendChild(button);
    }

    return card;
}

/* A course card has FOUR states, not two. Before this the card knew only
   "open" and "Ruxsat yo‘q", so a learner who had paid for the A1A2 pack but
   not yet finished A1 was shown a no-access button — which reads as a
   billing failure for something they already own. `prerequisite` is the
   state that says: you have paid, you have simply not earned it yet. */
function createCourseCard({ courseCode, title, description, href, progress, comingSoon = false, hasAccess = true, vocabLearned = 0, prerequisite = null }) {
    const card = document.createElement('article');
    card.className = 'pack-card course-card';
    if (comingSoon) {
        card.classList.add('course-card-locked');
    }

    const titleRow = document.createElement('div');
    titleRow.className = 'course-card-head';

    const titleElement = document.createElement('h3');
    titleElement.textContent = title;
    titleRow.appendChild(titleElement);

    if (comingSoon) {
        const badge = document.createElement('span');
        badge.className = 'course-badge course-badge-soon';
        badge.textContent = COMING_SOON_LABEL;
        titleRow.appendChild(badge);
    }

    const descriptionElement = document.createElement('p');
    descriptionElement.textContent = description;

    const progressText = document.createElement('p');
    progressText.className = 'course-progress-text';
    progressText.textContent = `${progress.completedTopics}/${progress.totalTopics} mavzu • ${progress.progressPercent}%`;

    const progressTrack = document.createElement('div');
    progressTrack.className = 'course-progress-track';

    const progressFill = document.createElement('div');
    progressFill.className = 'course-progress-fill';
    progressFill.style.width = `${progress.progressPercent}%`;
    progressFill.setAttribute('aria-label', `${courseCode} progress ${progress.progressPercent}%`);

    progressTrack.appendChild(progressFill);

    card.appendChild(titleRow);
    card.appendChild(descriptionElement);
    card.appendChild(progressText);
    card.appendChild(progressTrack);

    if (vocabLearned > 0) {
        const vocab = document.createElement('p');
        vocab.className = 'course-vocab-text';
        vocab.textContent = `Lug‘at: ${vocabLearned} ta so‘z o‘rganildi`;
        card.appendChild(vocab);
    }

    if (comingSoon) {
        const lockedBtn = document.createElement('button');
        lockedBtn.className = 'btn btn-secondary';
        lockedBtn.type = 'button';
        lockedBtn.disabled = true;
        lockedBtn.textContent = COMING_SOON_LABEL;
        card.appendChild(lockedBtn);
    } else if (hasAccess && prerequisite && prerequisite.satisfied === false) {
        card.classList.add('course-card-locked');
        const lockedBtn = document.createElement('button');
        lockedBtn.className = 'btn btn-secondary';
        lockedBtn.type = 'button';
        lockedBtn.disabled = true;
        lockedBtn.textContent = prerequisite.message;
        lockedBtn.setAttribute('data-prerequisite', prerequisite.required || '');
        card.appendChild(lockedBtn);
    } else if (hasAccess) {
        const actionLink = document.createElement('a');
        actionLink.className = 'btn';
        actionLink.href = href;
        actionLink.textContent = 'Kursni ochish';
        card.appendChild(actionLink);
    } else {
        const noAccessBtn = document.createElement('button');
        noAccessBtn.className = 'btn btn-secondary';
        noAccessBtn.type = 'button';
        noAccessBtn.disabled = true;
        noAccessBtn.textContent = 'Ruxsat yo‘q';
        card.appendChild(noAccessBtn);
    }

    return card;
}

function renderSubscriptionCard(container, profile, role, privilegedRole, activeSubscription) {
    if (!container) {
        return;
    }

    let statusLabel;
    let statusClass;
    let tariff;
    let expiry;
    let remaining;

    if (privilegedRole) {
        statusLabel = 'To‘liq ruxsat';
        statusClass = 'status-active';
        tariff = profile.role || 'staff';
        expiry = 'Muddatsiz';
        remaining = '∞';
    } else if (role === 'moderator') {
        statusLabel = 'Staff';
        statusClass = 'status-active';
        tariff = 'moderator';
        expiry = 'Muddatsiz';
        remaining = '∞';
    } else {
        statusLabel = activeSubscription ? 'Obuna faol' : 'Obuna faol emas';
        statusClass = activeSubscription ? 'status-active' : 'status-inactive';
        tariff = getTariffDisplayName(profile.subscription?.tariff, 'Tarif yo‘q');
        expiry = formatDate(profile.subscription?.endAt);
        const daysLeft = getDaysLeft(profile.subscription?.endAt);
        remaining = daysLeft && daysLeft > 0 ? `${daysLeft} kun` : 'Tugagan';
    }

    container.innerHTML = `
        <div class="sub-card-head">
            <h3>Obuna holati</h3>
            <span class="status-pill ${statusClass}">${escapeText(statusLabel)}</span>
        </div>
        <div class="sub-card-grid">
            <div class="sub-stat">
                <span class="sub-stat-label">Tarif</span>
                <span class="sub-stat-value">${escapeText(tariff)}</span>
            </div>
            <div class="sub-stat">
                <span class="sub-stat-label">Tugash sanasi</span>
                <span class="sub-stat-value">${escapeText(expiry)}</span>
            </div>
            <div class="sub-stat">
                <span class="sub-stat-label">Qolgan</span>
                <span class="sub-stat-value">${escapeText(remaining)}</span>
            </div>
        </div>
    `;
}

function renderDashboardCourses(container, profile, privilegedRole) {
    if (!container) {
        return;
    }

    container.innerHTML = '';
    ['A1', 'A2', 'B1', 'B2'].forEach((courseCode) => {
        const courseConfig = COURSE_CONFIG[courseCode];
        if (!courseConfig) {
            return;
        }

        const progress = getCourseProgress(profile, courseCode);
        const packCode = COURSE_TO_PACK[courseCode];
        const card = createCourseCard({
            courseCode,
            title: courseConfig.title,
            description: courseConfig.description,
            href: courseConfig.href,
            progress,
            comingSoon: isCourseComingSoon(courseCode, privilegedRole),
            hasAccess: canAccessPaid(profile, packCode).allowed,
            /* Same helper the paid pages use, so the cabinet and the page
               gate can never disagree about who may open a course. */
            prerequisite: getCoursePrerequisiteState(profile, courseCode),
            vocabLearned: getVocabLearnedCount(profile?.courses?.[courseCode])
        });

        container.appendChild(card);
    });
}

function escapeText(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// First-login agreement. Source of truth is Firestore (`agreementAccepted` on
// the user doc), so once accepted it never reappears on any device. We only
// show the modal when the live profile has NOT yet accepted.
function showFirstLoginAgreement(user, profile) {
    const overlay = document.getElementById('agreementOverlay');
    if (!overlay || !user) {
        return;
    }

    if (profile && profile.agreementAccepted === true) {
        return;
    }

    const checkbox = document.getElementById('agreementCheckbox');
    const acceptBtn = document.getElementById('agreementAcceptBtn');
    if (!checkbox || !acceptBtn) {
        return;
    }

    overlay.hidden = false;
    document.body.style.overflow = 'hidden';

    // Button stays disabled until the user confirms they read the rules.
    checkbox.addEventListener('change', () => {
        acceptBtn.disabled = !checkbox.checked;
    });

    acceptBtn.addEventListener('click', async () => {
        if (!checkbox.checked) {
            return;
        }

        acceptBtn.disabled = true;
        const prevText = acceptBtn.textContent;
        acceptBtn.textContent = 'Saqlanmoqda...';

        try {
            await updateDoc(doc(db, 'users', user.uid), {
                agreementAccepted: true,
                agreementAcceptedAt: serverTimestamp()
            });
            invalidateUserProfileCache(user.uid);
        } catch (error) {
            // Persisting failed (network/permission) — do not trap the user.
            // The modal simply reappears on the next login until it saves.
            console.warn('agreement: save failed', error?.message || error);
        }

        acceptBtn.textContent = prevText;
        overlay.hidden = true;
        document.body.style.overflow = '';
    });
}

// ===== My certificates (Part 6/10) — read-only, no print/download =====
function buildCertificateDocHtml(cert) {
    const d = cert.certificateData || {};
    const name = d.name || cert.userName || 'Foydalanuvchi';
    const courseTitle = d.courseTitle || `${cert.course || ''} Daraja — Rus tili`;
    const number = cert.certificateNumber || d.number || '—';
    const score = (cert.score != null) ? cert.score : (d.score != null ? d.score : null);
    let dateStr = formatDate(cert.issueDate);
    if ((!dateStr || dateStr === '-') && d.date) {
        const parsed = new Date(d.date);
        if (!Number.isNaN(parsed.getTime())) dateStr = parsed.toLocaleDateString('uz-UZ');
    }
    const levelLabel = d.levelLabel || cert.level || '';

    return `
        <div class="cert-doc">
            <div class="cert-doc-logo">Uzda<span>Rus</span> PRO</div>
            <div class="cert-doc-kicker">Sertifikat / Сертификат</div>
            <div class="cert-doc-title">${escapeText(courseTitle)}</div>
            <div class="cert-doc-sub">Ushbu sertifikat quyidagi shaxsga berildi:</div>
            <div class="cert-doc-name">${escapeText(name)}</div>
            <div class="cert-doc-body">${escapeText(levelLabel)} rus tili kursini muvaffaqiyatli yakunlab, yakuniy imtihonni topshirgani uchun taqdirlanadi.</div>
            <div class="cert-doc-meta">
                <div>Yakuniy ball<b>${score != null ? escapeText(`${score} / 100`) : '—'}</b></div>
                <div>Sana<b>${escapeText(dateStr || '—')}</b></div>
                <div>Sertifikat raqami<b>${escapeText(number)}</b></div>
            </div>
            <div class="cert-doc-seal">🏅</div>
        </div>
    `;
}

function openCertificatePreview(cert) {
    const overlay = document.getElementById('certPreviewOverlay');
    const body = document.getElementById('certPreviewBody');
    if (!overlay || !body) return;

    body.innerHTML = buildCertificateDocHtml(cert);
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
}

function createCertificateCard(cert) {
    const card = document.createElement('article');
    card.className = 'cert-card';

    const number = cert.certificateNumber || '—';
    const courseTitle = (cert.certificateData && cert.certificateData.courseTitle) || `${cert.course || ''} Daraja`;
    const level = cert.level || cert.course || '';
    const dateStr = formatDate(cert.issueDate);

    card.innerHTML = `
        <div class="cert-card-top">
            <span class="cert-card-ribbon"><i class="fas fa-certificate"></i></span>
            <span class="cert-card-level">${escapeText(level)}</span>
        </div>
        <h4 class="cert-card-title">${escapeText(courseTitle)}</h4>
        <p class="cert-card-meta"><span>Raqam</span><b>${escapeText(number)}</b></p>
        <p class="cert-card-meta"><span>Berilgan sana</span><b>${escapeText(dateStr)}</b></p>
        <button class="btn cert-card-btn" type="button">Ko‘rish</button>
    `;

    const btn = card.querySelector('.cert-card-btn');
    if (btn) btn.addEventListener('click', () => openCertificatePreview(cert));
    return card;
}

async function renderMyCertificates(uid) {
    const grid = document.getElementById('certificatesGrid');
    if (!grid) return;

    // Bind the preview close handlers once.
    const overlay = document.getElementById('certPreviewOverlay');
    const closeBtn = document.getElementById('certPreviewClose');
    if (overlay && closeBtn && !overlay.dataset.bound) {
        overlay.dataset.bound = '1';
        const close = () => { overlay.hidden = true; document.body.style.overflow = ''; };
        closeBtn.addEventListener('click', close);
        overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
    }

    const certs = [];
    try {
        const snap = await getDocs(collection(db, 'users', uid, 'certificates'));
        snap.forEach((docSnap) => certs.push(docSnap.data()));
    } catch (error) {
        console.warn('certificates: load failed', error?.message || error);
    }

    certs.sort((a, b) => String(a.certificateNumber || '').localeCompare(String(b.certificateNumber || '')));

    grid.innerHTML = '';
    if (!certs.length) {
        const empty = document.createElement('p');
        empty.className = 'cert-empty';
        empty.textContent = 'Hozircha sertifikatlaringiz yo‘q. Kursni yakunlab, yakuniy imtihondan o‘ting.';
        grid.appendChild(empty);
        return;
    }

    certs.forEach((cert) => grid.appendChild(createCertificateCard(cert)));
}

/**
 * Replace the dashboard with the frozen-account screen.
 *
 * Everything the learner owns is still in Firestore and untouched; this only
 * changes what is on screen. The two controls that stay live are the ones a
 * paused learner still needs — support and logout — so nobody can end up
 * frozen AND unable to sign out.
 */
function renderFrozenScreen(profile) {
    const screen = document.getElementById('frozenScreen');
    if (!screen) {
        return;
    }

    /* Remove the dashboard shell outright rather than hiding it: nothing to
       re-enable from the console, and no half-rendered course cards behind an
       overlay. */
    document.querySelectorAll('.cabinet-shell').forEach((shell) => {
        if (shell !== screen) {
            shell.remove();
        }
    });

    const state = getFreezeState(profile);
    const facts = document.getElementById('frozenFacts');

    if (facts) {
        const rows = [];
        if (state?.frozenAt) {
            rows.push(['Muzlatilgan sana', formatDateTime(state.frozenAt)]);
        }
        if (state?.reason) {
            rows.push(['Sabab', state.reason]);
        }
        /* The end date is shown as REMAINING, not as a calendar date: the
           calendar date is the one thing that legitimately moves when the
           account is unfrozen, so printing it here would look like a broken
           promise once it changes. */
        const endAt = profile?.subscription?.endAt;
        if (endAt) {
            const days = getDaysLeft(endAt);
            if (days != null && days > 0) {
                rows.push(['Saqlanib qolgan muddat', `${days} kun`]);
            }
        }

        facts.innerHTML = rows
            .map(([label, value]) =>
                `<dt>${escapeText(label)}</dt><dd>${escapeText(String(value))}</dd>`)
            .join('');
    }

    attachLogoutHandler(document.getElementById('frozenLogoutBtn'));
    screen.hidden = false;
}

async function initDashboardPage() {
    const profileName = document.getElementById('profileName');
    const profileMeta = document.getElementById('profileMeta');
    const subscriptionBadge = document.getElementById('subscriptionBadge');
    const subscriptionCountdown = document.getElementById('subscriptionCountdown');
    const dashboardError = document.getElementById('dashboardError');
    const dashboardInfo = document.getElementById('dashboardInfo');
    const blockBanner = document.getElementById('dashboardBlock');
    const packGrid = document.getElementById('packGrid');
    const logoutBtn = document.getElementById('logoutBtn');
    const adminPanelBtn = document.getElementById('adminPanelBtn');

    const { user, profile } = await ensureAuthenticated();

    // Show the one-time foydalanish qoidalari agreement on first login.
    // Source of truth is Firestore (profile.agreementAccepted).
    showFirstLoginAgreement(user, profile);

    /* ------------------------------------------------------------------ *
     * FROZEN ACCOUNTS NEVER REACH THE DASHBOARD
     * ------------------------------------------------------------------
     * The check runs before ANY dashboard rendering, so a frozen learner is
     * not shown course cards that are then disabled — the dashboard shell is
     * removed from the document and the frozen screen takes its place.
     *
     * `isPrivilegedRole` is honoured exactly as the block banner honours it,
     * so staff are not locked out of their own cabinet by a stale flag. No
     * new RBAC rule is introduced here.
     *
     * The state comes from the profile that ensureAuthenticated() already
     * fetched — no extra request, no listener, no polling.
     * ------------------------------------------------------------------ */
    if (isAccountFrozen(profile) && !isPrivilegedRole(profile)) {
        renderFrozenScreen(profile);
        return;
    }

    const role = normalizeRole(profile.role);
    const canOpenAdminPanel = ['developer', 'admin', 'moderator'].includes(role);

    if (adminPanelBtn) {
        adminPanelBtn.style.display = canOpenAdminPanel ? 'inline-flex' : 'none';
    }

    attachLogoutHandler(logoutBtn);

    const params = new URLSearchParams(window.location.search);
    const status = params.get('status');
    const paymentParam = params.get('payment');
    const privilegedRole = isPrivilegedRole(profile);
    const activeSubscription = hasActiveSubscription(profile);

    // The block banner is driven by the *live* profile state, never by a URL
    // param alone. A `?status=blocked` query string is sticky across refreshes,
    // so once an admin unblocks the account the banner must disappear on the
    // next load even though the stale query string is still in the address bar.
    const isBlocked = Boolean(profile.blocked) && !privilegedRole;
    const BLOCK_BANNER_TEXT = 'Akkaunt vaqtincha bloklangan, moderatsiyaga murojaat qiling.';

    function setBlockBanner(visible) {
        if (!blockBanner) {
            return;
        }

        blockBanner.style.display = visible ? 'block' : 'none';
        blockBanner.textContent = visible ? BLOCK_BANNER_TEXT : '';
    }

    // Strip transient status flags from the URL so a manual refresh cannot
    // resurrect a banner after the underlying issue has already been resolved.
    if (status) {
        params.delete('status');
        const query = params.toString();
        history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : ''));
    }

    if (paymentParam === 'success') {
        showNotice(dashboardInfo, '\u2705 To\u2018lov muvaffaqiyatli! Obuna faollashtirilmoqda\u2026');
        // Clean URL
        history.replaceState(null, '', window.location.pathname);
        // Re-check profile after short delay (webhook may take a moment)
        setTimeout(async () => {
            try {
                const freshProfile = await getUserProfile(user.uid, { forceRefresh: true });
                if (freshProfile && hasActiveSubscription(freshProfile)) {
                    showNotice(dashboardInfo, '\u2705 Obuna faollashtirildi! Sahifa yangilanmoqda\u2026');
                    setTimeout(() => location.reload(), 1500);
                }
            } catch { /* ignore */ }
        }, 3000);
    }

    // Status banners reflect the verified current state, not just the URL flag,
    // so they never linger once the account is unblocked / re-subscribed. The
    // blocked case is handled by the canonical block banner below.
    if (status === 'expired' && !privilegedRole && !activeSubscription) {
        showNotice(dashboardError, 'Obuna muddati tugagan. Moderatsiyaga murojaat qiling.');
    }

    if (status === 'no-access' && !privilegedRole && !isBlocked) {
        showNotice(dashboardError, 'Sizda bu kursga ruxsat yo‘q.');
    }

    profileName.textContent = profile.displayName || profile.username || 'Foydalanuvchi';
    profileMeta.textContent = buildProfileMeta(profile, role, privilegedRole);

    if (subscriptionCountdown) {
        subscriptionCountdown.textContent = buildCountdownText(profile, role, privilegedRole);
    }

    applySubscriptionBadge(profile, role, privilegedRole, activeSubscription, subscriptionBadge);

    renderSubscriptionCard(
        document.getElementById('subscriptionCard'),
        profile,
        role,
        privilegedRole,
        activeSubscription
    );

    renderDashboardCourses(
        document.getElementById('courseProgressGrid'),
        profile,
        privilegedRole
    );

    /* «O‘qishni davom ettirish»: where this learner left off, first thing
       under the profile — offered only for a course the course cards would
       open, by the cards' own rules. */
    if (!isBlocked) {
        let storage = null;
        try { storage = window.localStorage; } catch { storage = null; }
        const target = pickContinueTarget({
            uid: user.uid,
            storage,
            totals: COURSE_TOTAL_TOPICS,
            completed: (code) => completedTopicIds(profile?.courses?.[code]),
            canOpen: (code) => Boolean(COURSE_CONFIG[code])
                && !isCourseComingSoon(code, privilegedRole)
                && canAccessPaid(profile, COURSE_TO_PACK[code]).allowed
                && getCoursePrerequisiteState(profile, code)?.satisfied !== false
        });
        renderContinueLearning(document.getElementById('subscriptionCard'), target, target ? {
            coursePage: COURSE_CONFIG[target.course].href,
            progress: getCourseProgress(profile, target.course)
        } : null);
    }

    // My certificates — loaded from Firestore (cross-device, view-only).
    renderMyCertificates(user.uid);

    // Canonical block banner: visible only while the account is genuinely
    // blocked right now. Privileged accounts and freshly-unblocked users never
    // see it, regardless of any leftover `?status=blocked` in the URL.
    setBlockBanner(isBlocked);

    if (!isBlocked) {
        try {
            const registerResult = await registerCurrentDevice();
            if (registerResult?.blocked && !privilegedRole) {
                setBlockBanner(true);
            }
        } catch (error) {
            showNotice(dashboardError, error.message || 'Qurilma tekshiruvida xatolik yuz berdi.');
        }
    }

    const cards = ['A1A2', 'B1B2']
        .map((packCode) => {
            const config = PACKAGE_CONFIG[packCode];
            if (!config) {
                return null;
            }

            return {
                title: config.title,
                description: config.description,
                href: config.href,
                enabled: canAccessPaid(profile, packCode).allowed
            };
        })
        .filter(Boolean);

    packGrid.innerHTML = '';
    cards.forEach((card) => packGrid.appendChild(createPackCard(card)));

    // Expired / unsubscribed users simply lose access \u2014 no upsell card, banner,
    // or premium promotion is rendered here by design.

    saveLocalUser(user, profile);

    showNotice(dashboardInfo, 'Kabinet muvaffaqiyatli yuklandi.', 'success');
}

async function initPackageOverviewPage() {
    const packageTitle = document.getElementById('packageTitle');
    const packageSubtitle = document.getElementById('packageSubtitle');
    const packageError = document.getElementById('packageError');
    const packageInfo = document.getElementById('packageInfo');
    const profileName = document.getElementById('profileName');
    const profileMeta = document.getElementById('profileMeta');
    const subscriptionBadge = document.getElementById('subscriptionBadge');
    const subscriptionCountdown = document.getElementById('subscriptionCountdown');
    const courseGrid = document.getElementById('courseGrid');
    const logoutBtn = document.getElementById('logoutBtn');

    const packCode = String(document.body.dataset.pack || '').toUpperCase();
    const packageConfig = PACKAGE_CONFIG[packCode];

    if (!packageConfig || !courseGrid) {
        throw new Error('Paket sahifasi noto‘g‘ri sozlangan.');
    }

    const authState = await ensureAuthenticated();
    const freshProfile = await getUserProfile(authState.user.uid, { forceRefresh: true });
    const user = authState.user;
    const profile = freshProfile || authState.profile;

    const role = normalizeRole(profile.role);
    const privilegedRole = isPrivilegedRole(profile);
    const activeSubscription = hasActiveSubscription(profile);
    const access = canAccessPaid(profile, packCode);

    if (!access.allowed) {
        const status = mapAccessReasonToDashboardStatus(access.reason);
        window.location.href = `./dashboard.html?status=${status}`;
        return;
    }

    if (packageTitle) {
        packageTitle.textContent = packageConfig.title;
    }

    if (packageSubtitle) {
        packageSubtitle.textContent = packageConfig.description;
    }

    if (profileName) {
        profileName.textContent = profile.displayName || profile.username || 'Foydalanuvchi';
    }

    if (profileMeta) {
        profileMeta.textContent = buildProfileMeta(profile, role, privilegedRole);
    }

    if (subscriptionCountdown) {
        subscriptionCountdown.textContent = buildCountdownText(profile, role, privilegedRole);
    }

    applySubscriptionBadge(profile, role, privilegedRole, activeSubscription, subscriptionBadge);
    attachLogoutHandler(logoutBtn);

    courseGrid.innerHTML = '';
    packageConfig.courses.forEach((courseCode) => {
        const courseConfig = COURSE_CONFIG[courseCode];
        if (!courseConfig) {
            return;
        }

        const progress = getCourseProgress(profile, courseCode);
        const card = createCourseCard({
            courseCode,
            title: courseConfig.title,
            description: courseConfig.description,
            href: courseConfig.href,
            progress,
            comingSoon: isCourseComingSoon(courseCode, privilegedRole),
            hasAccess: true,
            vocabLearned: getVocabLearnedCount(profile?.courses?.[courseCode])
        });

        courseGrid.appendChild(card);
    });

    saveLocalUser(user, profile);
    clearNotice(packageError);
    showNotice(packageInfo, 'Kurslardan birini tanlab davom eting.', 'success');
}

const page = document.body.dataset.page;

if (page === 'login') {
    initLoginPage();
}

if (page === 'change-password') {
    initChangePasswordPage().catch((error) => {
        const notice = document.getElementById('changeError');
        showNotice(notice, error.message || 'Sahifani yuklashda xatolik.');
    });
}

if (page === 'dashboard') {
    initDashboardPage().catch((error) => {
        const notice = document.getElementById('dashboardError');
        showNotice(notice, error.message || 'Dashboard yuklanmadi.');
    });
}

if (page === 'package-overview') {
    initPackageOverviewPage().catch((error) => {
        const notice = document.getElementById('packageError');
        showNotice(notice, error.message || 'Paket sahifasini yuklashda xatolik.');
    });
}
