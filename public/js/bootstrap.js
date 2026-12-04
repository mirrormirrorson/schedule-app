(async function init() {
  try { if (!await initDingTalkLogin()) return; }
  catch (_) { alert('无法检查登录状态，请刷新重试'); return; }
  currentWeek = getMonday(schedulePreviewNow());
  if(window.ScheduleRolloutConfig?.localPreview)currentWeek=new Date(scheduleWeekKey()+'T00:00:00');
  await loadData();
  ensureGroupColors();
  updateWeekUI();
  if (weekGroups().length > 0) activeGroupId = weekGroups()[0].id;
  renderAll();
  initCellTooltip();
  initPersonRadarTooltip();
  updateUndoHint();
  await initIdentity();
  if(currentUser) initNewUserGuide();
  initPresence();
  if (hasPendingSync()) requestSync();
  else setSaveStatus('saved');
})();
