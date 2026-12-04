(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.ScheduleFloatingResults = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', api.bind);
    else api.bind();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function placement(rect, viewport, desiredHeight = 360) {
    const edge = 12, gap = 6;
    const below = Math.max(0, viewport.height - rect.bottom - gap - edge);
    const above = Math.max(0, rect.top - gap - edge);
    const up = below < Math.min(desiredHeight, 240) && above > below;
    const height = Math.max(0, Math.min(desiredHeight, up ? above : below));
    const width = Math.min(rect.width, Math.max(0, viewport.width - edge * 2));
    return {
      left: Math.max(edge, Math.min(rect.left, viewport.width - width - edge)),
      top: up ? rect.top - gap - height : rect.bottom + gap,
      width, height, direction: up ? 'up' : 'down',
    };
  }

  function bind() {
    const modal = document.getElementById('structuredScheduleModal');
    if (!modal || modal.dataset.floatingResults === '1') return;
    modal.dataset.floatingResults = '1';
    const selector = '.structured-project-results,.video-name-results,.structured-contact-results';
    let frame = 0;
    const anchorFor = box => box.parentElement.querySelector('input');
    const close = box => {
      if (box.classList.contains('is-open')) box.classList.remove('is-open');
      if (box.matches(':popover-open')) box.hidePopover();
    };
    function update() {
      frame = 0;
      for (const box of modal.querySelectorAll(selector)) {
        const anchor = anchorFor(box);
        if (!box.classList.contains('is-open') || modal.style.display === 'none' || !anchor?.getClientRects().length) {
          if (box.matches(':popover-open')) box.hidePopover();
          continue;
        }
        const rect = anchor.getBoundingClientRect();
        const body = modal.querySelector('[data-role="body"]').getBoundingClientRect();
        if (rect.bottom < body.top || rect.top > body.bottom) { close(box); continue; }
        if (!box.classList.contains('structured-floating-results')) box.classList.add('structured-floating-results');
        // Top-layer rendering escapes the scroll body's clipping without moving
        // the element: existing delegated selection/delete/rename handlers survive.
        if (typeof box.showPopover === 'function') {
          if (!box.hasAttribute('popover')) box.setAttribute('popover', 'manual');
          if (!box.matches(':popover-open')) box.showPopover();
        }
        const position = placement(rect, { width: innerWidth, height: innerHeight });
        box.style.width = position.width + 'px';
        box.style.maxHeight = position.height + 'px';
        box.style.left = position.left + 'px';
        box.style.top = position.top + 'px';
        box.dataset.direction = position.direction;
        // Upward placement uses the actual content height, not an empty 360px gap.
        if (position.direction === 'up') box.style.top = rect.top - 6 - box.getBoundingClientRect().height + 'px';
      }
    }
    function schedule() { if (!frame) { frame = 1; queueMicrotask(update); } }
    new MutationObserver(schedule).observe(modal, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    // Geometry styles are intentionally not observed: no animation-frame loop.
    new MutationObserver(schedule).observe(modal, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('pointerdown', event => {
      for (const box of modal.querySelectorAll(selector)) {
        if (!box.contains(event.target) && !box.parentElement.contains(event.target)) close(box);
      }
    }, true);
    modal.addEventListener('click', event => {
      const button = event.target.closest('button');
      const box = button?.closest(selector);
      // Dismiss before opening the rename/delete dialog, otherwise a top-layer
      // results list would sit above that confirmation. Keep pagination open.
      if (box && button.dataset.action !== 'moreProjects') close(box);
    });
    modal.addEventListener('keydown', event => {
      if (event.key === 'Escape') for (const box of modal.querySelectorAll(selector)) close(box);
    });
  }
  return { placement, bind };
});
