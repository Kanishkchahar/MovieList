// Keep the underlying selects for form values, change events, and native fallback.
const compactSelects = new WeakMap();
let openCompactSelect;
let compactSelectMenu;

function syncCompactSelect(select) {
  const picker = compactSelects.get(select);
  if (!picker) return;
  const text = select.selectedOptions[0]?.label || "Select";
  picker.text.textContent = text;
  picker.button.setAttribute("aria-label", picker.label ? picker.label + ", " + text : text);
  picker.button.disabled = select.matches(":disabled");
  picker.button.hidden = select.hidden || select.classList.contains("hidden");
  if (openCompactSelect === picker && (picker.button.disabled || picker.button.hidden)) closeCompactSelect();
}

function setCompactSelectValue(select, value) {
  if (!select) return;
  select.value = value;
  syncCompactSelect(select);
}

function focusCompactSelect(select) {
  if (compactSelectMenu && select?.matches("select")) enhanceCompactSelect(select);
  (compactSelects.get(select)?.button || select)?.focus({ preventScroll: true });
}

function enhanceCompactSelect(select) {
  if (select.multiple || select.size > 1 || compactSelects.has(select)) return;
  const label = select.getAttribute("aria-label") || [...select.labels].map(node => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll("select, button").forEach(control => control.remove());
    return copy.textContent.trim();
  }).join(" ");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "compact-select-trigger";
  button.dataset.selectFor = select.id;
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "compact-select-options");
  const text = document.createElement("span");
  button.append(text);
  const picker = { select, button, text, label };
  compactSelects.set(select, picker);
  select.after(button);
  select.dataset.compactSelect = "";
  select.addEventListener("change", () => syncCompactSelect(select));
  button.onclick = () => {
    if (openCompactSelect === picker) closeCompactSelect(true);
    else showCompactSelect(picker);
  };
  button.onkeydown = event => {
    if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (openCompactSelect === picker && (event.key === "Enter" || event.key === " ")) closeCompactSelect(true);
    else showCompactSelect(picker, event.key === "ArrowUp");
  };
  syncCompactSelect(select);
}

function closeCompactSelect(restoreFocus = false) {
  if (!openCompactSelect) return;
  const { button } = openCompactSelect;
  openCompactSelect = null;
  button.setAttribute("aria-expanded", "false");
  if (compactSelectMenu.hidePopover && compactSelectMenu.matches(":popover-open")) compactSelectMenu.hidePopover();
  compactSelectMenu.hidden = true;
  if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
}

function positionCompactSelect() {
  if (!openCompactSelect) return;
  const { button } = openCompactSelect;
  if (!button.getClientRects().length) {
    closeCompactSelect();
    return;
  }
  const rect = button.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft || 0;
  const top = viewport?.offsetTop || 0;
  const width = viewport?.width || document.documentElement.clientWidth;
  const height = viewport?.height || window.innerHeight;
  if (rect.bottom < top || rect.top > top + height) {
    closeCompactSelect();
    return;
  }
  const margin = 8;
  const spaceBelow = top + height - rect.bottom - margin * 2;
  const spaceAbove = rect.top - top - margin * 2;
  const above = spaceBelow < compactSelectMenu.offsetHeight && spaceAbove > spaceBelow;
  const menuWidth = Math.min(Math.max(rect.width, 142), 218, width - margin * 2);
  const x = Math.max(left + margin, Math.min(rect.left, left + width - menuWidth - margin));
  compactSelectMenu.style.width = menuWidth + "px";
  compactSelectMenu.style.maxHeight = Math.max(34, above ? spaceAbove : spaceBelow) + "px";
  const y = above ? rect.top - compactSelectMenu.offsetHeight - 4 : rect.bottom + 4;
  compactSelectMenu.style.left = x + "px";
  compactSelectMenu.style.top = Math.max(top + margin, y) + "px";
}

function renderCompactSelectOptions() {
  const { select } = openCompactSelect;
  const list = compactSelectMenu.querySelector('[role="listbox"]');
  const query = compactSelectMenu.querySelector("input").value.trim().toLocaleLowerCase();
  const options = Array.from(select.options).flatMap((option, index) => {
    if (option.hidden || option.closest("optgroup")?.hidden) return [];
    const label = option.label.toLocaleLowerCase();
    const exact = label === query || option.value.toLocaleLowerCase() === query;
    if (query && !exact && !label.includes(query)) return [];
    return [{ option, index, rank: exact ? 0 : label.startsWith(query) ? 1 : 2 }];
  });
  if (query) options.sort((a, b) => a.rank - b.rank);
  list.innerHTML = options.map(({ option, index }) =>
    `<button type="button" role="option" tabindex="-1" aria-selected="${option.selected}" data-option-index="${index}"${option.disabled || option.closest("optgroup")?.disabled ? " disabled" : ""}>
      <span>${esc(option.label)}</span>
    </button>`
  ).join("") || '<p role="status">No matches</p>';
  list.scrollTop = 0;
}

