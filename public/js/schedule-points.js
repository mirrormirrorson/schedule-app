(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./schedule-domain'), require('./rollout-policy'));
  } else {
    root.SchedulePoints = factory(root.ScheduleDomain, root.ScheduleRolloutPolicy);
  }
})(typeof window === 'undefined' ? globalThis : window, function (domain, rollout) {
  'use strict';

  const cents = n => Math.round(n * 100);
  const amount = n => Number.isFinite(n) && n > 0 ? cents(n) / 100 : 0;

  function applies(date) {
    const from = typeof window === 'undefined' ? globalThis.process?.env?.POINT_SCALE_START :
      !window.ScheduleVirtualTutorial && window.ScheduleRolloutConfig?.pointScaleStart;
    return !from || !date || date >= from;
  }

  function itemPoints(item) {
    return amount(item?.productionType === '修改' ? Number(item.expectedHours) * 2 : Number(item?.score));
  }

  function points(entry) {
    return (entry?.items || []).reduce((sum, item) => sum + cents(itemPoints(item)), 0) / 100;
  }

  // Distribute integer hundredths; the visible daily subtotals add up to the order.
  function share(total, index, length) {
    return Math.round(total * (index + 1) / length) - Math.round(total * index / length);
  }

  function dailyPoints(entry, date, anchor = entry?.startDate || date) {
    if (!entry || !date) return 0;
    const { start, end } = domain.range(entry, anchor);
    if (date < start || date > end) return 0;
    const days = domain.dates(start, end);
    return share(cents(points(entry)), days.indexOf(date), days.length) / 100;
  }

  const hour = 60 * 60 * 1000;
  const withinHour = (time, now) => now >= time && now - time <= hour;
  const occupies = (task, personId, date) =>
    task && task.personId === personId && task.start <= date && date <= task.end;
  const compensation = subtotal => Math.round(subtotal * 2 / 300);

  // A part represents one actually released teacher/day. Clocks for dates the
  // order never left stay intact, even if the start of a multi-day block moves.
  function partsOf(row) {
    if (row.parts) return row.parts;
    const dates = row.dates || [row.date];
    return dates.map((date, i) => ({
      date, arrivedAt:null, cents:share(cents(row.eligiblePoints ?? row.releasePoints), i, dates.length),
    }));
  }

  function recalculate(receipt, parts) {
    if (!parts.length) return null;
    const dates = parts.map(p => p.date).sort();
    const subtotal = parts.reduce((sum, p) => sum + p.cents, 0);
    return {...receipt, parts, date:dates[0], dates, week:domain.weekFor(dates[0]),
      releasePoints:subtotal / 100, eligiblePoints:subtotal / 100, points:compensation(subtotal)};
  }

  function gradeRelease(before, old, next, now, week, entered) {
    const {entry, personId, personName, start, end, external} = old;
    if (external || !applies(end) || (rollout && !rollout.countable(entry, start))) return null;
    const items = entry.items || [];
    const sameTeacher = next && next.personId === personId;
    const removed = sameTeacher ? items.filter(i => !next.entry.items?.some(n => n.id === i.id)) : items;
    if (sameTeacher && !removed.length && next.start <= start && next.end >= end) return null;

    const first = Date.parse(before.orderFirstSavedAt?.[entry.orderId] || entry.createdAt);
    const newOrder = withinHour(first, now) && domain.weekFor(domain.shanghaiToday(first)) === week;
    const days = domain.dates(start, end);
    const total = cents(points(entry));
    const partial = removed.reduce((n, item) => n + cents(itemPoints(item)), 0);
    const dates = [], parts = [];
    let released = 0, due = 0, fresh = false, moved = false;
    for (const [index, day] of days.entries()) {
      if (!applies(day)) continue;
      const retained = occupies(next, personId, day);
      if (retained && !removed.length) continue;
      const daily = share(retained ? partial : total, index, days.length);
      dates.push(day);
      released += daily;
      if (!daily || domain.weekFor(day) > week) continue;
      const arrivedAt = entered[day] || null;
      if (arrivedAt && withinHour(Date.parse(arrivedAt), now)) { moved = true; continue; }
      if (!arrivedAt && newOrder && domain.weekFor(day) === week) { fresh = true; continue; }
      due += daily;
      parts.push({date:day, cents:daily, arrivedAt});
    }
    if (!dates.length) return null;
    const eligible = due > 0;
    const action = !next ? 'delete' : (!sameTeacher || start !== next.start || end !== next.end) ? 'move' : 'modify';
    const reason = !total ? '原单无分值' : eligible
      ? (due < released ? '仅补已到排班周且超过免补期的部分' : '已进入排班周，原位补偿')
      : moved ? '移入这个位置不超过 60 分钟，免补' : fresh ? '本周新建一小时内免补' : '尚未进入原排班周';
    return {
      action, orderId: entry.orderId, taskType: entry.taskType, personId, personName,
      date: dates[0], dates, groupId: old.group, week: domain.weekFor(dates[0]),
      start, end, projectId: entry.projectId, projectName: entry.projectName,
      contact: entry.contact?.name || '', videoNames: (action === 'modify' ? removed : items).map(i => i.videoName).filter(Boolean),
      originalPoints: total / 100, releasePoints: released / 100, eligiblePoints: due / 100,
      points: compensation(due), eligible, reason, parts, reviewRequired:false,
      firstSavedAt: Number.isFinite(first) ? new Date(first).toISOString() : null,
      createdAt: now.toISOString(),
      toPersonId: next?.personId || null, toPersonName: next?.personName || null,
      toStart: next?.start || null, toEnd: next?.end || null,
      removedItemIds: removed.map(item => item.id),
    };
  }

  // Compute the same transition for a browser quote and for the authoritative
  // server save. The client never submits placings or receipts as editable data.
  function plan(before, after, now = new Date(), previous = domain.tasks(before), current = domain.tasks(after)) {
    const clock = new Date(now), stamp = clock.toISOString();
    const week = domain.weekFor(domain.shanghaiToday(clock));
    const ledger = new Map();
    for (const row of Object.values(before.compensations || {})) {
      if (row.reversed) continue;
      if (!ledger.has(row.orderId)) ledger.set(row.orderId, []);
      ledger.get(row.orderId).push(row);
    }
    const result = [];
    for (const [id, old] of previous) {
      if (old.entry.schemaVersion !== 2) continue;
      const next = current.get(id), prior = before.orderPlacement?.[id];
      const entered = prior?.personId === old.personId ? prior.entered : {};
      let release = gradeRelease(before, old, next, clock, week, entered);
      const changed = !next || next.personId !== old.personId || next.start !== old.start || next.end !== old.end;
      if (!release && !changed) continue;
      const changes = new Map(), withdrawals = [], arrivals = {};
      const rows = ledger.get(id) || [];
      if (next) {
        for (const date of domain.dates(next.start, next.end)) {
          const since = occupies(old, next.personId, date) ? entered[date] : stamp;
          if (since) arrivals[date] = since;
        }
        for (const row of rows) {
          if (row.personId !== next.personId) continue;
          const back = [], kept = [];
          for (const part of partsOf(row)) {
            if (occupies(next, row.personId, part.date) && !occupies(old, row.personId, part.date)) {
              back.push(part.date);
              // Restore the old clock, so A → B → A → B pays A exactly once.
              if (part.arrivedAt) arrivals[part.date] = part.arrivedAt;
              else delete arrivals[part.date];
            } else kept.push(part);
          }
          if (!back.length) continue;
          const remaining = recalculate(row, kept);
          changes.set(row.id, remaining);
          withdrawals.push({personId:row.personId, personName:row.personName, groupId:row.groupId,
            dates:back, points:row.points - (remaining?.points || 0)});
        }
      }
      const placement = Object.keys(arrivals).length ? {personId:next.personId, entered:arrivals} : null;
      if (!release && withdrawals.length) {
        // Expanding a range (or returning from external) can reverse a release
        // even though no internal date is being vacated this time.
        release = {action:'move', orderId:id, personId:old.personId, personName:old.personName,
          taskType:old.entry.taskType, projectName:old.entry.projectName, date:old.start, dates:[old.start],
          createdAt:stamp, originalPoints:points(old.entry), releasePoints:0, eligiblePoints:0,
          eligible:false, points:0, reason:'恢复原档期，本次没有新释放的档期'};
      }
      if (release && withdrawals.length) release.withdrawals = withdrawals;
      let receipt = null;
      if (release?.eligible) {
        // Releasing Mon then Tue from the same two-day block should round
        // once (5 + 5 → 7), not twice (3 + 3). A later, independently
        // occupied slot has a different arrival clock and earns its own slip.
        const parts = new Map(release.parts.map(p => [p.date, p]));
        const merged = [];
        for (const original of rows) {
          if (original.personId !== old.personId) continue;
          const row = changes.has(original.id) ? changes.get(original.id) : original;
          if (!row) continue;
          const existing = partsOf(row);
          const sameDay = existing.some(p => parts.has(p.date));
          const sameSpan = withinHour(Date.parse(row.createdAt), clock) &&
            existing.some(p => release.parts.some(q => q.arrivedAt === p.arrivedAt &&
              (domain.addDays(p.date, 1) === q.date || domain.addDays(q.date, 1) === p.date)));
          if (!sameDay && !sameSpan) continue;
          for (const part of existing) {
            const added = parts.get(part.date);
            parts.set(part.date, added ? {...part, cents:part.cents + added.cents} : part);
          }
          merged.push(row);
          changes.set(row.id, null);
        }
        receipt = recalculate(release, [...parts.values()]);
        delete receipt.withdrawals;
        if (merged.length) {
          receipt.id = merged[0].id;
          receipt.videoNames = [...new Set([...merged.flatMap(r => r.videoNames || []), ...release.videoNames])];
          const was = merged.reduce((s, r) => s + r.points, 0);
          release.merged = {was, total:receipt.points, base:receipt.eligiblePoints};
          release.points = receipt.points - was;
        }
      }
      const locked = rows.some(row => changes.has(row.id) && (row.reviewedPoints != null || row.reviewedAt));
      if (locked && release) release.locked = true;
      result.push({id, placement, release, receipt, changes, locked});
    }
    return result;
  }

  function preview(...args) {
    return plan(...args).map(p => p.release).filter(Boolean);
  }

  return {applies, itemPoints, points, dailyPoints, plan, preview};
});
