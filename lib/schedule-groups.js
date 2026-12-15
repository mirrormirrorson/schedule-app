'use strict';

const { isDeepStrictEqual } = require('node:util');

class ScheduleGroupConflict extends Error {
  constructor() {
    super('schedule_group_conflict');
  }
}

function ids(groups) {
  if (!Array.isArray(groups)) throw new ScheduleGroupConflict();
  return new Set(groups.map(group => group?.id));
}

// g1–g4 are client fallback IDs, not IDs assigned by the group editor.
// A stale tab may send a new weekly mapping and a task together.
function rejectFallbackIds(next, previous, previousWeek) {
  for (const id of next) {
    if (/^g[1-4]$/.test(id) && !previous.has(id) && !previousWeek?.has(id)) {
      throw new ScheduleGroupConflict();
    }
  }
}

function validateScheduleGroups(before, after) {
  const previous = ids(before.groups ?? []);
  const template = ids(after.groups ?? []);
  if (previous.size) {
    rejectFallbackIds(template, previous);
    for (const [week, groups] of Object.entries(after.weekGroups || {})) {
      rejectFallbackIds(ids(groups), previous, ids(before.weekGroups?.[week] ?? []));
    }
  }

  for (const [week, groups] of Object.entries(after.schedules || {})) {
    // A week with tasks uses its own list if present, otherwise the template.
    // Legacy snapshots with no group metadata on either side are still valid.
    const oldList = before.weekGroups?.[week] ?? before.groups;
    const newList = after.weekGroups?.[week] ?? after.groups;
    if (oldList == null && newList == null) continue;
    const visible = ids(newList ?? []);
    const wasVisible = ids(oldList ?? []);
    for (const [id, cells] of Object.entries(groups || {})) {
      if (visible.has(id)) continue;
      // Old notes such as __overview__ can remain untouched or be deleted.
      // Never hide a previously visible task or write into a missing group.
      for (const [key, value] of Object.entries(cells || {})) {
        if (!value || (Array.isArray(value) && !value.length)) continue;
        if (wasVisible.has(id) || !isDeepStrictEqual(before.schedules?.[week]?.[id]?.[key], value)) {
          throw new ScheduleGroupConflict();
        }
      }
    }
  }
}

module.exports = { ScheduleGroupConflict, validateScheduleGroups };