function showCompactSelect(picker, fromEnd = false) {
  closeCompactSelect();
  if (picker.button.disabled) return;
  openCompactSelect = picker;
  const menu = compactSelectMenu;
  const { select, button, label } = picker;
  const input = menu.querySelector("input");
  const list = menu.querySelector('[role="listbox"]');
  input.hidden = select.options.length <= 10;
  input.value = "";
  list.setAttribute("aria-label", label || "Options");
  renderCompactSelectOptions();
  (select.closest("dialog[open]") || document.body).append(menu);
  menu.hidden = false;
  menu.style.maxHeight = "";
  if (menu.showPopover) menu.showPopover();
  button.setAttribute("aria-expanded", "true");
  positionCompactSelect();
  if (!openCompactSelect) return;
  const preferred = list.querySelector('[aria-selected="true"]:enabled') ||
    (fromEnd ? [...list.querySelectorAll("button:enabled")].at(-1) : list.querySelector("button:enabled"));
  if (!input.hidden) input.focus({ preventScroll: true });
  else (preferred || menu).focus({ preventScroll: true });
  if (preferred) list.scrollTop = Math.max(0, preferred.offsetTop - list.clientHeight / 2);
}

function initCompactSelects() {
  const menu = document.createElement("div");
  menu.className = "compact-select-menu";
  menu.setAttribute("popover", "manual");
  menu.tabIndex = -1;
  menu.hidden = true;
  menu.innerHTML = '<input type="search" placeholder="Search options" aria-label="Search options" autocomplete="off"><div id="compact-select-options" class="compact-select-options" role="listbox"></div>';
  compactSelectMenu = menu;
  document.body.append(menu);
  document.querySelectorAll("select").forEach(enhanceCompactSelect);
  new MutationObserver(records => {
    const changed = new Set();
    for (const record of records) {
      const select = record.target.closest?.("select");
      if (select) changed.add(select);
      if (record.type !== "childList") continue;
      for (const node of record.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches("select")) enhanceCompactSelect(node);
        else if (node.childElementCount) node.querySelectorAll("select").forEach(enhanceCompactSelect);
      }
    }
    changed.forEach(syncCompactSelect);
    if (openCompactSelect && (!openCompactSelect.button.getClientRects().length || changed.has(openCompactSelect.select))) closeCompactSelect();
  }).observe(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["disabled", "hidden", "class", "selected", "label"],
  });

  const input = menu.querySelector("input");
  input.oninput = () => {
    renderCompactSelectOptions();
    positionCompactSelect();
  };
  menu.onclick = event => {
    const option = event.target.closest("[data-option-index]");
    if (!option || !openCompactSelect) return;
    const { select } = openCompactSelect;
    const index = Number(option.dataset.optionIndex);
    const changed = select.selectedIndex !== index;
    select.selectedIndex = index;
    syncCompactSelect(select);
    closeCompactSelect(true);
    if (changed) {
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  menu.onkeydown = event => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      closeCompactSelect(true);
      return;
    }
    const options = [...menu.querySelectorAll("button:enabled")];
    const index = options.indexOf(document.activeElement);
    if (event.key === "Enter") {
      event.preventDefault();
      (options[index] || options[0])?.click();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (event.key === "ArrowUp" && index === 0 && !input.hidden) input.focus();
      else {
        const next = index + (event.key === "ArrowDown" ? 1 : -1);
        options[Math.max(0, Math.min(next, options.length - 1))]?.focus();
      }
    } else if ((event.key === "Home" || event.key === "End") && event.target !== input) {
      event.preventDefault();
      options.at(event.key === "Home" ? 0 : -1)?.focus();
    }
  };
  document.addEventListener("pointerdown", event => {
    if (openCompactSelect && !menu.contains(event.target) && !openCompactSelect.button.contains(event.target)) closeCompactSelect();
  }, true);
  document.addEventListener("focusin", event => {
    if (openCompactSelect && !menu.contains(event.target) && event.target !== openCompactSelect.button) closeCompactSelect();
  });
  document.addEventListener("click", event => {
    if (openCompactSelect && !menu.contains(event.target) && !openCompactSelect.button.contains(event.target)) closeCompactSelect();
    const control = event.target.closest("label")?.control;
    const picker = compactSelects.get(control);
    if (!picker || picker.button.disabled || event.target.closest("button, input, select")) return;
    event.preventDefault();
    picker.button.click();
  });
  window.addEventListener("scroll", event => {
    if (!menu.contains(event.target instanceof Node ? event.target : null)) positionCompactSelect();
  }, true);
  window.addEventListener("resize", positionCompactSelect);
  window.visualViewport?.addEventListener("resize", positionCompactSelect);
  window.visualViewport?.addEventListener("scroll", positionCompactSelect);
}
