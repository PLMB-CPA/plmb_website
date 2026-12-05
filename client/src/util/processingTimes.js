
export function minutesBetween(from, to) {
    if (!from || !to) return null;
    const diff = (new Date(to) - new Date(from)) / 60000;
    if (!Number.isFinite(diff)) return null;
    return Math.max(0, Math.round(diff));
}

export function formatDuration(minutes) {
    if (minutes == null || !Number.isFinite(minutes)) return '—';
    const total = Math.round(minutes);
    const days = Math.floor(total / 1440);
    const hours = Math.floor((total % 1440) / 60);
    const mins = total % 60;
    if (days > 0) return `${days} d ${hours} h`;
    if (hours > 0) return `${hours} h ${mins} min`;
    return `${mins} min`;
}

export function inquiryStages(inq, now = new Date()) {
    const intake = inq.date ? new Date(inq.date) : null;
    const readAt = inq.readAt ? new Date(inq.readAt) : null;
    const repliedAt = inq.repliedAt ? new Date(inq.repliedAt) : null;
    const stages = [];

    if (intake) {
        const newEnd = readAt || repliedAt;
        stages.push({ stage: 'New', minutes: minutesBetween(intake, newEnd || now), ongoing: !newEnd });
    }
    if (readAt) {
        stages.push({ stage: 'In progress', minutes: minutesBetween(readAt, repliedAt || now), ongoing: !repliedAt });
    }

    return {
        stages,
        totalMinutes: intake && repliedAt ? minutesBetween(intake, repliedAt) : null,
        untracked: false,
    };
}

export function remittanceStages(rem, now = new Date()) {
    const intake = rem.createdAt ? new Date(rem.createdAt) : null;

    const sorted = (rem.statusHistory || [])
        .filter(h => h && h.status && h.changedAt)
        .map(h => ({ status: h.status, at: new Date(h.changedAt) }))
        .sort((a, b) => a.at - b.at);
    const entries = [];
    for (const h of sorted) {
        if (!entries.length || entries[entries.length - 1].status !== h.status) entries.push(h);
    }

    const untracked = entries.length === 0 && !!intake;
    if (untracked) entries.push({ status: rem.status, at: intake });

    const stages = entries.map((e, i) => {
        const next = entries[i + 1];
        const isLast = i === entries.length - 1;
        const terminal = e.status === 'Completed';
        return {
            stage: e.status,
            minutes: terminal ? null : minutesBetween(e.at, next ? next.at : now),
            ongoing: isLast && !terminal,
        };
    });

    const completed = entries.length > 0 && entries[entries.length - 1].status === 'Completed';
    return {
        stages,
        totalMinutes: intake && completed ? minutesBetween(intake, entries[entries.length - 1].at) : null,
        untracked,
    };
}
