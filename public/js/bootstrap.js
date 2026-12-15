(async function init() {
  try { if (!await initDingTalkLogin()) return; }
  catch (_) { alert('无法检查登录状态，请刷新重试'); return; }
  currentWeek = getMonday(schedulePreviewNow());
  if(window.ScheduleRolloutConfig?.localPreview)currentWeek=new Date(scheduleWeekKey()+'T00:00:00');
  // Until the first successful read there is no trustworthy editable baseline.
  while (!await loadData()) {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal';
    dialog.style.margin = 'auto';
    dialog.setAttribute('aria-label', '排班读取失败');
    dialog.innerHTML = '<h3>暂时无法读取排班</h3>'
      + '<p class="modal-section">请检查网络后重新读取。已有本机草稿会保留，不会用空表覆盖线上排班。</p>'
      + '<button type="button" class="btn btn-p">重新读取</button>';
    dialog.oncancel = event => event.preventDefault();
    document.body.appendChild(dialog);
    dialog.showModal();
    await new Promise(resolve => { dialog.querySelector('button').onclick = resolve; });
    dialog.close();
    dialog.remove();
  }
  updateWeekUI();
  if (weekGroups().length > 0) activeGroupId = weekGroups()[0].id;
  renderAll();
  initCellTooltip();
  initPersonRadarTooltip();
  updateUndoHint();
  await initIdentity();
  if(currentUser) initNewUserGuide();
  initPresence();
  if (syncRequested && !syncRejected) requestSync();
})();
