function resetLibraryFilters() {
  state.rowFilter = null;
  state.providerFilter = "all";
  state.verdictFilter = "all";
  state.genreFilter = "all";
  state.statusFilter = "not_watchlist";
  state.sectionOnly = false;
  state.tabQueries[state.tab] = "";
  if ($("#genre-filter")) $("#genre-filter").value = "all";
  if ($("#verdict-filter")) $("#verdict-filter").value = "all";
  if ($("#library-search-input")) $("#library-search-input").value = "";
  if ($("#btn-clear-library-search")) $("#btn-clear-library-search").hidden = true;
  const statusGroup = $("#status-filter-group");
  if (statusGroup) statusGroup.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.status === "not_watchlist"));
}

function openSeeAll(key) {
  state.homeView = false;
  state.sectionOnly = true;
  state.rowFilter = null;
  state.verdictFilter = "all";
  state.genreFilter = "all";
  state.providerFilter = "all";
  if (key.startsWith("verdict:")) state.verdictFilter = key.slice(8);
  if ($("#genre-filter")) $("#genre-filter").value = state.genreFilter;
  if ($("#verdict-filter")) $("#verdict-filter").value = state.verdictFilter;
  renderLibrary();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderLibrary() {
  const container = $("#library-container");
  const controls = $("#controls-bar");
  const backBtn = $("#btn-home-back");
  if (state.tab === "franchises") {
    controls?.classList.add("hidden");
    renderFranchises(container);
    return;
  }
  if (!state.libraryLoaded) {
    container.className = "library-loading";
    container.innerHTML = '<p role="status">Loading your collection…</p>';
    return;
  }
  const tabQ = (state.tabQueries[state.tab] || "").trim();
  const defaultFilters = state.verdictFilter === "all" && state.genreFilter === "all" && state.providerFilter === "all" && state.statusFilter === "not_watchlist" && !state.rowFilter;
  const rowsMode = state.homeView && !tabQ && defaultFilters;
  updateGenreOptions();
  if (controls) {
    controls.classList.remove("hidden");
    controls.classList.toggle("section-mode", Boolean(state.sectionOnly));
    syncStickyHeights();
  }
  if (backBtn) backBtn.classList.toggle("hidden", rowsMode);
  if (rowsMode) {
    if (state.tab === "watching" && getHomeBaseItems(state.tab).length) {
      const list = getFilteredLibraryItems();
      container.className = "watchlist-grid";
      container.innerHTML = `<h1>Watching <span class="row-count">${list.length}</span></h1>
        <div class="poster-row">${list.map(rowCardHtml).join("")}</div>`;
      return;
    }
    if (state.tab === "watchlist" && getHomeBaseItems(state.tab).length) {
      const list = getFilteredLibraryItems();
      container.className = "watchlist-grid";
      container.innerHTML = `<h1>Watchlist <span class="row-count">${list.length}</span></h1>
        ${watchlistSpotlight(list)}
        <div class="poster-row">${list.map(rowCardHtml).join("")}</div>`;
      return;
    }
    renderHome(container);
    return;
  }
  const list = getFilteredLibraryItems();
  if (list.length === 0) {
    container.className = "";
    container.innerHTML = `
      <div class="empty-state">
        <h3>No matching titles</h3>
        <p>Try a different search or clear the filters.</p>
        <button class="btn btn-primary" data-reset-filters>Clear filters</button>
      </div>
    `;
    return;
  }
  container.className = "poster-row";
  container.innerHTML = list.map(rowCardHtml).join("");
}
