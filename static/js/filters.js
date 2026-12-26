function resetLibraryFilters({ clearSearch = true } = {}) {
  state.rowFilter = null;
  state.providerFilter = "all";
  state.verdictFilter = "all";
  state.genreFilter = "all";
  state.libraryType = "all";
  setCompactSelectValue($("#library-type"), "all");
  if ($("#genre-filter")) setCompactSelectValue($("#genre-filter"), "all");
  if ($("#verdict-filter")) setCompactSelectValue($("#verdict-filter"), "all");
  if (clearSearch) {
    state.tabQueries[state.tab] = "";
    $("#library-search-input").value = "";
    $("#btn-clear-library-search").hidden = true;
  }
  state.homeView = true;
}

function renderLibrary() {
  const container = $("#library-container");
  const controls = $("#controls-bar");
  const heading = $("#collection-heading");
  const count = $("#collection-count");
  const feature = $("#collection-feature");
  heading.hidden = state.tab === "franchises";
  feature.innerHTML = "";
  if (state.tab === "franchises") {
    controls?.classList.add("hidden");
    renderFranchises(container);
    return;
  }
  $("#collection-title").textContent = document.querySelector(`.tab-btn[data-tab="${state.tab}"]`)?.textContent || "Library";
  if (!state.libraryLoaded) {
    count.textContent = "";
    controls.classList.add("hidden");
    container.className = "library-loading";
    container.innerHTML = '<p role="status">Loading your collection…</p>';
    return;
  }
  const tabQ = (state.tabQueries[state.tab] || "").trim();
  const defaultFilters = state.verdictFilter === "all" && state.genreFilter === "all" && state.providerFilter === "all" && state.libraryType === "all" && !state.rowFilter;
  const rowsMode = state.homeView && !tabQ && defaultFilters;
  const items = getFilteredLibraryItems();
  const filtered = Boolean(tabQ) || !defaultFilters;
  const countLabel = filtered
    ? items.length === 1 ? "match" : "matches"
    : items.length === 1 ? "title" : "titles";
  const countText = `${items.length} ${countLabel}`;
  if (count.textContent !== countText) count.textContent = countText;
  updateGenreOptions();
  controls.classList.remove("hidden");
  const queue = ["watching", "watchlist"].includes(state.tab);
  $("#library-type-field").hidden = !queue && !["anime_show", "anime_movie"].includes(state.tab);
  $("#library-type option[value=movie]").hidden = $("#library-type option[value=show]").hidden = !queue;
  const filters = [state.verdictFilter, state.genreFilter, state.libraryType].filter(value => value !== "all").length;
  $("#btn-library-filters").textContent = filters ? "Filters (" + filters + ")" : "Filters";
  $("#btn-reset-library-filters").disabled = defaultFilters;
  syncStickyHeights();
  if (rowsMode) {
    if (state.tab === "watching") {
      const playable = sortByRecent(items).filter(hasPlaybackCatalog);
      const next = playable.find(entry => entry.playback_time > 5) || playable[0];
      if (next) {
        feature.innerHTML = renderCollectionFeature(next);
        renderHome(container, items.filter(entry => entry.id !== next.id));
        if (items.length === 1) { container.className = ""; container.innerHTML = ""; }
        return;
      }
    }
    renderHome(container, items);
    return;
  }
  if (items.length === 0) {
    container.className = "";
    container.innerHTML = `
      <div class="empty-state">
        <h2>No matching titles</h2>
        <p>Try a different search or clear the filters.</p>
        <button class="btn btn-primary" data-reset-filters>Clear filters</button>
      </div>
    `;
    return;
  }
  container.className = "poster-row";
  container.innerHTML = items.map(rowCardHtml).join("");
}
