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

function isMarvelTelevisionRoute() {
  return /^\/franchises\/(?:marvel-television|dc)\/?$/.test(window.location.pathname);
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
  if (isMarvelTelevisionRoute()) {
    state.marvelTvOpen = true;
    switchTabImpl("franchises", { updateRoute: false });
    renderLibrary();
    window.scrollTo(0, 0);
    return;
  }
  state.marvelTvOpen = false;
  const exploreItem = getExploreRouteItemFromHistory();
  if (exploreItem) {
    openExploreTitlePage(exploreItem, { fromRoute: true });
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
  if (updateRoute) {
    const targetPath = TAB_ROUTES[tab] || "/movies";
    const fromNestedPage = getDetailRouteId() || getPersonRouteId() || window.location.pathname.startsWith("/explore/") || isMarvelTelevisionRoute();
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
      b.scrollIntoView({ block: "nearest", inline: "nearest" });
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
      movie: "Search your movies...",
      show: "Search your shows...",
      anime_show: "Search your anime...",
      anime_movie: "Search your anime films...",
      watching: "Search what you're watching...",
      watchlist: "Search your watchlist...",
    };
    const libSearch = $("#library-search-input");
    const clearLibSearch = $("#btn-clear-library-search");
    if (libSearch) {
      libSearch.value = state.tabQueries[tab] || "";
      libSearch.placeholder = tabPlaceholders[tab] || "Search this tab...";
      if (clearLibSearch) clearLibSearch.hidden = !libSearch.value.trim();
    }
    state.genreFilter = "all";
    state.verdictFilter = "all";
    state.statusFilter = "not_watchlist";
    state.rowFilter = null;
    state.providerFilter = "all";
    state.homeView = true;
    state.sectionOnly = false;
    if ($("#genre-filter")) $("#genre-filter").value = "all";
    if ($("#verdict-filter")) $("#verdict-filter").value = "all";
    $("#status-filter-group").classList.add("hidden");
    $("#status-filter-group").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.status === "not_watchlist"));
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
