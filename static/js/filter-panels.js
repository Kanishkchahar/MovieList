let openBrowseFilters = null;

function closeBrowseFilters(restoreFocus = false) {
  if (!openBrowseFilters) return;
  const { button, panel } = openBrowseFilters;
  openBrowseFilters = null;
  if (panel.contains(openCompactSelect?.select)) closeCompactSelect();
  if (panel.hidePopover && panel.matches(":popover-open")) panel.hidePopover();
  panel.hidden = true;
  button.setAttribute("aria-expanded", "false");
  if (restoreFocus) button.focus({ preventScroll: true });
}

function positionBrowseFilters() {
  if (!openBrowseFilters) return;
  const { button, panel } = openBrowseFilters;
  const rect = button.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const right = left + (viewport?.width ?? document.documentElement.clientWidth);
  const bottom = top + (viewport?.height ?? window.innerHeight);
  if (!rect.width || rect.bottom <= top || rect.top >= bottom) {
    closeBrowseFilters();
    return;
  }

  const margin = 8;
  const gap = 6;
  const width = Math.min(320, right - left - 2 * margin);
  panel.style.width = `${width}px`;
  panel.style.left = `${Math.max(left + margin, Math.min(rect.right - width, right - width - margin))}px`;
  const below = bottom - rect.bottom - gap - margin;
  const above = rect.top - top - gap - margin;
  const height = Math.min(panel.scrollHeight + 2, 264);
  const flip = below < height && above > below;
  panel.style.maxHeight = `${Math.max(0, Math.min(height, flip ? above : below))}px`;
  panel.style.top = `${flip ? rect.top - gap - panel.offsetHeight : rect.bottom + gap}px`;
}

function initBrowseFilters() {
  function dismissOutside(event) {
    if (!openBrowseFilters) return;
    const { button, panel } = openBrowseFilters;
    if (button.contains(event.target) || panel.contains(event.target)) return;
    if (compactSelectMenu?.contains(event.target) && panel.contains(openCompactSelect?.select)) return;
    closeBrowseFilters();
  }

  document.addEventListener("click", event => {
    const button = event.target.closest("[data-browse-filters]");
    if (button) {
      const panel = document.getElementById(button.getAttribute("aria-controls"));
      if (!panel) return;
      if (openBrowseFilters?.button === button) return closeBrowseFilters(true);
      closeBrowseFilters();
      openBrowseFilters = { button, panel };
      button.setAttribute("aria-expanded", "true");
      panel.hidden = false;
      panel.showPopover?.();
      positionBrowseFilters();
      panel.querySelector("button:enabled, select:enabled:not([data-compact-select])")?.focus({ preventScroll: true });
    } else if (openBrowseFilters?.panel.contains(event.target.closest("[data-close-browse-filters]"))) {
      closeBrowseFilters(true);
    }
  });
  document.addEventListener("click", dismissOutside, true);
  document.addEventListener("focusin", dismissOutside);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !openBrowseFilters || openCompactSelect || event.defaultPrevented) return;
    if (CSS.supports("selector(select:open)") && event.target.matches("select:open")) return;
    event.preventDefault();
    event.stopPropagation();
    closeBrowseFilters(true);
  }, true);
  window.addEventListener("scroll", event => {
    if (event.target !== openBrowseFilters?.panel) positionBrowseFilters();
  }, true);
  window.addEventListener("resize", positionBrowseFilters);
  window.visualViewport?.addEventListener("resize", positionBrowseFilters);
  window.visualViewport?.addEventListener("scroll", positionBrowseFilters);
}
