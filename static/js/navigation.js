function updateLibraryIntro(tab) {
  const copy = {
    movie: "Movies",
    show: "Shows",
    anime_show: "Anime",
    anime_movie: "Anime",
    watching: "Watching",
    watchlist: "Watchlist",
    franchises: "Franchises",
  };
  document.title = `${copy[tab] || "Movies"} | MovieList`;
}

function getDetailRouteId() {
  const match = window.location.pathname.match(/^\/title\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function getPersonRouteId() {
  const match = window.location.pathname.match(/^\/person\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function getExploreRouteItemFromHistory() {
  const match = window.location.pathname.match(/^\/explore\/(tmdb_movie|tmdb_tv|jikan)\/(\d+)\/?$/);
  if (!match) return null;
  const savedItem = history.state?.previewItem;
  if (history.state?.movieListExploreTitle && savedItem?.external_source === match[1] && String(savedItem.external_id) === match[2]) {
    return savedItem;
  }
  const query = new URLSearchParams(window.location.search);
  const title = query.get("title") || "";
  const category = query.get("category") || "";
  const categoryMatches = match[1] === "tmdb_movie" ? category === "movie" : match[1] === "tmdb_tv" ? category === "show" : ["anime_show", "anime_movie"].includes(category);
  if (!title || !categoryMatches) return null;
  return {
    external_source: match[1],
    external_id: match[2],
    title,
    category,
    year: Number(query.get("year")) || null,
    poster_url: query.get("poster") || null,
    overview: query.get("overview") || "",
    genres: query.getAll("genre"),
    total_episodes: Number(query.get("episodes")) || 1,
    total_seasons: Number(query.get("seasons")) || 1,
    already_in_library: null,
  };
}

async function openExploreTitleFromId(source, id) {
  switchTabImpl("search", { updateRoute: false });
  const request = ++state.previewRequestId;
  const path = location.pathname;
  ["#search-view", "#library-view", "#person-page"].forEach(selector => $(selector).classList.add("hidden"));
  $("#detail-page").classList.remove("hidden");
  state.page = "explore-detail";
  $("#detail-page-body").innerHTML = '<div class="detail-not-found"><p role="status">Loading title…</p></div>';
  try {
    const item = await api("/api/explore/title?" + new URLSearchParams({ source, id }));
    if (request !== state.previewRequestId || location.pathname !== path) return;
    if (item.already_in_library?.id) {
      const itemId = Number(item.already_in_library.id);
      history.replaceState({ returnTab: "search" }, "", "/title/" + itemId);
      state.detailReturnTab = "search";
      openDetailPage(itemId, { fromRoute: true });
    } else {
      openExploreTitlePage(item, { fromRoute: true });
    }
  } catch (error) {
    if (request !== state.previewRequestId || location.pathname !== path) return;
    $("#detail-page-body").innerHTML = '<div class="detail-not-found"><h1>Could not open title</h1><p>' + esc(error.message) +
      '</p><div class="button-row"><button type="button" class="btn" id="retry-catalog-title">Try again</button> <a class="btn" href="/explore">Back to Explore</a></div></div>';
    $("#retry-catalog-title").onclick = () => openExploreTitleFromId(source, id);
  }
}

function closeDetailPage() {
  if (state.page !== "detail") return;
  const tab = state.detailReturnTab || state.tab;
  if (history.state?.movieListDetail && getDetailRouteId()) {
    state.tab = tab;
    localStorage.setItem("ml_tab", tab);
    history.back();
    return;
  }
  if (getDetailRouteId()) history.replaceState({ movieListTab: tab }, "", TAB_ROUTES[tab] || "/movies");
  switchTabImpl(tab, { updateRoute: false });
}

function closePersonPage() {
  if (state.page !== "person") return;
  if (history.state?.movieListPerson && getPersonRouteId()) {
    history.back();
    return;
  }
  if (state.personReturnDetailId) {
    openDetailPage(state.personReturnDetailId);
    return;
  }
  history.replaceState({ movieListTab: state.tab }, "", TAB_ROUTES[state.tab] || "/movies");
  switchTabImpl(state.tab, { updateRoute: false });
}

function openDetailPage(id, { fromRoute = false } = {}) {
  const itemId = Number(id);
  state.searchRequestId++;
  state.searchController?.abort();
  state.searchController = null;
  state.loadMoreController?.abort();
  state.loadMoreController = null;
  document.body.classList.add("detail-route");
  if (!fromRoute && getDetailRouteId() !== itemId) {
    state.detailReturnTab = state.tab;
    history.pushState({ movieListDetail: true, detailId: itemId, returnTab: state.tab }, "", `/title/${itemId}`);
  }
  state.page = "detail";
  state.detailId = itemId;
  state.personId = null;
  ["#search-view", "#library-view", "#person-page"].forEach((selector) => {
    const el = $(selector);
    if (el) el.classList.add("hidden");
  });
  $("#detail-page").classList.remove("hidden");
  renderDetailPage(itemId);
  window.scrollTo(0, 0);
}

function openPersonPage(personId, { fromRoute = false } = {}) {
  const pid = Number(personId);
  if (!pid) return;
  document.body.classList.add("detail-route");
  if (!fromRoute && getPersonRouteId() !== pid) {
    state.personReturnDetailId = state.detailId;
    history.pushState(
      { movieListPerson: true, personId: pid, returnDetailId: state.detailId, returnTab: state.detailReturnTab || state.tab },
      "",
      `/person/${pid}`
    );
  }
  state.page = "person";
  state.personId = pid;
  ["#search-view", "#library-view", "#detail-page"].forEach((selector) => {
    const el = $(selector);
    if (el) el.classList.add("hidden");
  });
  $("#person-page").classList.remove("hidden");
  renderPersonPage(pid);
  window.scrollTo(0, 0);
}

function syncPageFromLocation() {
  closeBrowseFilters();
  if (tabFromLocation() === "franchises") {
    if (location.pathname.startsWith("/franchises/") && location.pathname !== "/franchises/" && !franchiseFromPath()) {
      history.replaceState({ movieListTab: "franchises" }, "", "/franchises");
    }
    switchTabImpl("franchises", { updateRoute: false });
    return;
  }
  const exploreItem = getExploreRouteItemFromHistory();
  if (exploreItem) {
    openExploreTitlePage(exploreItem, { fromRoute: true });
    return;
  }
  const catalogRoute = location.pathname.match(/^\/explore\/(tmdb_movie|tmdb_tv|jikan)\/(\d+)\/?$/);
  if (catalogRoute) {
    openExploreTitleFromId(catalogRoute[1], catalogRoute[2]);
    return;
  }
  const personId = getPersonRouteId();
  if (personId) {
    state.personReturnDetailId = history.state?.returnDetailId || null;
    if (history.state?.returnTab) state.detailReturnTab = history.state.returnTab;
    openPersonPage(personId, { fromRoute: true });
    return;
  }
  const itemId = getDetailRouteId();
  if (itemId) {
    state.detailReturnTab = history.state?.returnTab || state.detailReturnTab || state.tab;
    openDetailPage(itemId, { fromRoute: true });
    return;
  }
  const tab = tabFromLocation() || history.state?.movieListTab || state.tab;
  switchTabImpl(tab, { updateRoute: false });
}

function switchTabImpl(tab, { updateRoute = true } = {}) {
  closeBrowseFilters();
  if (updateRoute) {
    const targetPath = TAB_ROUTES[tab] || "/movies";
    const fromNestedPage = getDetailRouteId() || getPersonRouteId() || window.location.pathname.startsWith("/explore/") || Boolean(franchiseFromPath());
    if (window.location.pathname !== targetPath) {
      const method = fromNestedPage ? "replaceState" : "pushState";
      history[method]({ movieListTab: tab }, "", targetPath);
    }
  }
  state.previewRequestId++;
  state.previewItem = null;
  state.previewVerdict = null;
  state.page = tab === "search" ? "search" : "library";
  state.detailId = null;
  state.personId = null;
  document.body.classList.remove("detail-route");
  state.tab = tab;
  localStorage.setItem("ml_tab", tab);

  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
    if (b.dataset.tab === tab) {
      b.setAttribute("aria-current", "page");
      const nav = b.parentElement;
      const tabBounds = b.getBoundingClientRect();
      const navBounds = nav.getBoundingClientRect();
      if (tabBounds.left < navBounds.left) nav.scrollLeft += tabBounds.left - navBounds.left;
      else if (tabBounds.right > navBounds.right) nav.scrollLeft += tabBounds.right - navBounds.right;
    } else b.removeAttribute("aria-current");
  });
  updateTabIndicator();

  const isSearch = tab === "search";
  if (isSearch) document.title = "Explore | MovieList";
  $("#detail-page").classList.add("hidden");
  $("#person-page").classList.add("hidden");
  $("#search-view").classList.toggle("hidden", !isSearch);
  $("#library-view").classList.toggle("hidden", isSearch);
  if (!isSearch) {
    state.searchRequestId++;
    state.searchController?.abort();
    state.searchController = null;
    state.loadMoreController?.abort();
    state.loadMoreController = null;
  }

  if (isSearch) {
    renderContinueWatching();
    renderLocalSearch();
    updateSearchControls();
    if ($("#global-search-input").value.trim()) {
      runOnlineSearch();
    } else {
      loadTrending();
    }
    setTimeout(() => {
      if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) $("#global-search-input").focus();
    }, 40);
  } else {
    updateLibraryIntro(tab);
    const tabPlaceholders = {
      movie: "Movie title or genre",
      show: "Show title or genre",
      anime_show: "Anime title or genre",
      anime_movie: "Anime film or genre",
      watching: "Title or genre",
      watchlist: "Title or genre",
    };
    const libSearch = $("#library-search-input");
    const clearLibSearch = $("#btn-clear-library-search");
    if (libSearch) {
      libSearch.value = state.tabQueries[tab] || "";
      libSearch.placeholder = tabPlaceholders[tab] || "Title or genre";
      if (clearLibSearch) clearLibSearch.hidden = !libSearch.value.trim();
    }
    state.genreFilter = "all";
    state.verdictFilter = "all";
    state.libraryType = "all";
    state.rowFilter = null;
    state.providerFilter = "all";
    state.homeView = true;
    if ($("#genre-filter")) setCompactSelectValue($("#genre-filter"), "all");
    if ($("#verdict-filter")) setCompactSelectValue($("#verdict-filter"), "all");
    setCompactSelectValue($("#library-type"), "all");
    $("#btn-pick-random").classList.toggle("hidden", tab !== "watchlist");
    renderLibrary();
  }
}

function switchTab(tab, options) {
  const opts = options || {};
  const previousTab = state.tab;
  const run = () => {
    const result = switchTabImpl(tab, opts);
    requestAnimationFrame(() => {
      const activeView = tab === "search" ? $("#search-view") : $("#library-view");
      if (!activeView) return;
      activeView.classList.remove("tab-view-enter");
      const tabOrder = ["movie", "show", "anime_show", "watching", "watchlist", "franchises", "search"];
      const oldIndex = tabOrder.indexOf(previousTab);
      const newIndex = tabOrder.indexOf(tab);
      activeView.style.setProperty("--tab-slide-x", newIndex >= oldIndex ? "22px" : "-22px");
      void activeView.offsetWidth;
      activeView.classList.add("tab-view-enter");
      setTimeout(() => {
        activeView.classList.remove("tab-view-enter");
        activeView.style.removeProperty("--tab-slide-x");
      }, 360);
    });
    return result;
  };
  if (typeof document.startViewTransition === "function") {
    try { return document.startViewTransition(run); } catch (e) { return run(); }
  }
  return run();
}
