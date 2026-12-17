/**
 * reports.js — lists, statistics, certificates and the journal. Reading only.
 *
 * A list goes straight from the server to the operator's chat. The model is
 * told how many students are on it and, at most, the first few of them.
 */
import { readAdmin } from './backend.js';
import { certificatesCard, journalCard, listCard, statsCard } from './cards.js';
import { LIMITS } from './config.js';
import { FILTERS, countStudents, listStudents, loadStudents } from './directory.js';
import { setFocus, setShown } from './people.js';
import { readJournal } from './store.js';
import { PACKS, formatDate } from './terms.js';

export async function showList(turn, spec, { page = 0, messageId = null } = {}) {
    const safe = {
        filter: FILTERS.includes(spec.filter) ? spec.filter : 'all',
        course: PACKS.includes(spec.course) ? spec.course : null,
        days: Number.isInteger(spec.days) && spec.days > 0 && spec.days <= 3650 ? spec.days : null
    };
    const { students, days } = await listStudents(turn.operatorId, safe);
    const card = listCard(students, { ...safe, days }, days, page, turn.lang);
    await turn.say(card.html, card.keyboard, messageId);
    if (messageId) return;

    if (students.length === 1) setFocus(turn, students[0]);
    else setShown(turn, students);
    turn.note(`List "${safe.filter}"${safe.course ? ` ${safe.course}` : ''} shown to the operator: ${students.length} students.`, {
        count: students.length,
        first: students.slice(0, LIMITS.candidates).map((student) => ({
            login: student.username, name: student.name, until: student.endMs ? formatDate(student.endMs) : null
        }))
    });
}

export async function showStats(turn) {
    const [students, { analytics }] = await Promise.all([
        loadStudents(turn.operatorId),
        readAdmin(turn.operatorId, 'global-analytics')
    ]);
    const counts = countStudents(students);
    await turn.say(statsCard(counts, analytics, turn.lang));
    const { users, progress } = analytics;
    turn.note('Statistics card shown.', {
        ...counts,
        new_7_days: users.new7,
        new_30_days: users.new30,
        studied_today: users.activeToday,
        studied_30_days: users.active30,
        average_progress_percent: progress.averageCompletion,
        certificates: progress.certificates
    });
}

export async function showCertificates(turn, query) {
    const asked = String(query || '').trim().slice(0, 80);
    const { results } = await readAdmin(turn.operatorId, 'search-certificates', { q: asked });
    await turn.say(certificatesCard(asked, results, turn.lang));
    turn.note(`Certificates shown: ${results.length}.`, {
        count: results.length,
        first: results.slice(0, 5).map((item) => ({ number: item.certificateNumber, course: item.course, login: item.username }))
    });
}

export async function showJournal(turn) {
    const items = await readJournal(15);
    await turn.say(journalCard(items, turn.lang));
    turn.note(`Journal shown: ${items.length} entries.`);
}
