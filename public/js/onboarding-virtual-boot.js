// Same form/grid scripts as the real app; never run real boot, identity or collaboration dispatchers.
(async function(){
 if(!window.ScheduleVirtualTutorial)throw Error('Virtual bootstrap cannot run on a real page');
 const calendar=ScheduleTeachingCalendar(Date.now(),date=>WorkCalendar.getDayInfo(new Date(date+'T12:00:00')).kind==='rest');
 VirtualSchedule.calendar=calendar;
 startPolling=()=>{};await loadData();currentWeek=new Date(calendar.currentMonday+'T00:00:00');ensureGroupColors();updateWeekUI();activeGroupId=data.groups[0].id;renderAll();initCellTooltip();initPersonRadarTooltip();updateUndoHint();
 goToScheduleWeek=()=>{currentWeek=new Date(calendar.week+'T00:00:00');clearSelection();updateWeekUI();renderAll();};
 currentUser=VirtualSchedule.user;renderGreeting();setSaveStatus('saved','已保存');
 copyImageToClipboard=async()=>{await VirtualSchedule.clipboard.write([]);toast('教学演示：已复制排班图，不影响系统剪贴板');};
 document.querySelector('.logo').textContent='【内部】运营一部视频制作排表';
 await startFreeScheduleTour({required:true,complete:virtualTutorialComplete});
})();
