function setupHorizontalRowControls() {
  const rowSelector = ".poster-row, .cast-strip, .continue-strip";
  const updateRow = (shell) => {
    const row = shell.querySelector("[data-arrow-scroll-target]");
    if (!row) return;
    const max = Math.max(0, row.scrollWidth - row.clientWidth);
    shell.classList.toggle("has-horizontal-overflow", max > 4);
    shell.querySelectorAll("[data-row-scroll-dir]").forEach((button) => {
      const dir = Number(button.dataset.rowScrollDir);
      button.disabled = max <= 4 || (dir < 0 ? row.scrollLeft <= 4 : row.scrollLeft >= max - 4);
    });
  };
  const decorateRows = (root = document) => {
    root.querySelectorAll?.(rowSelector).forEach((row) => {
      if (row.closest(".horizontal-scroll-shell")) return;
      const shell = document.createElement("div");
      shell.className = "horizontal-scroll-shell";
      row.parentNode.insertBefore(shell, row);
      shell.appendChild(row);
      row.dataset.arrowScrollTarget = "true";
      shell.insertAdjacentHTML("beforeend", `
        <button type="button" class="horizontal-scroll-arrow is-left" data-row-scroll-dir="-1" aria-label="Scroll left">‹</button>
        <button type="button" class="horizontal-scroll-arrow is-right" data-row-scroll-dir="1" aria-label="Scroll right">›</button>
      `);
      row.addEventListener("scroll", () => updateRow(shell), { passive: true });
      if ("ResizeObserver" in window) {
        const observer = new ResizeObserver(() => updateRow(shell));
        observer.observe(row);
      } else {
        window.addEventListener("resize", () => updateRow(shell), { passive: true });
      }
      requestAnimationFrame(() => updateRow(shell));
    });
  };

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-row-scroll-dir]");
    if (!button) return;
    const shell = button.closest(".horizontal-scroll-shell");
    const row = shell?.querySelector("[data-arrow-scroll-target]");
    if (!row) return;
    row.scrollBy({ left: Number(button.dataset.rowScrollDir) * Math.max(240, Math.round(row.clientWidth * 0.8)), behavior: "smooth" });
  });
  decorateRows();
  if ("MutationObserver" in window && document.body) {
    const observer = new MutationObserver((changes) => {
      if (changes.some((change) => change.addedNodes.length)) decorateRows();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
}
