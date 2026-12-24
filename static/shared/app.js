const VALID_TABS = new Set(["movie", "show", "anime_show", "anime_movie", "watchlist", "franchises", "search"]);
const VALID_VIEWS = new Set(["grid", "list"]);
const VALID_SORTS = new Set(["updated", "verdict", "year", "title"]);
const TAB_ROUTES = { movie: "/movies", show: "/shows", anime_show: "/anime", anime_movie: "/anime", watchlist: "/watchlist", franchises: "/franchises", search: "/explore" };

function tabFromLocation() {
  const path = window.location.pathname.replace(/\/$/, "") || "/";
  if (path === "/shows") return "show";
  if (path === "/anime") return "anime_show";
  if (path === "/watchlist") return "watchlist";
  if (path === "/franchises" || path === "/franchises/marvel-television") return "franchises";
  if (path === "/explore") return "search";
  if (path === "/movies" || path === "/") return "movie";
  return null;
}

const state = {
  tab: tabFromLocation() || (VALID_TABS.has(localStorage.getItem("ml_tab")) ? localStorage.getItem("ml_tab") : "movie"),
  view: VALID_VIEWS.has(localStorage.getItem("ml_view")) ? localStorage.getItem("ml_view") : "grid",
  page: "library",
  detailId: null,
  personId: null,
  detailReturnTab: null,
  personReturnDetailId: null,
  sort: VALID_SORTS.has(localStorage.getItem("ml_sort")) ? localStorage.getItem("ml_sort") : "updated",
  statusFilter: "not_watchlist",
  verdictFilter: "all",
  genreFilter: "all",
  items: [],
  libraryLoaded: false,
  stats: null,
  onlineResults: [],
  onlineMeta: new Map(),
  onlineMetaLoading: new Set(),
  exploreCountry: "all",
  exploreLanguage: "all",
  exploreYear: "all",
  exploreSort: "popular",
  onlinePage: 0,
  onlineHasMore: false,
  onlineLoadingMore: false,
  onlineMoreError: false,
  hasTmdbKey: true,
  searchRequestId: 0,
  searchType: "all",
  tabQueries: { movie: "", show: "", anime_show: "", anime_movie: "", watchlist: "", franchises: "" },
  trendingCache: {},
  searchCache: new Map(),
  extrasCache: new Map(),
  detailSeasonCache: new Map(),
  personCache: new Map(),
  searchController: null,
  loadMoreController: null,
  addingResults: new Set(),
  lockedScrollY: null,
  lockedBodyStyles: null,
  previewItem: null,
  previewVerdict: null,
  previewRequestId: 0,
  previewTrigger: null,
  homeView: true,
  sectionOnly: false,
  rowFilter: null,
  providerFilter: "all",
  providerMap: new Map(),
  providerLoading: new Set(),
  marvelTvOpen: /^\/franchises\/marvel-television\/?$/.test(window.location.pathname),
};

const CATEGORY_LABELS = {
  movie: "Movie",
  show: "Show",
  anime_show: "Anime Show",
  anime_movie: "Anime Movie",
};

const VERDICT_LABELS = {
  perfection: "Perfection",
  go_for_it: "Go For It",
  timepass: "Timepass",
  skip_it: "Skip It",
};

const VERDICT_FILL = {
  skip_it: 25,
  timepass: 50,
  go_for_it: 75,
  perfection: 100,
};
const METER_TIERS = ["skip_it", "timepass", "go_for_it", "perfection"];

function meterArcMarkup(counts) {
  const total = METER_TIERS.reduce((sum, key) => sum + (counts[key] || 0), 0);
  if (!total) return "";
  const gap = 1.8;
  let cursor = 0;
  const segs = [];
  for (const key of METER_TIERS) {
    const share = ((counts[key] || 0) / total) * 100;
    if (share <= 0) continue;
    const len = Math.max(0.5, share - gap);
    segs.push(`<path class="meter-seg seg-${key}" d="M 30 128 A 100 100 0 0 1 230 128" pathLength="100" stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${(-(cursor + gap / 2)).toFixed(2)}"></path>`);
    cursor += share;
  }
  return segs.join("");
}

function meterPanelMarkup({ panelId, verdict }) {
  const counts = verdict ? { [verdict]: 1 } : {};
  return `
      <section class="meter-panel" id="${panelId}" data-verdict="${verdict || ""}" data-preview="${verdict || ""}" aria-label="Your personal MovieList meter">
        <div class="meter-head">
          <h2 class="meter-title">MovieList Meter</h2>
        </div>
        <div class="meter-stage">
          <div class="meter-gauge" role="img" aria-label="${verdict ? `Your verdict: ${VERDICT_LABELS[verdict]}, 1 vote` : "No verdict yet"}">
            <svg viewBox="0 0 260 150" aria-hidden="true">
              <path class="meter-track" d="M 30 128 A 100 100 0 0 1 230 128" pathLength="100"></path>
              <g data-meter-arc>${meterArcMarkup(counts)}</g>
            </svg>
            <div class="meter-readout">
              <strong data-meter-label>${verdict ? "100%" : "0%"}</strong>
              <span data-meter-pct>${verdict ? "1/1 Vote" : "No votes"}</span>
            </div>
          </div>
        </div>
        <div class="meter-legend" role="group" aria-label="Choose your verdict">
          ${METER_TIERS.map((key) => `
            <button type="button" class="meter-verdict tier-${key}${verdict === key ? " active" : ""}" data-verdict="${key}" aria-pressed="${verdict === key}">
              <i class="meter-dot" aria-hidden="true"></i>
              <span class="meter-verdict-label">${VERDICT_LABELS[key]}</span>
              <b class="meter-verdict-pct" data-verdict-pct="${key}">${verdict === key ? "100%" : "0%"}</b>
            </button>
          `).join("")}
        </div>
      </section>`;
}

function bindMeterPanel(panel, { getVerdict, onSelect }) {
  if (!panel) return null;
  const pctEl = panel.querySelector("[data-meter-pct]");
  const labelEl = panel.querySelector("[data-meter-label]");
  const arcEl = panel.querySelector("[data-meter-arc]");
  const gaugeEl = panel.querySelector(".meter-gauge");
  const buttons = [...panel.querySelectorAll(".meter-verdict")];
  const pctNodes = [...panel.querySelectorAll("[data-verdict-pct]")];
  const show = (verdict, preview = false) => {
    const has = Boolean(verdict);
    panel.dataset.preview = verdict || "";
    if (arcEl) arcEl.innerHTML = meterArcMarkup(has ? { [verdict]: 1 } : {});
    labelEl.textContent = has ? "100%" : "0%";
    pctEl.textContent = has ? "1/1 Vote" : "No votes";
    pctNodes.forEach((el) => {
      el.textContent = el.dataset.verdictPct === verdict ? "100%" : "0%";
    });
    gaugeEl.setAttribute("aria-label", has ? `${preview ? "Preview: " : "Your verdict: "}${VERDICT_LABELS[verdict]}, 1 vote` : "No verdict yet");
  };
  const refresh = () => {
    const current = getVerdict();
    panel.dataset.verdict = current || "";
    buttons.forEach((btn) => {
      const active = btn.dataset.verdict === current;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    show(current);
  };
  buttons.forEach((btn) => {
    const preview = () => show(btn.dataset.verdict, true);
    const restore = () => show(getVerdict());
    btn.addEventListener("mouseenter", preview);
    btn.addEventListener("mouseleave", restore);
    btn.addEventListener("focus", preview);
    btn.addEventListener("blur", restore);
    btn.addEventListener("click", () => {
      onSelect(btn.dataset.verdict);
      if (btn.isConnected) refresh();
    });
  });
  refresh();
  return { refresh };
}

const $ = (sel) => document.querySelector(sel);
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const EMPTY_SEARCH_CACHE_TTL_MS = 45 * 1000;

function lockPageScroll() {
  if (state.lockedScrollY === null) {
    state.lockedScrollY = window.scrollY || window.pageYOffset || 0;
    const body = document.body;
    state.lockedBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${state.lockedScrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
  }
  document.documentElement.classList.add("modal-open");
  document.body.classList.add("modal-open");
}

function unlockPageScroll() {
  if (document.querySelector(".modal-backdrop:not(.hidden)")) return;
  document.documentElement.classList.remove("modal-open");
  document.body.classList.remove("modal-open");
  if (state.lockedScrollY !== null) {
    const restoreY = state.lockedScrollY;
    const oldStyles = state.lockedBodyStyles || {};
    for (const [property, value] of Object.entries(oldStyles)) {
      document.body.style[property] = value;
    }
    state.lockedScrollY = null;
    state.lockedBodyStyles = null;
    window.scrollTo(0, restoreY);
  }
}

function preventBackgroundModalScroll(event) {
  const backdrop = event.target.closest?.(".modal-backdrop:not(.hidden)");
  if (!backdrop) return;
  const card = event.target.closest?.(".modal-card, .modal-drawer");
  if (!card) event.preventDefault();
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeExternalHref(value) {
  try {
    const href = String(value || "").trim();
    if (!href) return "";
    const url = new URL(href, window.location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      message = body.error || body.message || message;
    } catch {
      const text = await res.text().catch(() => "");
      if (text) message = text;
    }
    throw new Error(message);
  }
  if (res.status === 204) return null;
  return res.json();
}

function showToast(message, undoFn = null) {
  const container = $("#toast-container");
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span>${esc(message)}</span>`;
  if (undoFn) {
    const btn = document.createElement("button");
    btn.className = "btn btn-sm btn-accent";
    btn.textContent = "Undo";
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await undoFn();
        el.remove();
      } catch (err) {
        showToast(`Could not undo: ${err.message}`);
        btn.disabled = false;
      }
    };
    el.appendChild(btn);
  }
  container.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function renderLoadError(message) {
  const detail = state.page === "detail" || state.page === "explore-detail";
  const title = detail ? "Could not load this title" : "Could not load your library";
  const errorHtml = `<div class="${detail ? "detail-not-found" : "search-empty-state"}"><strong>${title}</strong><span>${esc(message)}</span><button class="btn btn-primary" id="btn-retry-load">Try again</button></div>`;
  if (detail) {
    $("#detail-page-body").innerHTML = errorHtml;
  } else if (state.tab === "search") {
    $("#online-search-results").innerHTML = errorHtml;
  } else {
    $("#library-container").className = "";
    $("#library-container").innerHTML = `<div class="empty-state"><h3>${title}</h3><p>${esc(message)}</p><button class="btn btn-primary" id="btn-retry-load">Try again</button></div>`;
  }
  $("#btn-retry-load").onclick = async () => {
    await loadAll();
    if (state.page === "search" && state.tab === "search") {
      if ($("#global-search-input").value.trim()) runOnlineSearch();
      else loadTrending();
    }
  };
}

async function loadAll() {
  try {
    const data = await api("/api/bootstrap");
    state.items = data.items;
    state.stats = data.stats;
    state.libraryLoaded = true;
    renderCounts();
    renderStats();
    renderContinueWatching();
    const routeId = getDetailRouteId();
    const exploreItem = getExploreRoute();
    if (exploreItem && state.page !== "explore-detail") {
      openExploreTitlePage(exploreItem, { fromRoute: true });
    } else if (state.page === "explore-detail" && state.previewItem) {
      // Keep the Explore title page open while library counters refresh.
    } else if (routeId) {
      state.page = "detail";
      state.detailId = routeId;
      renderDetailPage(routeId);
    } else if (state.page === "detail") {
      renderDetailPage(state.detailId);
    } else if (state.page === "person") {
      // Keep the active person page rendered; counts/stats are already updated.
    } else if (state.tab === "search") {
      renderLocalSearch();
    } else {
      renderLibrary();
    }
  } catch (err) {
    console.error(err);
    renderLoadError(err.message);
    showToast(`Could not load your library: ${err.message}`);
  }
}

function renderCounts() {}

function updateTabIndicator() {}

function verdictStatsMarkup() {
  const counts = { skip_it: 0, timepass: 0, go_for_it: 0, perfection: 0 };
  let rated = 0;
  for (const item of state.items) {
    if (item.verdict && counts[item.verdict] !== undefined) {
      counts[item.verdict]++;
      rated++;
    }
  }
  const maxCount = Math.max(...METER_TIERS.map((key) => counts[key]));
  const topKey = rated && maxCount > 0
    ? [...METER_TIERS].reverse().find((key) => counts[key] === maxCount)
    : null;
  const topPct = rated ? Math.round((maxCount / rated) * 100) : 0;
  const votesLabel = rated ? `${maxCount}/${rated} Vote${rated === 1 ? "" : "s"}` : "No votes";
  const legend = METER_TIERS.map((key) => {
    const pct = rated ? Math.round((counts[key] / rated) * 100) : 0;
    return `<span class="meter-verdict tier-${key} stats-legend-item"><i class="meter-dot" aria-hidden="true"></i><span class="meter-verdict-label">${VERDICT_LABELS[key]}</span><b class="meter-verdict-pct">${pct}%</b></span>`;
  }).join("");
  const st = state.stats || {};
  const facts = [
    ["Titles", state.items.length],
    ["Movies", st.movies_count ?? 0],
    ["Shows", st.shows_count ?? 0],
    ["Anime", (st.anime_shows_count || 0) + (st.anime_movies_count || 0)],
    ["Episodes", st.total_episodes_watched ?? 0],
    ["Hours", `${st.estimated_hours ?? 0}h`],
  ].map(([label, value]) => `<div class="detail-info-item"><span class="detail-info-label">${esc(label)}</span><strong class="detail-info-value">${esc(String(value))}</strong></div>`).join("");
  return `<div class="meter-panel stats-panel" data-preview="${topKey || ""}">
    <div class="meter-head"><h3 class="meter-title">MovieList Meter</h3></div>
    <div class="meter-stage"><div class="meter-gauge" role="img" aria-label="Your verdict distribution across ${rated} rated titles">
      <svg viewBox="0 0 260 150" aria-hidden="true"><path class="meter-track" d="M 30 128 A 100 100 0 0 1 230 128" pathLength="100"></path><g>${meterArcMarkup(counts)}</g></svg>
      <div class="meter-readout"><strong>${rated ? `${topPct}%` : "0%"}</strong><span>${votesLabel}</span></div>
    </div></div>
    <div class="meter-legend stats-legend">${legend}</div>
    <div class="detail-info-grid stats-facts">${facts}</div>
  </div>`;
}

function renderStats() {
  const panel = $("#settings-stats");
  if (!panel) return;
  panel.innerHTML = verdictStatsMarkup();
}

function getWatchedEps(item) {
  if (item.seasons_data && item.seasons_data.length > 0) {
    return item.seasons_data.reduce((sum, s) => sum + s.watched_episodes, 0);
  }
  return item.current_episode || 0;
}

function getTotalEps(item) {
  if (item.seasons_data && item.seasons_data.length > 0) {
    return Math.max(1, item.seasons_data.reduce((sum, s) => sum + s.total_episodes, 0));
  }
  return Math.max(1, item.total_episodes || 1);
}

function renderContinueWatching() {
  if (state.page === "library" && state.tab !== "search" && state.libraryLoaded && state.homeView) renderLibrary();
}

function updateLibraryIntro(tab) {
  const copy = {
    movie: "Movies",
    show: "Shows",
    anime_show: "Anime",
    anime_movie: "Anime",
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
  return /^\/franchises\/marvel-television\/?$/.test(window.location.pathname);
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
  });
  updateTabIndicator();

  const isSearch = tab === "search";
  if (isSearch) document.title = "Search & Add | MovieList";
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
    const isShowTab = tab === "show" || tab === "anime_show";
    $("#status-filter-group").classList.toggle("hidden", !isShowTab);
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
      const tabOrder = ["movie", "show", "anime_show", "watchlist", "franchises", "search"];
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

function tabCategoryList(tab) {
  if (tab === "anime_show") return ["anime_show", "anime_movie"];
  if (tab === "movie" || tab === "show") return [tab];
  return [];
}

function getHomeBaseItems(tab) {
  if (tab === "watchlist") return state.items.filter((i) => i.status === "plan_to_watch");
  const cats = tabCategoryList(tab);
  return state.items.filter((i) => cats.includes(i.category) && i.status !== "plan_to_watch");
}

function getTabPoolItems(tab) {
  if (tab === "watchlist") return state.items.filter((i) => i.status === "plan_to_watch");
  const cats = tabCategoryList(tab);
  return state.items.filter((i) => cats.includes(i.category));
}

function getFilteredLibraryItems() {
  const cats = tabCategoryList(state.tab);
  let list = state.items.filter((item) => {
    if (state.tab === "watchlist") {
      if (item.status !== "plan_to_watch") return false;
    } else {
      if (!cats.includes(item.category)) return false;
      if (item.status === "plan_to_watch" && state.rowFilter?.type !== "watchlist") return false;
    }
    if (state.rowFilter) {
      if (state.rowFilter.type === "watching" && item.status !== "watching") return false;
      if (state.rowFilter.type === "watchlist" && item.status !== "plan_to_watch") return false;
      if (state.rowFilter.type === "genre" && !(item.genres || []).some((g) => g.toLowerCase() === state.rowFilter.value.toLowerCase())) return false;
      if (state.rowFilter.type === "provider") {
        const p = state.providerMap.get(item.id);
        if (!p || !(p.providers || []).some((n) => n.toLowerCase() === state.rowFilter.value.toLowerCase())) return false;
      }
    }
    if (state.statusFilter !== "not_watchlist" && item.status !== state.statusFilter) return false;
    if (state.verdictFilter !== "all") {
      if (state.verdictFilter === "unrated" && item.verdict) return false;
      if (state.verdictFilter !== "unrated" && item.verdict !== state.verdictFilter) return false;
    }
    const tabQ = (state.tabQueries[state.tab] || "").trim().toLowerCase();
    if (tabQ) {
      const matchesTitle = item.title.toLowerCase().includes(tabQ);
      const matchesGenre = item.genres.some((g) => g.toLowerCase().includes(tabQ));
      if (!matchesTitle && !matchesGenre) return false;
    }
    if (state.genreFilter !== "all") {
      if (!item.genres.some((g) => g.toLowerCase() === state.genreFilter.toLowerCase())) return false;
    }
    return true;
  });

  const verdictOrder = { perfection: 1, go_for_it: 2, timepass: 3, skip_it: 4 };
  list.sort((a, b) => {
    if (state.sort === "title") return a.title.localeCompare(b.title);
    if (state.sort === "year") return (b.year || 0) - (a.year || 0);
    if (state.sort === "verdict") {
      const va = verdictOrder[a.verdict] || 9;
      const vb = verdictOrder[b.verdict] || 9;
      if (va !== vb) return va - vb;
      return b.updated_at.localeCompare(a.updated_at) || b.id - a.id;
    }
    return b.updated_at.localeCompare(a.updated_at) || b.id - a.id;
  });

  return list;
}

function updateGenreOptions() {
  const baseItems = state.items.filter((item) =>
    state.tab === "watchlist"
      ? item.status === "plan_to_watch"
      : tabCategoryList(state.tab).includes(item.category) && item.status !== "plan_to_watch"
  );
  const genres = new Set();
  for (const item of baseItems) {
    for (const g of item.genres || []) genres.add(g);
  }
  const select = $("#genre-filter");
  const current = state.genreFilter;
  select.innerHTML = `<option value="all">All Genres</option>` +
    [...genres].sort().map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join("");
  select.value = genres.has(current) ? current : "all";
}

function posterHtml(item, index = 0) {
  const fallback = `
    <div class="poster-fallback" data-open="${item.id}">
      <span class="poster-fallback-cat">${esc(CATEGORY_LABELS[item.category] || item.category)}</span>
      <span class="poster-fallback-title">${esc(item.title)}</span>
      <span class="poster-fallback-year">${item.year || ""}</span>
    </div>
  `;
  if (!item.poster_url) return fallback;
  const loadAttr = index < 4 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  return `<img class="card-poster" src="${esc(posterUrlForSize(item.poster_url))}" alt="" data-open="${item.id}" data-poster-title="${esc(item.title)}" data-poster-category="${esc(CATEGORY_LABELS[item.category] || item.category)}" data-poster-year="${item.year || ""}" ${loadAttr} decoding="async" />`;
}

function cardHtml(item, index = 0) {
  const isShow = item.category === "show" || item.category === "anime_show";
  const watched = getWatchedEps(item);
  const total = getTotalEps(item);
  const pct = Math.min(100, Math.round((watched / total) * 100));

  let cornerBadge = "";
  if (item.verdict) {
    cornerBadge = `<span class="card-corner-badge verdict-${item.verdict}"><i class="verdict-badge-dot" aria-hidden="true"></i>${VERDICT_LABELS[item.verdict]}</span>`;
  } else if (isShow && item.status === "watching") {
    cornerBadge = `<span class="card-corner-badge">S${item.current_season} &bull; ${item.current_episode}</span>`;
  }

  const metaParts = [];
  if (item.year) metaParts.push(item.year);
  if (isShow) metaParts.push(`S${item.current_season} E${item.current_episode}/${total}`);
  else if (item.genres && item.genres.length) metaParts.push(item.genres[0]);

  let actions = `<button class="scrim-btn scrim-btn-play" data-watch="${item.id}" title="Watch ${esc(item.title)}">▶ Play</button>`;
  if (item.status === "plan_to_watch") {
    actions += `<button class="scrim-btn scrim-btn-accent" data-mark-watched="${item.id}">Watched</button>`;
  } else if (isShow) {
    actions += `<button class="scrim-btn scrim-btn-accent" data-ep-plus="${item.id}">+1 Ep</button>`;
    actions += `<button class="scrim-btn" data-ep-minus="${item.id}">-1</button>`;
  }
  return `
    <article class="media-card" data-open="${item.id}" style="--card-delay:${Math.min(index, 12) * 35}ms">
      <div class="media-card-art">
        ${cornerBadge}
        ${posterHtml(item, index)}
        ${actions ? `<div class="media-card-scrim"><div class="media-card-actions">${actions}</div></div>` : ""}
        ${isShow && item.status !== "plan_to_watch" ? `<div class="card-progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
      </div>
      <div class="media-card-details">
        <div class="media-card-title">${esc(item.title)}</div>
        <div class="media-card-meta">${esc(metaParts.join(" • ") || CATEGORY_LABELS[item.category])}</div>
      </div>
    </article>
  `;
}

function listRowHtml(item) {
  const isShow = item.category === "show" || item.category === "anime_show";
  const watched = getWatchedEps(item);
  const total = getTotalEps(item);
  return `
    <div class="list-row" data-open="${item.id}">
      ${
        item.poster_url
          ? `<img class="list-thumb" src="${esc(posterUrlForSize(item.poster_url, "w185"))}" alt="" loading="lazy" decoding="async" />`
          : `<div class="list-thumb"></div>`
      }
      <div>
        <div class="list-title">${esc(item.title)}</div>
        <div class="list-sub">${esc(CATEGORY_LABELS[item.category])} ${item.year ? "• " + item.year : ""} ${isShow ? `• S${item.current_season} Ep ${item.current_episode} (${watched}/${total})` : ""}</div>
      </div>
      <div>
        ${item.verdict ? `<span class="card-corner-badge verdict-${item.verdict}" style="position:static">${VERDICT_LABELS[item.verdict]}</span>` : ""}
      </div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-sm btn-play" data-watch="${item.id}" title="Play ${esc(item.title)}">▶ Play</button>
        ${item.status === "plan_to_watch" ? `<button class="btn btn-sm btn-primary" data-mark-watched="${item.id}">Watched</button>` : ""}
        ${isShow && item.status !== "plan_to_watch" ? `<button class="btn btn-sm btn-accent" data-ep-plus="${item.id}">+1 Ep</button>` : ""}
      </div>
    </div>
  `;
}

function sortByRecent(list) {
  return [...list].sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || "") || b.id - a.id);
}

function buildHomeRows(tab) {
  const pool = getHomeBaseItems(tab);
  const rows = [];
  const recent = [...pool].sort(
    (a, b) => (b.created_at || "").localeCompare(a.created_at || "") || b.id - a.id
  );
  if (recent.length) rows.push({ key: "recent", title: "Recently Added", items: recent });
  for (const tier of [...METER_TIERS].reverse()) {
    const items = sortByRecent(pool.filter((i) => i.verdict === tier));
    if (items.length) rows.push({ key: `verdict:${tier}`, title: VERDICT_LABELS[tier], items });
  }
  const unrated = sortByRecent(pool.filter((i) => !i.verdict));
  if (unrated.length) rows.push({ key: "verdict:unrated", title: "Unrated", items: unrated });
  return rows;
}

function rowCardHtml(item, index = 0) {
  const isShow = item.category === "show" || item.category === "anime_show";
  const watching = isShow && item.status === "watching";
  const pct = Math.min(100, Math.round((getWatchedEps(item) / getTotalEps(item)) * 100));
  const label = CATEGORY_LABELS[item.category] || "Title";
  const meta = [label, item.year].filter(Boolean).join(" • ");
  const poster = item.poster_url
    ? `<img class="poster-card-img" src="${esc(posterUrlForSize(item.poster_url))}" alt="" data-poster-title="${esc(item.title)}" data-poster-category="${esc(label)}" data-poster-year="${esc(item.year || "")}" loading="${index < 4 ? "eager" : "lazy"}" decoding="async" />`
    : `<div class="poster-card-fallback"><span class="poster-fallback-cat">${esc(label)}</span><span class="poster-fallback-title">${esc(item.title)}</span><span class="poster-fallback-year">${esc(item.year || "")}</span></div>`;
  const quick = [
    `<button type="button" class="poster-menu-item" data-watch="${item.id}">▶ Watch</button>`,
  ];
  if (isShow && item.status !== "plan_to_watch") quick.push(`<button type="button" class="poster-menu-item" data-ep-plus="${item.id}">+1 Episode</button>`);
  if (item.status === "completed") quick.push(`<button type="button" class="poster-menu-item" data-mark-watched="${item.id}">↺ Unmark Watched</button>`);
  else quick.push(`<button type="button" class="poster-menu-item" data-mark-watched="${item.id}">✓ Mark Watched</button>`);
  return `
    <article class="poster-card" data-open="${item.id}">
      <div class="poster-card-art">
        ${poster}
        ${watching ? `<div class="poster-card-progress"><span style="width:${pct}%"></span></div>` : ""}
      </div>
      <button type="button" class="poster-more" data-card-menu="${item.id}" aria-label="Quick actions for ${esc(item.title)}" aria-haspopup="true">⋯</button>
      <div class="poster-card-text">
        <div class="poster-card-title">${esc(item.title)}</div>
        <div class="poster-card-meta"><span>${esc(meta)}</span>${item.verdict ? `<i class="verdict-dot verdict-${item.verdict}" title="Your verdict: ${esc(VERDICT_LABELS[item.verdict])}"></i>` : ""}</div>
      </div>
      <div class="poster-menu hidden" role="menu">${quick.join("")}</div>
    </article>`;
}

const providerFetchQueue = [];
let providerFetchActive = 0;
let homeRefreshTimer = null;

function scheduleHomeRefresh() {
  clearTimeout(homeRefreshTimer);
  homeRefreshTimer = setTimeout(() => {
    if (state.page === "library" && state.homeView && state.tab !== "search" && state.libraryLoaded) renderLibrary();
  }, 140);
}

function pumpProviderQueue() {
  while (providerFetchActive < 3 && providerFetchQueue.length) {
    const item = providerFetchQueue.shift();
    providerFetchActive++;
    api(`/api/items/${item.id}/extras`)
      .then((extras) => {
        state.extrasCache.set(item.id, extras || {});
        state.providerMap.set(item.id, {
          providers: (extras?.providers || []).map((p) => p.name).filter(Boolean),
          region: extras?.provider_region || null,
        });
      })
      .catch(() => {
        state.providerMap.set(item.id, { providers: [], region: null });
      })
      .finally(() => {
        state.providerLoading.delete(item.id);
        providerFetchActive--;
        if (providerFetchQueue.length) pumpProviderQueue();
        else scheduleHomeRefresh();
      });
  }
}

function ensureProviderData(items) {
  for (const item of new Set(items)) {
    if (!item || state.providerMap.has(item.id) || state.providerLoading.has(item.id)) continue;
    const cached = state.extrasCache.get(item.id);
    if (cached) {
      state.providerMap.set(item.id, {
        providers: (cached.providers || []).map((p) => p.name).filter(Boolean),
        region: cached.provider_region || null,
      });
      continue;
    }
    state.providerLoading.add(item.id);
    providerFetchQueue.push(item);
  }
  pumpProviderQueue();
}

function renderHome(container) {
  const tab = state.tab;
  const rows = buildHomeRows(tab);
  container.className = "home-rows";
  if (!rows.length) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Nothing here yet</h3>
        <p>Search TMDB or Tenrai to add titles, or add one manually.</p>
        <button class="btn btn-primary" data-go-explore>Search &amp; Add</button>
      </div>
    `;
    return;
  }
  container.innerHTML = `<div class="home-rows-list">${rows.map((row) => `
    <section class="home-row" data-row="${esc(row.key)}">
      <div class="home-row-head">
        <h2 class="home-row-title">${esc(row.title)}</h2>
        <button type="button" class="home-row-seeall" data-seeall="${esc(row.key)}">See all</button>
      </div>
      <div class="poster-row home-verdict-row" role="list" tabindex="0" aria-label="${esc(row.title)} titles; scroll horizontally for more">${row.items.map((item, idx) => rowCardHtml(item, idx)).join("")}</div>
    </section>
  `).join("")}</div>`;
}

const MARVEL_TV_TIMELINE = [
  { era: "X-Men films and series", entries: [
    [2000, "X-Men", "Movie", "Fox X-Men universe · outside the MCU"],
    [2003, "X2", "Movie", "Fox X-Men universe · outside the MCU"],
    [2006, "X-Men: The Last Stand", "Movie", "Fox X-Men universe · outside the MCU"],
    [2009, "X-Men Origins: Wolverine", "Movie", "Fox X-Men universe · outside the MCU"],
    [2011, "X-Men: First Class", "Movie", "Fox X-Men universe · outside the MCU"],
    [2013, "The Wolverine", "Movie", "Fox X-Men universe · outside the MCU"],
    [2014, "X-Men: Days of Future Past", "Movie", "Fox X-Men universe · outside the MCU"],
    [2016, "Deadpool", "Movie", "Fox X-Men universe · outside the MCU"],
    [2016, "X-Men: Apocalypse", "Movie", "Fox X-Men universe · outside the MCU"],
    [2017, "Legion", "Live-action series", "X-Men universe · streaming series"],
    [2017, "The Gifted", "Live-action series", "X-Men universe · streaming series"],
    [2017, "Logan", "Movie", "Fox X-Men universe · outside the MCU"],
    [2018, "Deadpool 2", "Movie", "Fox X-Men universe · outside the MCU"],
    [2019, "Dark Phoenix", "Movie", "Fox X-Men universe · outside the MCU"],
    [2020, "The New Mutants", "Movie", "Fox X-Men universe · outside the MCU"],
    [2024, "X-Men ’97", "Animated series", "X-Men animated universe · Disney+"],
  ] },
  { era: "Marvel Studios films · MCU", entries: [
    [2008, "Iron Man", "Movie", "MCU · Phase One"],
    [2010, "Iron Man 2", "Movie", "MCU · Phase One"],
    [2011, "Thor", "Movie", "MCU · Phase One"],
    [2011, "Captain America: The First Avenger", "Movie", "MCU · Phase One"],
    [2012, "The Avengers", "Movie", "MCU · Phase One"],
    [2013, "Iron Man 3", "Movie", "MCU · Phase Two"],
    [2013, "Thor: The Dark World", "Movie", "MCU · Phase Two"],
    [2014, "Captain America: The Winter Soldier", "Movie", "MCU · Phase Two"],
    [2014, "Guardians of the Galaxy", "Movie", "MCU · Phase Two"],
    [2015, "Avengers: Age of Ultron", "Movie", "MCU · Phase Two"],
    [2015, "Ant-Man", "Movie", "MCU · Phase Two"],
    [2016, "Captain America: Civil War", "Movie", "MCU · Phase Three"],
    [2016, "Doctor Strange", "Movie", "MCU · Phase Three"],
    [2017, "Guardians of the Galaxy Vol. 2", "Movie", "MCU · Phase Three"],
    [2017, "Spider-Man: Homecoming", "Movie", "MCU · Phase Three"],
    [2017, "Thor: Ragnarok", "Movie", "MCU · Phase Three"],
    [2018, "Black Panther", "Movie", "MCU · Phase Three"],
    [2018, "Avengers: Infinity War", "Movie", "MCU · Phase Three"],
    [2018, "Ant-Man and the Wasp", "Movie", "MCU · Phase Three"],
    [2019, "Captain Marvel", "Movie", "MCU · Phase Three"],
    [2019, "Avengers: Endgame", "Movie", "MCU · Phase Three"],
    [2019, "Spider-Man: Far From Home", "Movie", "MCU · Phase Three"],
    [2021, "Black Widow", "Movie", "MCU · Phase Four"],
    [2021, "Shang-Chi and the Legend of the Ten Rings", "Movie", "MCU · Phase Four"],
    [2021, "Eternals", "Movie", "MCU · Phase Four"],
    [2021, "Spider-Man: No Way Home", "Movie", "MCU · Phase Four"],
    [2022, "Doctor Strange in the Multiverse of Madness", "Movie", "MCU · Phase Four"],
    [2022, "Thor: Love and Thunder", "Movie", "MCU · Phase Four"],
    [2022, "Black Panther: Wakanda Forever", "Movie", "MCU · Phase Four"],
    [2023, "Ant-Man and the Wasp: Quantumania", "Movie", "MCU · Phase Five"],
    [2023, "Guardians of the Galaxy Vol. 3", "Movie", "MCU · Phase Five"],
    [2023, "The Marvels", "Movie", "MCU · Phase Five"],
    [2024, "Deadpool & Wolverine", "Movie", "MCU multiverse crossover"],
    [2025, "Captain America: Brave New World", "Movie", "MCU · Phase Five"],
    [2025, "Thunderbolts*", "Movie", "MCU · Phase Five"],
    [2025, "The Fantastic Four: First Steps", "Movie", "MCU · Phase Six"],
    [2026, "Spider-Man: Brand New Day", "Movie", "MCU · Phase Six"],
    [2026, "Avengers: Doomsday", "Movie", "MCU · Phase Six"],
  ] },
  { era: "Marvel streaming and Netflix series", entries: [
    [2013, "Agents of S.H.I.E.L.D.", "Live-action series", "MCU-connected · streaming series"],
    [2015, "Agent Carter", "Live-action series", "MCU-connected · streaming series"],
    [2015, "Daredevil", "Live-action series", "Marvel Netflix · MCU-connected"],
    [2015, "Jessica Jones", "Live-action series", "Marvel Netflix · MCU-connected"],
    [2016, "Luke Cage", "Live-action series", "Marvel Netflix · MCU-connected"],
    [2016, "Agents of S.H.I.E.L.D.: Slingshot", "Digital mini-series", "MCU-connected · web series"],
    [2017, "Iron Fist", "Live-action series", "Marvel Netflix · MCU-connected"],
    [2017, "The Defenders", "Live-action mini-series", "Marvel Netflix · MCU-connected"],
    [2017, "The Punisher", "Live-action series", "Marvel Netflix · MCU-connected"],
    [2017, "Runaways", "Live-action series", "Marvel streaming series"],
    [2018, "Cloak & Dagger", "Live-action series", "Marvel streaming series"],
  ] },
  { era: "Disney+ and current Marvel series", entries: [
    [2021, "WandaVision", "Live-action series", "MCU · Disney+"],
    [2021, "The Falcon and the Winter Soldier", "Live-action series", "MCU · Disney+"],
    [2021, "Loki", "Live-action series", "MCU · Disney+ multiverse"],
    [2021, "Hawkeye", "Live-action series", "MCU · Disney+"],
    [2021, "What If...?", "Animated anthology", "MCU multiverse · Disney+"],
    [2022, "Moon Knight", "Live-action series", "MCU · Disney+"],
    [2022, "Ms. Marvel", "Live-action series", "MCU · Disney+"],
    [2022, "She-Hulk: Attorney at Law", "Live-action series", "MCU · Disney+"],
    [2022, "I Am Groot", "Animated shorts", "MCU · Disney+"],
    [2023, "Secret Invasion", "Live-action series", "MCU · Disney+"],
    [2024, "Echo", "Live-action series", "MCU · Disney+"],
    [2024, "What If...? · Seasons 2–3", "Animated anthology", "MCU multiverse · Disney+"],
    [2024, "Agatha All Along", "Live-action series", "MCU · Disney+"],
    [2025, "Your Friendly Neighborhood Spider-Man", "Animated series", "Marvel animation · Disney+"],
    [2025, "Eyes of Wakanda", "Animated series", "MCU · Disney+"],
    [2025, "Marvel Zombies", "Animated series", "MCU multiverse · Disney+"],
    [2025, "Daredevil: Born Again", "Live-action series", "MCU · Disney+"],
    [2025, "Ironheart", "Live-action series", "MCU · Disney+"],
    [2026, "Daredevil: Born Again · Season 2", "Live-action series", "MCU · Disney+"],
    [2026, "The Punisher: One Last Kill", "Live-action special", "MCU · Disney+"],
    [2026, "Wonder Man", "Live-action series", "MCU · Disney+"],
    [2026, "VisionQuest", "Live-action series", "MCU · Disney+"],
  ] },
];

const MARVEL_POSTER_CACHE = new Map();
const MARVEL_POSTER_QUEUE = [];
let marvelPosterRequestsActive = 0;

function normalizeMarvelTimelineTitle(title) {
  return String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/^the/, "");
}

function posterUrlForSize(url, size = "w342") {
  return String(url || "").replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/)/, `$1${size}$2`);
}

function setMarvelPoster(card, posterUrl, allowWikiFallback = true) {
  if (!posterUrl) return;
  card.querySelectorAll(":scope > img").forEach((existingImage) => existingImage.remove());
  card.classList.remove("has-poster");
  const image = document.createElement("img");
  image.src = posterUrlForSize(posterUrl, "w342");
  image.alt = "";
  image.loading = "eager";
  image.decoding = "async";
  image.onload = () => card.classList.add("has-poster");
  image.onerror = () => {
    image.remove();
    if (allowWikiFallback && !card.dataset.posterFallbackTried) {
      card.dataset.posterFallbackTried = "true";
      const title = (card.dataset.title || "").split(" · ")[0].trim();
      api(`/api/poster/lookup?title=${encodeURIComponent(title)}&type=${encodeURIComponent(card.dataset.kind || "show")}&provider=wiki`)
        .then((data) => {
          if (data.poster_url && data.poster_url !== posterUrl) setMarvelPoster(card, data.poster_url, false);
          else card.classList.remove("has-poster");
        })
        .catch(() => card.classList.remove("has-poster"));
    } else {
      card.classList.remove("has-poster");
    }
  };
  card.prepend(image);
}

function pumpMarvelPosterQueue() {
  while (marvelPosterRequestsActive < 8 && MARVEL_POSTER_QUEUE.length) {
    const card = MARVEL_POSTER_QUEUE.shift();
    if (!card.isConnected) continue;
    const title = card.dataset.title;
    const kind = card.dataset.kind || "all";
    const cacheKey = `${kind}:${title.toLowerCase()}`;
    if (MARVEL_POSTER_CACHE.has(cacheKey)) {
      setMarvelPoster(card, MARVEL_POSTER_CACHE.get(cacheKey));
      continue;
    }
    marvelPosterRequestsActive++;
    const searchTitle = title.split(" · ")[0].trim();
    api(`/api/poster/lookup?title=${encodeURIComponent(searchTitle)}&type=${encodeURIComponent(kind)}`)
      .then((data) => {
        if (data.poster_url) {
          MARVEL_POSTER_CACHE.set(cacheKey, data.poster_url);
          setMarvelPoster(card, data.poster_url);
        }
      })
      .catch(() => {})
      .finally(() => {
        marvelPosterRequestsActive--;
        pumpMarvelPosterQueue();
      });
  }
}

function observeMarvelTimelinePosters(container) {
  const cards = [...container.querySelectorAll("[data-marvel-poster]")];
  cards.forEach((card) => {
    if (card.dataset.posterUrl) setMarvelPoster(card, card.dataset.posterUrl);
  });
  if (!("IntersectionObserver" in window)) {
    MARVEL_POSTER_QUEUE.push(...cards.filter((card) => !card.dataset.posterUrl));
    pumpMarvelPosterQueue();
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      MARVEL_POSTER_QUEUE.push(entry.target);
    }
    pumpMarvelPosterQueue();
  }, { rootMargin: "640px 0px" });
  cards.filter((card) => !card.dataset.posterUrl).forEach((card) => observer.observe(card));
}

async function openMarvelTimelineTitle(poster) {
  if (!poster || poster.dataset.opening === "true") return;
  const title = (poster.dataset.title || "").split(" · ")[0].trim();
  const kind = poster.dataset.kind || "show";
  const normalizedTitle = normalizeMarvelTimelineTitle(title);
  const libraryItem = state.items.find((item) => normalizeMarvelTimelineTitle(item.title) === normalizedTitle);
  if (libraryItem) {
    openDetailPage(libraryItem.id);
    return;
  }

  poster.dataset.opening = "true";
  poster.setAttribute("aria-busy", "true");
  try {
    const params = new URLSearchParams({ q: title, type: kind, page: "1" });
    const data = await api(`/api/search/online?${params.toString()}`);
    const result = (data.results || []).find((item) => normalizeMarvelTimelineTitle(item.title) === normalizedTitle)
      || (data.results || []).find((item) => {
        const candidate = normalizeMarvelTimelineTitle(item.title);
        return candidate.length > 5 && (candidate.startsWith(normalizedTitle) || normalizedTitle.startsWith(candidate));
      });
    if (result) openExploreTitlePage(result);
    else showToast(`Could not find details for ${title}.`);
  } catch {
    showToast(`Could not load details for ${title}.`);
  } finally {
    poster.dataset.opening = "false";
    poster.removeAttribute("aria-busy");
  }
}

function renderMarvelTelevisionTimeline(container) {
  const byYear = new Map();
  for (const period of MARVEL_TV_TIMELINE) {
    for (const entry of period.entries) {
      const year = entry[0];
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push(entry);
    }
  }
  const timeline = [...byYear.entries()].sort((a, b) => a[0] - b[0]);
  container.className = "marvel-tv-history";
  container.innerHTML = `
    <button type="button" class="marvel-tv-back" data-close-marvel-tv>‹ Back</button>
    <header class="marvel-tv-history-heading"><h1>Marvel Television &amp; Animation</h1><p>${timeline.reduce((count, [, entries]) => count + entries.length, 0)} movies and series in release-year order, focused on the MCU, X-Men, Marvel streaming, Netflix, and Disney+.</p></header>
    <div class="marvel-tv-timeline">${timeline.map(([year, entries]) => `
      <section class="marvel-tv-era"><h2>${year}</h2><div class="marvel-tv-poster-grid">${entries.map(([, title, format, continuity]) => {
        const normalized = normalizeMarvelTimelineTitle(title);
        const libraryItem = state.items.find((item) => normalizeMarvelTimelineTitle(item.title) === normalized);
        const kind = /movie|film/i.test(format) ? "movie" : "show";
        return `<article class="marvel-tv-poster-card"><button type="button" class="marvel-tv-poster" data-marvel-poster data-title="${esc(title)}" data-kind="${kind}" aria-label="Open ${esc(title)} details"${libraryItem?.poster_url ? ` data-poster-url="${esc(libraryItem.poster_url)}"` : ""}><span class="marvel-tv-poster-fallback"><span>${year}</span><strong>${esc(title.split(" · ")[0])}</strong><small>${esc(format)}</small></span></button><div class="marvel-tv-poster-copy"><strong>${esc(title)}</strong><span>${esc(format)}</span><small>${esc(continuity)}</small></div></article>`;
      }).join("")}</div></section>
    `).join("")}</div>
    <a class="marvel-tv-source" href="https://en.wikipedia.org/wiki/Marvel_Television" target="_blank" rel="noopener noreferrer">Marvel Television production history ↗</a>
    <a class="marvel-tv-source" href="https://en.wikipedia.org/wiki/Marvel_Animation#Production_library" target="_blank" rel="noopener noreferrer">Marvel Animation production library ↗</a>`;
  observeMarvelTimelinePosters(container);
}

function renderFranchises(container) {
  container.className = "franchise-rows";
  if (state.marvelTvOpen) {
    renderMarvelTelevisionTimeline(container);
    return;
  }
  container.innerHTML = `<button type="button" class="marvel-television-card" data-open-marvel-tv aria-label="Open Marvel Television and animation timeline"><img class="marvel-television-logo" src="/marvel-television-logo.svg" alt="Marvel Television" /></button>`;
}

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
    renderHome(container);
    return;
  }
  const list = getFilteredLibraryItems();
  if (list.length === 0) {
    container.className = "";
    container.innerHTML = `
      <div class="empty-state">
        <h3>Nothing here yet</h3>
        <p>Search TMDB or Tenrai to add titles, or add one manually.</p>
        <button class="btn btn-primary" data-go-explore>Search &amp; Add</button>
      </div>
    `;
    return;
  }
  container.className = "poster-row";
  container.innerHTML = list.map(rowCardHtml).join("");
}

function renderLocalSearch() {
  const q = $("#global-search-input").value.trim().toLowerCase();
  const block = $("#local-search-block");
  block.classList.toggle("hidden", !q);
  if (!q) return;

  const matches = state.items
    .filter(
      (i) =>
        (state.searchType === "all" || i.category === state.searchType) &&
        (i.title.toLowerCase().includes(q) ||
          i.genres.some((g) => g.toLowerCase().includes(q)))
    )
    .sort((a, b) => {
      const rank = (item) => {
        const title = item.title.toLowerCase();
        if (title === q) return 0;
        if (title.startsWith(q)) return 1;
        if (title.includes(q)) return 2;
        return 3;
      };
      return rank(a) - rank(b) || a.title.localeCompare(b.title);
    });
  $("#local-search-count").textContent = matches.length + (matches.length === 1 ? " match" : " matches");
  $("#local-search-results").innerHTML = matches.length
    ? matches.map(rowCardHtml).join("")
    : '<div class="search-empty-state"><strong>No matches in your library</strong><span>Try another title or browse the online results below.</span></div>';
}

function updateSearchControls() {
  const query = $("#global-search-input").value.trim();
  $("#btn-clear-search").hidden = !query;
  renderRecentSearches(query);
}

function getRecentSearches() {
  try {
    const saved = JSON.parse(localStorage.getItem("ml_recent_searches") || "[]");
    return Array.isArray(saved) ? saved.filter((value) => typeof value === "string" && value.trim()).slice(0, 5) : [];
  } catch {
    return [];
  }
}

function renderRecentSearches(query = $("#global-search-input").value.trim()) {
  const container = $("#recent-searches");
  if (!container) return;
  const recent = getRecentSearches();
  container.classList.toggle("hidden", Boolean(query) || recent.length === 0);
  if (query || !recent.length) return;
  container.innerHTML = '<span class="recent-searches-label">Recent</span>' +
    recent.map((term) => '<button type="button" class="recent-search-chip" data-recent-search="' + esc(term) + '">' + esc(term) + '</button>').join("") +
    '<button type="button" class="recent-search-clear" data-clear-recent-searches>Clear</button>';
}

function rememberRecentSearch(query) {
  const term = String(query || "").trim().replace(/\s+/g, " ");
  if (term.length < 2) return;
  const recent = getRecentSearches().filter((saved) => saved.toLocaleLowerCase() !== term.toLocaleLowerCase());
  recent.unshift(term);
  try { localStorage.setItem("ml_recent_searches", JSON.stringify(recent.slice(0, 5))); } catch { /* Optional convenience only. */ }
  renderRecentSearches(term);
}

function onlineResultKey(item) {
  return `${item.external_source || "online"}:${item.external_id || `${item.category || "title"}:${item.title}`}`;
}

function updateOnlinePagination() {
  const button = $("#btn-load-more-online");
  const status = $("#online-pagination-status");
  if (button) button.classList.add("hidden");
  status.textContent = state.onlineLoadingMore
    ? "Finding more titles…"
    : state.onlineMoreError
      ? "Could not load the next titles. Scroll to try again."
      : "";
  if (!state.onlineLoadingMore && !state.onlineMoreError) {
    requestAnimationFrame(() => state.checkOnlineSentinel?.());
  }
}

function searchLoading(message) {
  const container = $("#online-search-results");
  state.onlineResults = [];
  state.onlinePage = 0;
  state.onlineHasMore = false;
  state.onlineLoadingMore = false;
  state.onlineMoreError = false;
  $("#online-search-status").textContent = message;
  container.setAttribute("aria-busy", "true");
  container.innerHTML = Array.from({ length: 12 }, () =>
    '<article class="poster-card online-poster-card online-skeleton" aria-hidden="true"><div class="poster-card-art"></div><div class="poster-card-text"><i class="skeleton-line"></i><i class="skeleton-line short"></i></div></article>'
  ).join("");
  updateOnlinePagination();
}

function onlineResultHtml(r, idx) {
  const dup = r.already_in_library;
  const category = CATEGORY_LABELS[r.category] || "Title";
  const episodeCount = r.total_episodes > 1 ? ` · ${r.total_episodes} eps` : "";
  const meta = [category, r.year].filter(Boolean).join(" · ") + episodeCount;
  const poster = r.poster_url
    ? `<img class="poster-card-img" src="${esc(posterUrlForSize(r.poster_url))}" alt="" data-poster-title="${esc(r.title)}" data-poster-category="${esc(category)}" data-poster-year="${esc(r.year || "")}" loading="lazy" decoding="async" />`
    : `<div class="poster-card-fallback" aria-hidden="true"><span class="poster-fallback-cat">${esc(category)}</span><span class="poster-fallback-title">${esc(r.title)}</span><span class="poster-fallback-year">${esc(r.year || "")}</span></div>`;
  const opener = dup
    ? `data-open="${dup.id}" role="link" tabindex="0" aria-label="Open ${esc(r.title)}"`
    : `data-preview-online="${idx}" role="link" tabindex="0" aria-label="View details for ${esc(r.title)}"`;
  const adding = state.addingResults.has(onlineResultKey(r));
  const actions = dup
    ? `<div class="online-added"><span class="dup-badge">In ${dup.status === "plan_to_watch" ? "Watchlist" : CATEGORY_LABELS[dup.category] || "Library"}</span></div>`
    : `<button class="btn btn-sm btn-primary" data-add-online="${idx}" data-add-status="completed" ${adding ? "disabled" : ""}>${adding ? "Adding…" : "+ Watched"}</button>` +
      `<button class="btn btn-sm" data-add-online="${idx}" data-add-status="plan_to_watch" ${adding ? "disabled" : ""}>+ Watchlist</button>`;
  return `<article class="poster-card online-poster-card">
      <div class="poster-card-art" ${opener}>
        ${poster}
      </div>
      <div class="poster-card-text">
        <div class="poster-card-title">${esc(r.title)}</div>
        <div class="poster-card-meta"><span>${esc(meta)}</span></div>
      </div>
      <div class="online-actions">${actions}</div>
    </article>`;
}

function renderOnlineResults(emptyMessage = "No online results found. Try another title or category.") {
  const container = $("#online-search-results");
  container.removeAttribute("aria-busy");
  refreshExploreYearOptions();
  const visible = state.onlineResults.map((item, index) => ({ item, index })).filter(({ item }) => {
    const meta = state.onlineMeta.get(onlineResultKey(item)) || {};
    const countryMatch = state.exploreCountry === "all" || (meta.country || "").split(", ").includes(state.exploreCountry);
    const languageMatch = state.exploreLanguage === "all" || meta.language === state.exploreLanguage;
    const yearMatch = state.exploreYear === "all" || String(item.year || "") === state.exploreYear;
    return countryMatch && languageMatch && yearMatch;
  });
  if (state.exploreSort === "title") visible.sort((a, b) => a.item.title.localeCompare(b.item.title));
  if (state.exploreSort === "year_desc") visible.sort((a, b) => (b.item.year || 0) - (a.item.year || 0) || a.item.title.localeCompare(b.item.title));
  if (state.exploreSort === "year_asc") visible.sort((a, b) => (a.item.year || 9999) - (b.item.year || 9999) || a.item.title.localeCompare(b.item.title));
  refreshExploreMetadata();
  if (visible.length === 0) {
    container.innerHTML = state.onlineResults.length
      ? '<div class="search-empty-state"><strong>No titles match these filters</strong><span>Try another country or language.</span></div>'
      : '<div class="search-empty-state"><strong>' + esc(emptyMessage) + "</strong></div>";
    updateOnlinePagination();
    return;
  }
  container.innerHTML = visible.map(({ item, index }) => onlineResultHtml(item, index)).join("");
  updateOnlinePagination();
}

function refreshExploreYearOptions() {
  const select = $("#explore-year-filter");
  if (!select) return;
  const allYears = [...new Set(state.onlineResults.map((item) => item.year).filter(Boolean).map(String))].sort((a, b) => Number(b) - Number(a));
  const years = allYears.slice(0, 12);
  if (state.exploreYear !== "all" && allYears.includes(state.exploreYear) && !years.includes(state.exploreYear)) years.push(state.exploreYear);
  years.sort((a, b) => Number(b) - Number(a));
  select.innerHTML = '<option value="all">All Years</option>' + years.map((year) => `<option value="${esc(year)}">${esc(year)}</option>`).join("");
  select.value = years.includes(state.exploreYear) ? state.exploreYear : "all";
  state.exploreYear = select.value;
}

function topExploreFilterOptions(counts, selected, limit = 8) {
  const values = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value]) => value);
  if (selected && counts.has(selected) && !values.includes(selected)) values.push(selected);
  return values.sort((a, b) => a.localeCompare(b));
}

async function refreshExploreMetadata() {
  const items = state.onlineResults.filter((item) => {
    const key = onlineResultKey(item);
    if (state.onlineMeta.has(key) || state.onlineMetaLoading.has(key)) return false;
    state.onlineMetaLoading.add(key);
    return true;
  });
  if (!items.length) return;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(5, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      const key = onlineResultKey(item);
      try {
        const params = new URLSearchParams({ source: item.external_source, id: item.external_id, title: item.title, category: item.category });
        const meta = await api("/api/explore/extras?" + params.toString());
        state.onlineMeta.set(key, { country: meta.country || "", language: meta.language || "" });
      } catch (_) {
        state.onlineMeta.set(key, {});
      } finally {
        state.onlineMetaLoading.delete(key);
      }
    }
  });
  await Promise.all(workers);
  const countries = new Map();
  const languages = new Map();
  for (const item of state.onlineResults) {
    const meta = state.onlineMeta.get(onlineResultKey(item)) || {};
    (meta.country || "").split(", ").filter(Boolean).forEach((value) => countries.set(value, (countries.get(value) || 0) + 1));
    if (meta.language) languages.set(meta.language, (languages.get(meta.language) || 0) + 1);
  }
  const countrySelect = $("#explore-country-filter");
  const languageSelect = $("#explore-language-filter");
  const countryOptions = topExploreFilterOptions(countries, state.exploreCountry);
  const languageOptions = topExploreFilterOptions(languages, state.exploreLanguage);
  countrySelect.innerHTML = '<option value="all">All Countries</option>' + countryOptions.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("");
  languageSelect.innerHTML = '<option value="all">All Languages</option>' + languageOptions.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("");
  countrySelect.value = countryOptions.includes(state.exploreCountry) ? state.exploreCountry : "all";
  languageSelect.value = languageOptions.includes(state.exploreLanguage) ? state.exploreLanguage : "all";
  state.exploreCountry = countrySelect.value;
  state.exploreLanguage = languageSelect.value;
  renderOnlineResults();
}

function appendOnlineResults(results, startIndex, emptyMessage) {
  const container = $("#online-search-results");
  container.removeAttribute("aria-busy");
  if (startIndex === 0) {
    renderOnlineResults(emptyMessage);
    return;
  }
  renderOnlineResults(emptyMessage);
}

function noResultsMessage(hasTmdbKey, type, isTrending = false) {
  if (!hasTmdbKey && (type === "all" || type === "movie" || type === "show")) {
    return isTrending
      ? "Add a TMDB API key in Settings to see trending movies and shows. You can still search for anime."
      : "No results found. Add a TMDB API key in Settings to search movies and shows.";
  }
  return isTrending
    ? "Search above to discover titles."
    : "No results found. Try a different spelling or category.";
}

async function loadTrending() {
  if (state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim()) return;
  state.searchController?.abort();
  state.searchController = null;
  state.loadMoreController?.abort();
  state.loadMoreController = null;
  state.onlineLoadingMore = false;
  state.onlineMoreError = false;
  const type = state.searchType || "all";
  const requestId = ++state.searchRequestId;
  $("#online-section-kicker").textContent = "DISCOVER";
  $("#online-section-title").textContent = "Trending this week";

  const cached = state.trendingCache[type];
  if (cached) {
    state.onlineResults = cached.results;
    state.hasTmdbKey = cached.hasTmdbKey;
    state.onlinePage = cached.page || 1;
    state.onlineHasMore = Boolean(cached.hasMore);
    $("#online-search-status").textContent = state.onlineResults.length ? `${state.onlineResults.length} popular titles` : "";
    $("#tmdb-key-hint").textContent = state.hasTmdbKey
      ? "Search powered by TMDB and Tenrai."
      : "Anime search uses Tenrai. Add a TMDB key in Settings for movies and shows.";
    renderOnlineResults(noResultsMessage(state.hasTmdbKey, type, true));
    return;
  }

  searchLoading("Loading popular titles...");
  try {
    const data = await api("/api/trending?type=" + encodeURIComponent(type) + "&page=1");
        if (requestId !== state.searchRequestId || state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim()) return;
    state.onlineResults = data.results || [];
    state.hasTmdbKey = data.has_tmdb_key;
    state.onlinePage = data.page || 1;
    state.onlineHasMore = Boolean(data.has_more);
    state.trendingCache[type] = { results: state.onlineResults, hasTmdbKey: state.hasTmdbKey, page: state.onlinePage, hasMore: state.onlineHasMore };
    $("#tmdb-key-hint").textContent = state.hasTmdbKey
      ? "Search powered by TMDB and Tenrai."
      : "Anime search uses Tenrai. Add a TMDB key in Settings for movies and shows.";
    $("#online-search-status").textContent = state.onlineResults.length ? `${state.onlineResults.length} popular titles` : "";
    renderOnlineResults(noResultsMessage(state.hasTmdbKey, type, true));
  } catch {
    if (requestId !== state.searchRequestId) return;
    $("#online-search-status").textContent = "Could not load popular titles";
    renderOnlineResults("Popular titles are unavailable right now. Search for a title above to try again.");
  }
}

async function runOnlineSearch() {
  if (state.tab !== "search" || state.page !== "search") return;
  const q = $("#global-search-input").value.trim();
  if (!q) return loadTrending();

  if (q.length < 2) {
    state.searchRequestId++;
    state.searchController?.abort();
    state.loadMoreController?.abort();
    state.loadMoreController = null;
    state.onlineResults = [];
    state.onlinePage = 0;
    state.onlineHasMore = false;
    state.onlineLoadingMore = false;
    state.onlineMoreError = false;
    $("#online-search-status").textContent = "Keep typing";
    $("#online-search-results").removeAttribute("aria-busy");
    $("#online-search-results").innerHTML = '<div class="search-empty-state"><strong>Type at least 2 characters</strong><span>Your library results update as you type. Online discovery starts with two characters.</span></div>';
    updateOnlinePagination();
    return;
  }

  rememberRecentSearch(q);

  const type = state.searchType || "all";
  const cacheKey = `${type}:${q.toLocaleLowerCase().replace(/\s+/g, " ")}`;
  const requestId = ++state.searchRequestId;
  state.searchController?.abort();
  state.searchController = null;
  state.loadMoreController?.abort();
  state.loadMoreController = null;
  state.onlinePage = 0;
  state.onlineHasMore = false;
  state.onlineLoadingMore = false;
  state.onlineMoreError = false;
  const cached = state.searchCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < cached.ttlMs) {
    state.onlineResults = cached.results;
    state.hasTmdbKey = cached.hasTmdbKey;
    state.onlinePage = cached.page || 1;
    state.onlineHasMore = Boolean(cached.hasMore);
    $("#online-section-kicker").textContent = "MATCHING TITLES";
    $("#online-section-title").textContent = "Online results";
    $("#tmdb-key-hint").textContent = state.hasTmdbKey
      ? "Search powered by TMDB and Tenrai. Shows include episode details when available."
      : "Anime search uses Tenrai. Add a TMDB key in Settings to search movies and shows.";
    $("#online-search-status").textContent = `${state.onlineResults.length} results`;
    renderOnlineResults(noResultsMessage(state.hasTmdbKey, type));
    return;
  }

  const controller = new AbortController();
  state.searchController = controller;
  renderLocalSearch();
  $("#online-section-kicker").textContent = "MATCHING TITLES";
  $("#online-section-title").textContent = "Online results";
  searchLoading("Searching TMDB and Tenrai...");
  try {
    const data = await api("/api/search/online?q=" + encodeURIComponent(q) + "&type=" + encodeURIComponent(type) + "&page=1", { signal: controller.signal });
    if (requestId !== state.searchRequestId || state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim() !== q) return;
    state.onlineResults = data.results || [];
    state.hasTmdbKey = data.has_tmdb_key;
    state.onlinePage = data.page || 1;
    state.onlineHasMore = Boolean(data.has_more);
    state.searchCache.set(cacheKey, {
      results: state.onlineResults,
      hasTmdbKey: state.hasTmdbKey,
      page: state.onlinePage,
      hasMore: state.onlineHasMore,
      savedAt: Date.now(),
      ttlMs: state.onlineResults.length ? SEARCH_CACHE_TTL_MS : EMPTY_SEARCH_CACHE_TTL_MS,
    });
    if (state.searchCache.size > 40) state.searchCache.delete(state.searchCache.keys().next().value);
    $("#tmdb-key-hint").textContent = data.has_tmdb_key
      ? "Search powered by TMDB and Tenrai. Shows include episode details when available."
      : "Anime search uses Tenrai. Add a TMDB key in Settings to search movies and shows.";
    $("#online-search-status").textContent = state.onlineResults.length + (state.onlineResults.length === 1 ? " result" : " results");
    renderOnlineResults(noResultsMessage(state.hasTmdbKey, type));
  } catch (err) {
    if (controller.signal.aborted || requestId !== state.searchRequestId) return;
    $("#online-search-status").textContent = "Search failed: " + err.message;
    renderOnlineResults("Search is unavailable right now. Please try again.");
  }
}

async function loadMoreOnlineResults() {
  if (!state.onlineHasMore || state.onlineLoadingMore || state.onlineResults.length === 0 || state.tab !== "search" || state.page !== "search") return;
  const query = $("#global-search-input").value.trim();
  const page = state.onlinePage + 1;
  const requestId = state.searchRequestId;
  const type = state.searchType || "all";
  const controller = new AbortController();
  state.loadMoreController = controller;
  state.onlineLoadingMore = true;
  state.onlineMoreError = false;
  updateOnlinePagination();

  try {
    const url = query
      ? "/api/search/online?q=" + encodeURIComponent(query) + "&type=" + encodeURIComponent(type) + "&page=" + page
      : "/api/trending?type=" + encodeURIComponent(type) + "&page=" + page;
    const data = await api(url, { signal: controller.signal });
    if (requestId !== state.searchRequestId || state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim() !== query) return;

    const existing = new Set(state.onlineResults.map(onlineResultKey));
    const additions = (data.results || []).filter((item) => !existing.has(onlineResultKey(item)));
    const startIndex = state.onlineResults.length;
    state.onlineResults.push(...additions);
    state.onlinePage = data.page || page;
    // Stop auto-loading if the next page added nothing new.
    state.onlineHasMore = Boolean(data.has_more) && additions.length > 0;
    state.hasTmdbKey = data.has_tmdb_key;
    state.onlineMoreError = false;
    appendOnlineResults(additions, startIndex, noResultsMessage(state.hasTmdbKey, type, !query));
    $("#online-search-status").textContent = query
      ? `${state.onlineResults.length} results`
      : `${state.onlineResults.length} popular titles`;

    if (query) {
      const cacheKey = `${type}:${query.toLocaleLowerCase().replace(/\s+/g, " ")}`;
      const cached = state.searchCache.get(cacheKey);
      state.searchCache.set(cacheKey, {
        ...(cached || {}),
        results: state.onlineResults,
        hasTmdbKey: state.hasTmdbKey,
        page: state.onlinePage,
        hasMore: state.onlineHasMore,
        savedAt: Date.now(),
        ttlMs: state.onlineResults.length ? SEARCH_CACHE_TTL_MS : EMPTY_SEARCH_CACHE_TTL_MS,
      });
    } else {
      state.trendingCache[type] = {
        results: state.onlineResults,
        hasTmdbKey: state.hasTmdbKey,
        page: state.onlinePage,
        hasMore: state.onlineHasMore,
      };
    }
  } catch (error) {
    if (controller.signal.aborted || requestId !== state.searchRequestId) return;
    state.onlineMoreError = true;
  } finally {
    if (state.loadMoreController === controller) state.loadMoreController = null;
    state.onlineLoadingMore = false;
    updateOnlinePagination();
    if (!state.onlineMoreError && !controller.signal.aborted) {
      requestAnimationFrame(() => state.checkOnlineSentinel?.());
    }
  }
}

function setupOnlineInfiniteScroll() {
  const sentinel = $("#online-scroll-sentinel");
  if (!sentinel) return;
  const checkSentinel = (allowRetry = false) => {
    const view = $("#search-view");
    if (!view || view.classList.contains("hidden")) return;
    if (sentinel.getBoundingClientRect().top > window.innerHeight + 700) return;
    if (state.onlineMoreError) {
      if (!allowRetry) return;
      state.onlineMoreError = false;
    }
    if (!state.onlineHasMore || state.onlineLoadingMore || state.onlineResults.length === 0) return;
    loadMoreOnlineResults();
  };
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) checkSentinel();
    }, { rootMargin: "700px 0px" });
    observer.observe(sentinel);
    state.onlineSentinelObserver = observer;
  }
  window.addEventListener("scroll", () => checkSentinel(true), { passive: true });
  window.addEventListener("resize", () => checkSentinel(true), { passive: true });
  state.checkOnlineSentinel = checkSentinel;
}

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

async function addOnlineResult(idx, status) {
  const r = state.onlineResults[idx];
  if (!r) return;
  const resultKey = onlineResultKey(r);
  if (state.addingResults.has(resultKey)) return;
  state.addingResults.add(resultKey);
  renderOnlineResults();
  try {
    const created = await api("/api/items", {
      method: "POST",
      body: JSON.stringify({
        title: r.title,
        category: r.category,
        status,
        poster_url: r.poster_url,
        year: r.year,
        genres: r.genres,
        overview: r.overview,
        total_seasons: r.total_seasons,
        total_episodes: r.total_episodes,
        runtime_minutes: r.runtime_minutes,
        external_source: r.external_source,
        external_id: r.external_id,
      }),
    });
    r.already_in_library = { id: created.id, category: created.category, status: created.status };
    renderOnlineResults();
    await loadAll();
    showToast(`Added "${created.title}" to ${status === "plan_to_watch" ? "Watchlist" : CATEGORY_LABELS[created.category]}`);
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    state.addingResults.delete(resultKey);
    renderOnlineResults();
  }
}

async function stepEpisode(id, delta) {
  const prev = state.items.find((i) => i.id === id);
  try {
    const updated = await api(`/api/items/${id}/episode`, {
      method: "POST",
      body: JSON.stringify({ delta }),
    });
    await loadAll();
    if (updated.status === "completed" && prev?.status !== "completed") {
      showToast(`Completed "${updated.title}"!`, async () => {
        await api(`/api/items/${id}/episode`, { method: "POST", body: JSON.stringify({ delta: -delta }) });
        await loadAll();
      });
    } else {
      showToast(`${updated.title}: S${updated.current_season} Ep ${updated.current_episode}`);
    }
  } catch (err) {
    showToast(`Failed: ${err.message}`);
  }
}

async function markWatched(id) {
  const prev = state.items.find((i) => i.id === id);
  const nextStatus = prev?.status === "completed" ? "none" : "completed";
  try {
    const updated = await api(`/api/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadAll();
    const message = nextStatus === "completed"
      ? `Marked "${updated.title}" as watched`
      : `Cleared watched mark for "${updated.title}"`;
    showToast(message, async () => {
      if (prev) {
        await api(`/api/items/${id}`, { method: "PATCH", body: JSON.stringify({ status: prev.status }) });
        await loadAll();
      }
    });
  } catch (err) {
    showToast(`Failed: ${err.message}`);
  }
}

function renderDetailPage(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) {
    if (!state.libraryLoaded) {
      document.title = "Loading title | MovieList";
      $("#detail-page-body").innerHTML = '<div class="detail-not-found"><p>Loading your title…</p></div>';
      return;
    }
    document.title = `Title not found | MovieList`;
    $("#detail-page-body").innerHTML = `
      <div class="detail-not-found"><h1>Title not found</h1><p>It may have been removed from your library.</p></div>
    `;
    return;
  }

  document.title = `${item.title} | MovieList`;

  const isShow = item.category === "show" || item.category === "anime_show";
  const seasonsHtml = isShow && item.seasons_data.length > 0
    ? `
      <section class="detail-seasons-wrap">
        <h2 class="detail-section-title">Seasons &amp; Episodes</h2>
        <div class="seasons-box">
          ${item.seasons_data
            .map((s, sIdx) => {
              const isCurrent = s.season === (item.current_season || 1);
              return `
              <details class="season-row season-collapse"${isCurrent ? " open" : ""}>
                <summary>
                  <span class="season-name">${esc(s.name)}</span>
                  <span class="season-episode-count"><strong>${s.watched_episodes} / ${s.total_episodes}</strong> episodes</span>
                </summary>
                <div class="season-collapse-body">
                  <div class="season-progress" role="progressbar" aria-label="${esc(s.name)} watched episodes" aria-valuemin="0" aria-valuemax="${s.total_episodes}" aria-valuenow="${s.watched_episodes}" style="--season-progress:${s.total_episodes ? (s.watched_episodes / s.total_episodes) * 100 : 0}%"><span></span></div>
                  <div class="season-actions">
                    <button type="button" class="btn btn-sm" data-season-step="${sIdx}" data-delta="-1">-1</button>
                    <button type="button" class="btn btn-sm btn-accent" data-season-step="${sIdx}" data-delta="1">+1</button>
                    <button type="button" class="btn btn-sm" data-season-complete="${sIdx}">Done</button>
                  </div>
                  <div class="detail-episode-list" data-season-episodes="${s.season}" aria-live="polite"><div class="detail-episodes-loading">Loading episode guide…</div></div>
                </div>
              </details>
            `;
            })
            .join("")}
        </div>
      </section>
    `
    : "";

  $("#detail-page-body").innerHTML = `
    <div class="detail-hero" id="detail-hero">
      <div class="detail-hero-media">
        <div class="detail-hero-scrim" aria-hidden="true"></div>
        <button type="button" class="detail-hero-play" id="btn-hero-play" aria-label="Play trailer for ${esc(item.title)}" title="Play trailer">▶</button>
        <div class="detail-hero-top-actions">
          <button type="button" class="detail-hero-chip detail-hero-mute hidden" id="btn-hero-mute" aria-label="Unmute trailer" aria-pressed="true" title="Unmute trailer">◖</button>
          <button type="button" class="detail-hero-chip" id="btn-hero-share" title="Copy link to this title">Share</button>
        </div>
      </div>
    </div>
          <div class="detail-cols">
      <div class="detail-main-col">
        <div class="detail-head">
          ${item.poster_url ? `<img class="detail-poster" src="${esc(posterUrlForSize(item.poster_url, "w500"))}" alt="" fetchpriority="high" decoding="async" data-poster-title="${esc(item.title)}" data-poster-category="${esc(CATEGORY_LABELS[item.category] || "Title")}" data-poster-year="${esc(item.year || "")}" />` : `<div class="detail-poster"></div>`}
          <div class="detail-hero-info">
            <div class="detail-meta" id="detail-meta-line">
              <span>${esc(CATEGORY_LABELS[item.category])}</span>
              ${item.year ? `<span>•</span><span>${item.year}</span>` : ""}
              ${isShow ? `<span>•</span><span>${getWatchedEps(item)} / ${getTotalEps(item)} eps</span>` : ""}
            </div>
            <h1 class="detail-title">${esc(item.title)}</h1>
            ${item.overview ? `<p class="detail-hero-summary">${esc(item.overview)}</p>` : ""}
            <div class="detail-info-grid hidden" id="detail-info-grid"></div>
          </div>
        </div>
        <div class="detail-main">
          <section class="detail-overview-section">
            <h2 class="detail-section-title">Overview</h2>
            <p class="detail-overview">${esc(item.overview || "No synopsis saved.")}</p>
            ${item.genres.length ? `<div class="detail-genre-chips">${item.genres.map((g) => `<span class="genre-chip">${esc(g)}</span>`).join("")}</div>` : ""}
          </section>
          ${seasonsHtml}
          <section class="detail-extras-section hidden" id="detail-cast-section" aria-label="Cast"></section>
          <section class="detail-extras-section hidden" id="detail-crew-section" aria-label="Crew"></section>
          <section class="detail-extras-section hidden" id="detail-recs-section" aria-label="Similar titles"></section>
        </div>
      </div>
      <aside class="detail-side" aria-label="Actions and where to watch">
        <section class="detail-side-card detail-actions-card" aria-label="Watch and library actions">
          <button type="button" class="detail-side-watch" id="btn-watch-now">${item.playback_time > 10 ? `▶ Resume (${formatDuration(item.playback_time)})` : "▶ Watch"}</button>
          <div class="detail-status-pills" role="group" aria-label="Watch status">
            <input type="hidden" id="detail-status" value="${item.status}" />
            <button type="button" class="status-pill primary${item.status === "completed" ? " active" : ""}" data-status-toggle>${item.status === "completed" ? "✓ Watched · Click to unmark" : "✓ Mark as Watched"}</button>
            <div class="detail-secondary-actions">
              <button type="button" class="status-pill${item.status === "plan_to_watch" ? " active" : ""}" data-status-val="plan_to_watch">+ Watchlist</button>
              <button type="button" class="status-pill${item.status === "watching" ? " active" : ""}" data-status-val="watching">◉ Watching</button>
            </div>
          </div>
        </section>
        <div class="detail-providers-card hidden">
          <div class="detail-providers-row hidden" id="detail-providers"></div>
        </div>
        <section class="detail-side-card detail-meter-side">
          ${meterPanelMarkup({ panelId: "detail-rating-panel", verdict: item.verdict })}
        </section>
      </aside>

    </div>
  `;

  const watchNowBtn = $("#btn-watch-now");
  if (watchNowBtn) watchNowBtn.onclick = () => openWatchModal(item.id);
  const heroPlayBtn = $("#btn-hero-play");
  if (heroPlayBtn) heroPlayBtn.onclick = () => openWatchModal(item.id);
  const shareBtn = $("#btn-hero-share");
  if (shareBtn) {
    shareBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast("Link copied to clipboard");
      } catch {
        showToast("Could not copy the link");
      }
    };
  }
  loadDetailBackdrop(item);
  loadDetailExtras(item);
  if (isShow && item.seasons_data?.length) {
    const firstOpenSeason = item.seasons_data.find((season) => season.season === (item.current_season || 1)) || item.seasons_data[0];
    if (firstOpenSeason) loadDetailSeasonEpisodes(item, firstOpenSeason.season);
    $$("#detail-page-body .season-collapse").forEach((row) => {
      row.addEventListener("toggle", () => {
        if (row.open) loadDetailSeasonEpisodes(item, Number(row.querySelector("[data-season-episodes]")?.dataset.seasonEpisodes));
      });
    });
  }

  let selectedVerdict = item.verdict;
  let workingSeasons = JSON.parse(JSON.stringify(item.seasons_data || []));
  let saveTimer = null;
  const saveStateEl = $("#detail-save-state");

  const setSaveIndicator = (text, stateClass = "") => {
      if (saveStateEl) {
      saveStateEl.textContent = text;
      saveStateEl.className = `detail-save-state ${stateClass}`.trim();
    }
  };

  const autoSaveDetail = async () => {
    clearTimeout(saveTimer);
    setSaveIndicator("Saving…", "is-saving");
    const statusVal = $("#detail-status").value;
    let currentSeason = item.current_season;
    let currentEpisode = item.current_episode;
    if (workingSeasons.length > 0) {
      const active = workingSeasons.find((s) => s.watched_episodes < s.total_episodes) || workingSeasons[workingSeasons.length - 1];
      currentSeason = active.season;
      currentEpisode = active.watched_episodes;
    }

    try {
      const updated = await api(`/api/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: statusVal,
          verdict: selectedVerdict,
          notes: item.notes || null,
          seasons_data: workingSeasons,
          current_season: currentSeason,
          current_episode: currentEpisode,
        }),
      });
      const idx = state.items.findIndex((i) => i.id === item.id);
      if (idx !== -1) state.items[idx] = updated;
      workingSeasons = JSON.parse(JSON.stringify(updated.seasons_data || []));
      refreshSeasonRows();
      state.detailReturnTab = statusVal === "plan_to_watch" ? "watchlist" : item.category;
      state.tab = state.detailReturnTab;
      localStorage.setItem("ml_tab", state.tab);
      history.replaceState({ ...(history.state || {}), returnTab: state.detailReturnTab }, "", location.href);
      renderCounts();
      renderContinueWatching();
      api("/api/stats").then((stats) => {
        state.stats = stats;
        renderStats();
      }).catch(() => {});
      setSaveIndicator("Saved", "is-saved");
      saveTimer = setTimeout(() => setSaveIndicator(""), 1600);
    } catch (err) {
      setSaveIndicator("Save failed", "is-error");
      showToast(`Could not save changes: ${err.message}`);
    }
  };

  const meterPanel = $("#detail-rating-panel");
  if (meterPanel) bindMeterPanel(meterPanel, {
    getVerdict: () => selectedVerdict,
    onSelect: (verdict) => {
      selectedVerdict = selectedVerdict === verdict ? null : verdict;
      autoSaveDetail();
    },
  });

  const statusInput = $("#detail-status");
  const statusToggle = $("#detail-page-body").querySelector("[data-status-toggle]");
  const statusButtons = [...$("#detail-page-body").querySelectorAll("[data-status-val]")];
  const syncStatusButtons = (status) => {
    if (statusInput) statusInput.value = status;
    if (statusToggle) {
      const done = status === "completed";
      statusToggle.classList.toggle("active", done);
      statusToggle.textContent = done ? "✓ Watched · Click to unmark" : "✓ Mark as Watched";
    }
    statusButtons.forEach((b) => b.classList.toggle("active", b.dataset.statusVal === status));
  };
  if (statusToggle && statusInput) statusToggle.addEventListener("click", () => {
    const next = statusInput.value === "completed" ? "none" : "completed";
    syncStatusButtons(next);
    autoSaveDetail();
  });
  statusButtons.forEach((btn) => {
    if (!btn || !statusInput) return;
    btn.addEventListener("click", () => {
      if (statusInput.value === btn.dataset.statusVal) return;
      syncStatusButtons(btn.dataset.statusVal);
      autoSaveDetail();
    });
  });

  const refreshSeasonRows = () => {
    $("#detail-page-body").querySelectorAll(".season-row").forEach((row, idx) => {
      const s = workingSeasons[idx];
      if (s) {
        row.querySelector("strong").textContent = `${s.watched_episodes} / ${s.total_episodes}`;
        const progress = row.querySelector(".season-progress");
        const percent = s.total_episodes ? (s.watched_episodes / s.total_episodes) * 100 : 0;
        progress.style.setProperty("--season-progress", `${percent}%`);
        progress.setAttribute("aria-valuenow", String(s.watched_episodes));
        row.querySelectorAll("[data-episode-number]").forEach((episode) => {
          const watched = Number(episode.dataset.episodeNumber) <= Number(s.watched_episodes);
          episode.classList.toggle("is-watched", watched);
          const status = episode.querySelector(".detail-episode-state");
          if (status) status.textContent = watched ? "Watched" : "Not watched";
        });
      }
    });
  };

  $("#detail-page-body").querySelectorAll("[data-season-step]").forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.seasonStep);
      const delta = Number(btn.dataset.delta);
      const s = workingSeasons[idx];
      if (!s) return;
      s.watched_episodes = Math.max(0, Math.min(s.total_episodes, s.watched_episodes + delta));
      refreshSeasonRows();
      autoSaveDetail();
    };
  });

  $("#detail-page-body").querySelectorAll("[data-season-complete]").forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.seasonComplete);
      const s = workingSeasons[idx];
      if (!s) return;
      s.watched_episodes = s.total_episodes;
      refreshSeasonRows();
      autoSaveDetail();
    };
  });

}

const CINELITE_ORIGIN = "https://embed.cinelite.st";
const CINELITE_ACCENT = "a020f0";
const VIDEASY_ORIGIN = "https://player.videasy.org";
const VIDEASY_ACCENT = "a020f0";
const VIDY_ORIGIN = "https://vidy.st";
const VIDY_ACCENT = "8500FF";
const WATCH_SOURCES = { cinelite: "CineLite", videasy: "Videasy", vidy: "Vidy" };

const watchState = {
  itemId: null,
  externalItem: null,
  season: 1,
  episode: 1,
  isShow: false,
  isAnime: false,
  embedId: null,
  seasons: [],
  lastSavedTime: 0,
  lastSyncedAt: 0,
  trackerBusy: false,
  trackerPending: false,
  loadTimer: null,
  fallbackTimer: null,
  frameLoaded: false,
  source: "cinelite",
};

const trailerState = {
  title: "",
  key: "",
  loadTimer: null,
};

function setPlayerLoading(overlayId, loading, text = "") {
  const overlay = $(overlayId);
  if (!overlay) return;
  overlay.classList.toggle("is-hidden", !loading);
  if (text && overlayId === "#watch-loading-overlay") {
    const label = $("#watch-loading-text");
    if (label) label.textContent = text;
  }
}

function formatRuntime(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (!total) return "";
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function detailInfoMarkup({ source, director, genres, country, language, rating }) {
  const columns = [];
  if (director && director.length) columns.push([source === "jikan" ? "Studio" : "Directed By", director.join(", ")]);
  if (genres && genres.length) columns.push(["Genres", genres.slice(0, 4).join(", ")]);
  if (country) columns.push(["Country", country]);
  if (language) columns.push(["Language", language]);
  if (!columns.length && rating) columns.push(["Rating", `★ ${rating}`]);
  return columns
    .map(([label, value]) => `<div class="detail-info-item"><span class="detail-info-label">${esc(label)}</span><strong class="detail-info-value">${esc(value)}</strong></div>`)
    .join("");
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function getWatchSeasonsList(item, extras = null) {
  const saved = Array.isArray(item.seasons_data) ? item.seasons_data : [];
  const isAnime = item.category === "anime_show";
  if (isAnime) {
    const total = Math.max(1, Number(extras?.episode_count) || Number(item.total_episodes) || 1);
    const prior = saved.find((season) => Number(season.season) === 1);
    return [{
      season: 1,
      name: "Episodes",
      total_episodes: total,
      watched_episodes: Math.min(total, Math.max(0, Number(prior?.watched_episodes ?? item.current_episode) || 0)),
    }];
  }
  if (Array.isArray(extras?.stream_seasons) && extras.stream_seasons.length) {
    return extras.stream_seasons.map((season) => {
      const prior = saved.find((entry) => Number(entry.season) === Number(season.season));
      const total = Math.max(1, Number(season.total_episodes) || 1);
      return {
        season: Number(season.season),
        name: season.name || `Season ${season.season}`,
        total_episodes: total,
        watched_episodes: Math.min(total, Math.max(0, Number(prior?.watched_episodes) || 0)),
      };
    });
  }
  if (saved.length > 0) {
    return saved;
  }
  return [{ season: 1, name: "Season 1", total_episodes: Math.max(1, item.total_episodes || 1), watched_episodes: item.current_episode || 0 }];
}

function getWatchPath(item, embedId, season, episode) {
  const isAnime = item.category === "anime_show" || item.category === "anime_movie";
  const isShow = item.category === "show" || item.category === "anime_show";
  if (isAnime) {
    return isShow ? `/anime/${encodeURIComponent(embedId)}/${episode}` : `/anime/${encodeURIComponent(embedId)}`;
  }
  if (isShow) {
    return `/tv/${encodeURIComponent(embedId)}/${season}/${episode}`;
  }
  return `/movie/${encodeURIComponent(embedId)}`;
}

function buildCineliteUrl(item, embedId, season, episode, quality, resumeTime = 0) {
  const params = new URLSearchParams();
  params.set("color", CINELITE_ACCENT);
  if (quality) params.set("quality", quality);
  if (resumeTime > 5) params.set("t", String(Math.floor(resumeTime)));
  return `${CINELITE_ORIGIN}${getWatchPath(item, embedId, season, episode)}?${params.toString()}`;
}

function buildVideasyUrl(item, embedId, season, episode, resumeTime = 0) {
  const params = new URLSearchParams();
  params.set("color", VIDEASY_ACCENT);
  if (resumeTime > 5) params.set("progress", String(Math.floor(resumeTime)));
  return `${VIDEASY_ORIGIN}${getWatchPath(item, embedId, season, episode)}?${params.toString()}`;
}

function buildVidyUrl(item, embedId, season, episode, resumeTime = 0) {
  const isAnime = item.category === "anime_show" || item.category === "anime_movie";
  const isShow = item.category === "show" || item.category === "anime_show";
  const path = isAnime
    ? `/anime/${encodeURIComponent(embedId)}/${isShow ? episode : 1}`
    : getWatchPath(item, embedId, season, episode);
  const params = new URLSearchParams({ color: VIDY_ACCENT, autoplay: "true" });
  if (resumeTime > 5) params.set("progress", String(Math.floor(resumeTime)));
  if (isShow) {
    params.set("nextEpisode", "true");
    params.set("episodeSelector", "true");
    params.set("autoplayNextEpisode", "true");
  }
  return `${VIDY_ORIGIN}${path}?${params.toString()}`;
}

function buildWatchUrl(item, embedId, season, episode, quality, resumeTime = 0) {
  if (watchState.source === "vidy") return buildVidyUrl(item, embedId, season, episode, resumeTime);
  if (watchState.source === "videasy") return buildVideasyUrl(item, embedId, season, episode, resumeTime);
  return buildCineliteUrl(item, embedId, season, episode, quality, resumeTime);
}

function syncWatchSourceControls() {
  const qualityShell = $("#watch-quality-shell");
  if (qualityShell) qualityShell.classList.toggle("hidden", watchState.source !== "cinelite");
}

function populateWatchEpisodeSelects() {
  const controls = $("#watch-episode-step-controls");
  if (!watchState.isShow) {
    controls.classList.add("hidden");
    return;
  }
  controls.classList.remove("hidden");
  const seasonSel = $("#watch-season-select");
  const epSel = $("#watch-episode-select");
  const seasonShell = $("#watch-season-shell");

  if (watchState.isAnime) {
    seasonShell.classList.add("hidden");
    const totalEps = Math.max(
      1,
      watchState.seasons.reduce((sum, s) => sum + (s.total_episodes || 0), 0) || watchState.episode
    );
    epSel.innerHTML = Array.from({ length: totalEps }, (_, i) => {
      const ep = i + 1;
      return `<option value="${ep}"${ep === watchState.episode ? " selected" : ""}>Ep ${ep}</option>`;
    }).join("");
  } else {
    seasonShell.classList.remove("hidden");
    seasonSel.innerHTML = watchState.seasons
      .map((s) => `<option value="${s.season}"${s.season === watchState.season ? " selected" : ""}>S${s.season}</option>`)
      .join("");
    const activeSeason = watchState.seasons.find((s) => s.season === watchState.season) || watchState.seasons[0];
    const totalEps = Math.max(1, activeSeason ? activeSeason.total_episodes : 1);
    epSel.innerHTML = Array.from({ length: totalEps }, (_, i) => {
      const ep = i + 1;
      return `<option value="${ep}"${ep === watchState.episode ? " selected" : ""}>Ep ${ep}</option>`;
    }).join("");
  }
  updateWatchEpisodeNav();
}

function updateWatchEpisodeNav() {
  const prev = $("#btn-watch-prev-ep");
  const next = $("#btn-watch-next-ep");
  if (!prev || !next) return;
  if (!watchState.isShow) {
    prev.disabled = true;
    next.disabled = true;
    return;
  }
  let atStart;
  let atEnd;
  if (watchState.isAnime) {
    const total = Math.max(1, watchState.seasons.reduce((sum, s) => sum + (Number(s.total_episodes) || 0), 0));
    atStart = watchState.episode <= 1;
    atEnd = watchState.episode >= total;
  } else {
    const idx = watchState.seasons.findIndex((s) => s.season === watchState.season);
    const season = watchState.seasons[idx] || { total_episodes: 1 };
    atStart = idx <= 0 && watchState.episode <= 1;
    atEnd = idx >= watchState.seasons.length - 1 && watchState.episode >= (Number(season.total_episodes) || 1);
  }
  prev.disabled = Boolean(atStart);
  next.disabled = Boolean(atEnd);
}

function loadWatchFrame(resumeTime = 0) {
  const item = getWatchItem();
  if (!item || !watchState.embedId) return;
  const quality = $("#watch-quality-select").value || "1080p";
  const epSuffix = watchState.isShow
    ? watchState.isAnime
      ? ` — Ep ${watchState.episode}`
      : ` — S${watchState.season} E${watchState.episode}`
    : "";
  $("#watch-modal-title").textContent = `${item.title}${epSuffix}`;
  const sourceName = WATCH_SOURCES[watchState.source] || WATCH_SOURCES.cinelite;
  const sourceLabel = $("#watch-player-source");
  if (sourceLabel) {
    const streamName = watchState.isAnime ? "ANIME STREAM" : "";
    sourceLabel.textContent = watchState.externalItem
      ? `EXPLORE • ${streamName || `${sourceName.toUpperCase()} STREAM`}`
      : streamName && watchState.source === "cinelite"
        ? streamName
        : `${sourceName.toUpperCase()} STREAM`;
  }
  setPlayerLoading("#watch-loading-overlay", true, `Loading ${item.title}${epSuffix}…`);
  clearTimeout(watchState.loadTimer);
  watchState.loadTimer = setTimeout(() => setPlayerLoading("#watch-loading-overlay", false), 9000);
  watchState.frameLoaded = false;
  const fallbackBtn = $("#btn-watch-fallback");
  if (fallbackBtn) fallbackBtn.classList.add("hidden");
  clearTimeout(watchState.fallbackTimer);
  if (watchState.source === "cinelite") {
    watchState.fallbackTimer = setTimeout(() => {
      const modal = $("#watch-modal");
      const btn = $("#btn-watch-fallback");
      if (watchState.frameLoaded || !modal || modal.classList.contains("hidden") || !btn) return;
      btn.classList.remove("hidden");
    }, 9000);
  }
  $("#watch-frame").title = `${sourceName} Player`;
  $("#watch-frame").src = buildWatchUrl(item, watchState.embedId, watchState.season, watchState.episode, quality, resumeTime);
  $("#watch-sync-status").textContent = watchState.externalItem
    ? "Playing from Explore • Save to Watchlist to track progress"
    : resumeTime > 5
      ? `${sourceName} Player • Resuming from ${formatDuration(resumeTime)}`
      : `${sourceName} Player • ${watchState.source === "videasy" ? "Progress syncs when saved to your library" : "Progress syncs automatically"}`;
  updateWatchEpisodeNav();
}

function setWatchSource(source, { reload = true } = {}) {
  const next = WATCH_SOURCES[source] ? source : "cinelite";
  watchState.source = next;
  localStorage.setItem("cinelite_source", next);
  const select = $("#watch-source-select");
  if (select) select.value = next;
  syncWatchSourceControls();
  if (!reload || !watchState.embedId) return;
  const resumeTime = watchState.externalItem ? 0 : watchState.lastSavedTime;
  loadWatchFrame(resumeTime);
}

function tryFallbackSource() {
  if (watchState.source === "videasy") return;
  setWatchSource("videasy");
  showToast("Trying Videasy stream…");
}

function reloadWatchFrame() {
  if (!watchState.embedId) return;
  const resumeTime = watchState.externalItem ? 0 : watchState.lastSavedTime;
  loadWatchFrame(resumeTime);
  showToast("Reloading stream…");
}

function getWatchItem() {
  if (watchState.itemId) {
    return state.items.find((i) => i.id === watchState.itemId) || null;
  }
  return watchState.externalItem || null;
}

function renderWatchEpisodePanel() {
  const list = $("#watch-season-list");
  const summary = $("#watch-tracker-summary");
  const item = getWatchItem();
  if (!list) return;
  if (!item || !watchState.isShow) {
    list.innerHTML = "";
    if (summary) summary.textContent = "";
    return;
  }
  const seasons = watchState.seasons.length ? watchState.seasons : getWatchSeasonsList(item);
  const watched = seasons.reduce((sum, s) => sum + (Number(s.watched_episodes) || 0), 0);
  const total = seasons.reduce((sum, s) => sum + (Number(s.total_episodes) || 0), 0);
  if (summary) summary.textContent = `${watched} / ${total} episodes watched`;
  list.innerHTML = seasons.map((s, idx) => {
    const seasonTotal = Math.max(0, Number(s.total_episodes) || 0);
    const seasonWatched = Math.max(0, Number(s.watched_episodes) || 0);
    const percent = seasonTotal ? Math.min(100, (seasonWatched / seasonTotal) * 100) : 0;
    const label = s.name || (watchState.isAnime ? "Episodes" : `Season ${s.season}`);
    const isCurrent = !watchState.isAnime && s.season === watchState.season;
    return `<div class="season-row${isCurrent ? " is-current" : ""}" data-watch-season-row="${idx}">
      <div class="season-card-head">
        <span class="season-name">${esc(label)}</span>
        <span class="season-episode-count"><strong>${seasonWatched} / ${seasonTotal}</strong> episodes</span>
      </div>
      <div class="season-progress" role="progressbar" aria-label="${esc(label)} watched episodes" aria-valuemin="0" aria-valuemax="${seasonTotal}" aria-valuenow="${seasonWatched}" style="--season-progress:${percent}%"><span></span></div>
      <div class="season-actions">
        <button type="button" class="btn btn-sm" data-watch-season-step="${idx}" data-delta="-1" aria-label="Remove one watched episode from ${esc(label)}">-1</button>
        <button type="button" class="btn btn-sm btn-accent" data-watch-season-step="${idx}" data-delta="1" aria-label="Add one watched episode to ${esc(label)}">+1</button>
        <button type="button" class="btn btn-sm" data-watch-season-complete="${idx}">Done</button>
      </div>
    </div>`;
  }).join("");
  list.querySelectorAll("[data-watch-season-step]").forEach((btn) => {
    btn.addEventListener("click", () => stepWatchSeasonWatched(Number(btn.dataset.watchSeasonStep), Number(btn.dataset.delta)));
  });
  list.querySelectorAll("[data-watch-season-complete]").forEach((btn) => {
    btn.addEventListener("click", () => completeWatchSeason(Number(btn.dataset.watchSeasonComplete)));
  });
  list.querySelectorAll("[data-watch-season-row]").forEach((row) => {
    row.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      const season = seasons[Number(row.dataset.watchSeasonRow)];
      if (!season || watchState.isAnime) return;
      const total = Math.max(1, Number(season.total_episodes) || 1);
      const watched = Math.max(0, Number(season.watched_episodes) || 0);
      watchState.season = season.season;
      watchState.episode = watched < total ? watched + 1 : 1;
      populateWatchEpisodeSelects();
      loadWatchFrame(0);
      renderWatchEpisodePanel();
    });
  });
}

async function persistWatchTracker(message = "") {
  const item = getWatchItem();
  if (!item) return;
  if (watchState.trackerBusy) {
    watchState.trackerPending = true;
    return;
  }
  watchState.trackerBusy = true;
  const seasons = watchState.seasons.map((s) => ({ ...s }));
  const active = seasons.find((s) => Number(s.watched_episodes) < Number(s.total_episodes)) || seasons[seasons.length - 1];
  const payload = {
    seasons_data: seasons,
    current_season: active ? active.season : item.current_season,
    current_episode: active ? Number(active.watched_episodes) : item.current_episode,
  };
  try {
    const updated = await api(`/api/items/${item.id}`, { method: "PATCH", body: JSON.stringify(payload) });
    const idx = state.items.findIndex((i) => i.id === updated.id);
    if (idx !== -1) state.items[idx] = updated;
    if (!watchState.trackerPending) {
      watchState.seasons = getWatchSeasonsList(updated);
      renderWatchEpisodePanel();
    }
    renderContinueWatching();
    renderCounts();
    api("/api/stats").then((stats) => { state.stats = stats; renderStats(); }).catch(() => {});
    if (state.page === "detail" && state.detailId === updated.id) renderDetailPage(updated.id);
    if (message) showToast(message);
  } catch (err) {
    if (!watchState.trackerPending) {
      const fresh = getWatchItem();
      if (fresh) watchState.seasons = getWatchSeasonsList(fresh);
      renderWatchEpisodePanel();
    }
    showToast(`Could not save episode progress: ${err.message}`);
  } finally {
    watchState.trackerBusy = false;
    if (watchState.trackerPending) {
      watchState.trackerPending = false;
      persistWatchTracker(message);
    }
  }
}

function stepWatchSeasonWatched(index, delta) {
  const item = getWatchItem();
  if (!item) return;
  const season = watchState.seasons[index];
  if (!season) return;
  const total = Math.max(0, Number(season.total_episodes) || 0);
  const current = Math.max(0, Number(season.watched_episodes) || 0);
  const next = Math.max(0, Math.min(total, current + delta));
  if (next === current) return;
  season.watched_episodes = next;
  renderWatchEpisodePanel();
  persistWatchTracker(`${season.name || "Season"} • ${next} / ${total} watched`);
}

function completeWatchSeason(index) {
  const item = getWatchItem();
  if (!item) return;
  const season = watchState.seasons[index];
  if (!season) return;
  const total = Math.max(0, Number(season.total_episodes) || 0);
  if (Number(season.watched_episodes) === total) return;
  season.watched_episodes = total;
  renderWatchEpisodePanel();
  persistWatchTracker(`${season.name || "Season"} marked complete`);
}

function toggleWatchEpisodePanel(force) {
  const panel = $("#watch-episode-panel");
  const btn = $("#btn-watch-episodes");
  if (!panel || !btn) return;
  const open = typeof force === "boolean" ? force : panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !open);
  btn.setAttribute("aria-expanded", String(open));
  btn.classList.toggle("is-active", open);
  if (open) renderWatchEpisodePanel();
}

async function openWatchModal(itemId, overrideSeason = null, overrideEpisode = null) {
  let item = state.items.find((i) => i.id === itemId);
  if (!item) return;

  let extras = state.extrasCache.get(item.id);
  if (!extras) {
    try {
      extras = await api(`/api/items/${item.id}/extras`);
      state.extrasCache.set(item.id, extras);
    } catch {
      extras = {};
    }
  }

  const isAnime = item.category === "anime_show" || item.category === "anime_movie";
  const isShow = item.category === "show" || item.category === "anime_show";
  const embedId = isAnime
    ? (extras && extras.anilist_id) || null
    : (extras && extras.external_id) || item.external_id || null;

  if (!embedId) {
    showToast(
      isAnime
        ? "Could not resolve an AniList ID for this anime."
        : "No TMDB ID found for this title. Add it via Explore or set your TMDB key in Settings."
    );
    return;
  }

  const seasons = getWatchSeasonsList(item, extras);
  if (isShow && seasons.length) {
    const totalEpisodes = seasons.reduce((sum, season) => sum + Number(season.total_episodes || 0), 0);
    const sameData = JSON.stringify(item.seasons_data || []) === JSON.stringify(seasons);
    if (!sameData || Number(item.total_episodes) !== totalEpisodes || Number(item.total_seasons) !== seasons.length) {
      try {
        const updated = await api(`/api/items/${item.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            seasons_data: seasons,
            total_seasons: seasons.length,
            total_episodes: totalEpisodes,
          }),
        });
        item = updated;
        const index = state.items.findIndex((entry) => entry.id === updated.id);
        if (index !== -1) state.items[index] = updated;
      } catch {
        // Keep the freshly fetched season list available in the player this time.
      }
    }
  }
  const requestedSeason = overrideSeason || item.current_season || (seasons[0] ? seasons[0].season : 1);
  const initialSeason = seasons.some((season) => Number(season.season) === Number(requestedSeason))
    ? Number(requestedSeason)
    : Number(seasons[0]?.season) || 1;
  const selectedSeason = seasons.find((season) => Number(season.season) === initialSeason);
  const initialEpisode = Math.max(1, Math.min(
    Number(selectedSeason?.total_episodes) || 1,
    Number(overrideEpisode) || Number(item.current_episode) || 1,
  ));
  const isSameEpisode = initialSeason === (item.current_season || 1) && initialEpisode === Math.max(1, item.current_episode || 1);
  const resumeTime = isSameEpisode && item.playback_time > 5 ? item.playback_time : 0;

  watchState.itemId = item.id;
  watchState.externalItem = null;
  watchState.season = initialSeason;
  watchState.episode = initialEpisode;
  watchState.isShow = isShow;
  watchState.isAnime = isAnime;
  watchState.embedId = embedId;
  watchState.seasons = getWatchSeasonsList(item, extras).map((s) => ({ ...s }));
  watchState.lastSavedTime = resumeTime;
  watchState.lastSyncedAt = 0;
  watchState.trackerBusy = false;
  watchState.trackerPending = false;

  const savedQuality = localStorage.getItem("cinelite_quality") || "1080p";
  $("#watch-quality-select").value = savedQuality;
  watchState.source = WATCH_SOURCES[localStorage.getItem("cinelite_source")] ? localStorage.getItem("cinelite_source") : "cinelite";
  $("#watch-source-select").value = watchState.source;
  syncWatchSourceControls();
  $("#watch-episode-nav").classList.toggle("hidden", !isShow);
  $("#watch-episode-step-controls").classList.toggle("hidden", !isShow);
  $("#btn-watch-episodes").classList.toggle("hidden", !isShow);
  const saveWatchlistBtn = $("#btn-watch-save-watchlist");
  if (saveWatchlistBtn) saveWatchlistBtn.classList.add("hidden");
  toggleWatchEpisodePanel(false);
  renderWatchEpisodePanel();
  populateWatchEpisodeSelects();

  $("#watch-modal-card").classList.remove("is-theater");
  $("#btn-watch-theater").setAttribute("aria-pressed", "false");
  $("#watch-modal").classList.remove("hidden");
  lockPageScroll();
  loadWatchFrame(resumeTime);
}

async function openWatchForExternal(entry, providedExtras = null) {
  if (!entry) return;
  if (entry.already_in_library && entry.already_in_library.id) {
    return openWatchModal(Number(entry.already_in_library.id));
  }

  const isAnime = entry.category === "anime_show" || entry.category === "anime_movie";
  const isShow = entry.category === "show" || entry.category === "anime_show";
  let embedId = !isAnime && entry.external_id ? String(entry.external_id) : null;
  let extras = providedExtras || null;

  if ((isAnime && (!extras || !extras.anilist_id)) || (isShow && (!extras || !extras.stream_seasons?.length))) {
    if (isAnime) showToast(`Finding stream for ${entry.title}…`);
    try {
      const params = new URLSearchParams({
        source: entry.external_source || "",
        id: entry.external_id || "",
        title: entry.title || "",
        category: entry.category || "",
      });
      extras = await api(`/api/explore/extras?${params.toString()}`);
    } catch {
      extras = null;
    }
  }

  if (isAnime) {
    embedId = extras && extras.anilist_id ? String(extras.anilist_id) : null;
  }

  if (!embedId) {
    showToast(
      isAnime
        ? "Could not resolve an AniList stream ID for this anime."
        : "No TMDB stream ID available for this title."
    );
    return;
  }

  const totalSeasons = Math.max(1, Number(entry.total_seasons) || 1);
  const totalEpisodes = Math.max(1, Number(extras?.episode_count) || Number(entry.total_episodes) || 1);
  const seasons = isShow
    ? isAnime
      ? [{ season: 1, name: "Episodes", total_episodes: totalEpisodes, watched_episodes: 0 }]
      : extras?.stream_seasons?.length
        ? extras.stream_seasons.map((season) => ({ ...season, watched_episodes: 0 }))
        : Array.from({ length: totalSeasons }, (_, i) => ({
            season: i + 1,
            name: `Season ${i + 1}`,
            total_episodes: totalSeasons === 1 ? totalEpisodes : Math.max(1, Math.ceil(totalEpisodes / totalSeasons)),
            watched_episodes: 0,
          }))
    : [];

  watchState.itemId = null;
  watchState.externalItem = entry;
  watchState.season = 1;
  watchState.episode = 1;
  watchState.isShow = isShow;
  watchState.isAnime = isAnime;
  watchState.embedId = embedId;
  watchState.seasons = seasons;
  watchState.lastSavedTime = 0;
  watchState.lastSyncedAt = 0;
  watchState.trackerBusy = false;
  watchState.trackerPending = false;

  const savedQuality = localStorage.getItem("cinelite_quality") || "1080p";
  $("#watch-quality-select").value = savedQuality;
  watchState.source = WATCH_SOURCES[localStorage.getItem("cinelite_source")] ? localStorage.getItem("cinelite_source") : "cinelite";
  $("#watch-source-select").value = watchState.source;
  syncWatchSourceControls();
  $("#watch-episode-nav").classList.toggle("hidden", !isShow);
  $("#watch-episode-step-controls").classList.toggle("hidden", !isShow);
  $("#btn-watch-episodes").classList.toggle("hidden", !isShow);
  const saveWatchlistBtn = $("#btn-watch-save-watchlist");
  if (saveWatchlistBtn) {
    saveWatchlistBtn.classList.remove("hidden");
    saveWatchlistBtn.disabled = false;
    saveWatchlistBtn.textContent = "+ Watchlist";
  }
  toggleWatchEpisodePanel(false);
  populateWatchEpisodeSelects();

  $("#watch-modal-card").classList.remove("is-theater");
  $("#btn-watch-theater").setAttribute("aria-pressed", "false");
  $("#watch-modal").classList.remove("hidden");
  lockPageScroll();
  loadWatchFrame(0);
}

function closeWatchModal() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  clearTimeout(watchState.loadTimer);
  clearTimeout(watchState.fallbackTimer);
  watchState.frameLoaded = false;
  const fallbackBtn = $("#btn-watch-fallback");
  if (fallbackBtn) fallbackBtn.classList.add("hidden");
  setPlayerLoading("#watch-loading-overlay", false);
  $("#watch-modal").classList.add("hidden");
  unlockPageScroll();
  $("#watch-frame").src = "";
  $("#watch-modal-card").classList.remove("is-theater");
  $("#btn-watch-theater").setAttribute("aria-pressed", "false");
  const saveWatchlistBtn = $("#btn-watch-save-watchlist");
  if (saveWatchlistBtn) saveWatchlistBtn.classList.add("hidden");
  toggleWatchEpisodePanel(false);
  watchState.itemId = null;
  watchState.externalItem = null;
  watchState.trackerBusy = false;
  watchState.trackerPending = false;
}

function toggleWatchTheater() {
  const card = $("#watch-modal-card");
  const active = card.classList.toggle("is-theater");
  $("#btn-watch-theater").setAttribute("aria-pressed", String(active));
}

async function toggleWatchFullscreen() {
  const stage = $("#watch-stage");
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    showToast("Full screen is unavailable in this browser.");
  }
}

function stepWatchEpisode(delta) {
  if (!watchState.isShow || !watchState.itemId) return;
  if (watchState.isAnime) {
    const totalEps = Math.max(1, watchState.seasons.reduce((sum, s) => sum + (s.total_episodes || 0), 0));
    const nextEp = Math.max(1, Math.min(totalEps, watchState.episode + delta));
    if (nextEp === watchState.episode) return;
    watchState.episode = nextEp;
  } else {
    const idx = Math.max(0, watchState.seasons.findIndex((s) => s.season === watchState.season));
    const curSeason = watchState.seasons[idx] || { season: 1, total_episodes: 1 };
    let nextEp = watchState.episode + delta;
    if (nextEp > (curSeason.total_episodes || 1)) {
      if (idx + 1 < watchState.seasons.length) {
        watchState.season = watchState.seasons[idx + 1].season;
        watchState.episode = 1;
      } else {
        return;
      }
    } else if (nextEp < 1) {
      if (idx > 0) {
        const prevSeason = watchState.seasons[idx - 1];
        watchState.season = prevSeason.season;
        watchState.episode = Math.max(1, prevSeason.total_episodes || 1);
      } else {
        return;
      }
    } else {
      watchState.episode = nextEp;
    }
  }
  populateWatchEpisodeSelects();
  loadWatchFrame(0);
  renderWatchEpisodePanel();
}

async function syncPlaybackToServer(payload, force = false) {
  if (!watchState.itemId) return;
  const now = Date.now();
  const currentTime = Number(payload.currentTime || 0);
  const completed = Boolean(payload.completed);
  if (!force && !completed && now - watchState.lastSyncedAt < 8000 && Math.abs(currentTime - watchState.lastSavedTime) < 10) {
    return;
  }
  watchState.lastSyncedAt = now;
  watchState.lastSavedTime = currentTime;

  try {
    const updated = await api(`/api/items/${watchState.itemId}/progress`, {
      method: "POST",
      body: JSON.stringify({
        current_time: currentTime,
        duration: Number(payload.duration || 0),
        progress: Number(payload.progress || 0),
        completed,
        season: payload.season ?? watchState.season,
        episode: payload.episode ?? watchState.episode,
      }),
    });
    const idx = state.items.findIndex((i) => i.id === updated.id);
    const prevItem = idx !== -1 ? state.items[idx] : null;
    const prevStatus = prevItem ? prevItem.status : null;
    if (idx !== -1) state.items[idx] = updated;
    const seasonsChanged = Boolean(prevItem) && JSON.stringify(prevItem.seasons_data || []) !== JSON.stringify(updated.seasons_data || []);
    if (watchState.itemId === updated.id && !watchState.trackerBusy && !watchState.trackerPending) {
      watchState.seasons = getWatchSeasonsList(updated).map((s) => ({ ...s }));
      if (watchState.isShow && !$("#watch-episode-panel").classList.contains("hidden")) renderWatchEpisodePanel();
    }
    if (seasonsChanged && state.page === "detail" && state.detailId === updated.id) {
      renderDetailPage(updated.id);
    }
    renderContinueWatching();
    renderCounts();
    if (prevStatus !== updated.status || completed) {
      api("/api/stats").then((stats) => {
        state.stats = stats;
        renderStats();
      }).catch(() => {});
    }
    if (state.page === "detail" && state.detailId === updated.id) {
      const watchBtn = $("#btn-watch-now");
      if (watchBtn) {
        watchBtn.textContent = updated.playback_time > 10
          ? `▶ Resume (${formatDuration(updated.playback_time)})`
          : "▶ Watch";
      }
      const metaLine = $("#detail-meta-line");
      if (metaLine && (updated.category === "show" || updated.category === "anime_show")) {
        // Keep status pills in sync without tearing down the whole page
        $$("#detail-page-body .status-pill").forEach((b) => {
          b.classList.toggle("active", b.dataset.statusVal === updated.status);
        });
      }
    }
  } catch {
    // Non-fatal background sync error
  }
}

function extractYouTubeKey(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{6,20}$/.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.hostname.includes("youtu.be")) return parsed.pathname.replace(/^\/+/, "").split("/")[0];
    if (parsed.searchParams.get("v")) return parsed.searchParams.get("v");
    const embedMatch = parsed.pathname.match(/\/(?:embed|shorts)\/([^/?#]+)/);
    if (embedMatch) return embedMatch[1];
  } catch {
    // Fall back to raw value
  }
  return raw;
}

function openTrailerModal(title, youtubeKey) {
  const cleanKey = extractYouTubeKey(youtubeKey);
  if (!cleanKey) return;
  trailerState.title = title;
  trailerState.key = cleanKey;
  $("#trailer-modal-title").textContent = `${title} — Trailer`;
  const originParam = window.location.origin && window.location.origin !== "null"
    ? `&origin=${encodeURIComponent(window.location.origin)}`
    : "";
  setPlayerLoading("#trailer-loading-overlay", true);
  clearTimeout(trailerState.loadTimer);
  trailerState.loadTimer = setTimeout(() => setPlayerLoading("#trailer-loading-overlay", false), 7000);
  $("#trailer-frame").src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(cleanKey)}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1${originParam}`;
  $("#trailer-modal-card").classList.remove("is-theater");
  $("#btn-trailer-theater").setAttribute("aria-pressed", "false");
  $("#trailer-modal").classList.remove("hidden");
  lockPageScroll();
}

function reloadTrailerFrame() {
  if (!trailerState.key) return;
  openTrailerModal(trailerState.title, trailerState.key);
  showToast("Reloading trailer…");
}

function closeTrailerModal() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  clearTimeout(trailerState.loadTimer);
  setPlayerLoading("#trailer-loading-overlay", false);
  $("#trailer-modal").classList.add("hidden");
  unlockPageScroll();
  $("#trailer-frame").src = "";
  $("#trailer-modal-card").classList.remove("is-theater");
  $("#btn-trailer-theater").setAttribute("aria-pressed", "false");
}

function toggleTrailerTheater() {
  const card = $("#trailer-modal-card");
  const active = card.classList.toggle("is-theater");
  $("#btn-trailer-theater").setAttribute("aria-pressed", String(active));
}

async function toggleTrailerFullscreen() {
  const stage = $("#trailer-stage");
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    showToast("Full screen is unavailable in this browser.");
  }
}

async function addExternalTitle(entry, status, btn, verdict = null) {
  if (!entry) return;
  const orig = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Adding…";
  }
  try {
    const created = await api("/api/items", {
      method: "POST",
      body: JSON.stringify({
        title: entry.title,
        category: entry.category,
        status,
        verdict,
        year: entry.year,
        poster_url: entry.poster_url,
        overview: entry.overview,
        genres: entry.genres || [],
        external_source: entry.external_source,
        external_id: entry.external_id,
        total_episodes: entry.total_episodes || 1,
        total_seasons: entry.total_seasons || 1,
      }),
    });
    const savedMatch = { id: created.id, category: created.category, status: created.status };
    entry.already_in_library = savedMatch;
    for (const cachedPerson of state.personCache.values()) {
      for (const credit of cachedPerson.credits || []) {
        if (onlineResultKey(credit) === onlineResultKey(entry)) credit.already_in_library = savedMatch;
      }
    }
    await loadAll();
    if (btn) {
      const wrap = btn.closest(".online-actions");
      if (wrap) {
        wrap.innerHTML = `<div class="online-added"><span class="dup-badge">In ${status === "plan_to_watch" ? "Watchlist" : CATEGORY_LABELS[created.category] || "Library"}</span></div>`;
      }
      const opener = btn.closest(".poster-card")?.querySelector(".poster-card-art");
      if (opener) {
        for (const attr of ["data-preview-rec", "data-preview-credit", "data-preview-online"]) {
          opener.removeAttribute(attr);
        }
        opener.setAttribute("data-open", String(created.id));
      }
    }
    showToast(`Added "${entry.title}"`);
    return true;
  } catch (err) {
    showToast(`Could not add: ${err.message}`);
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
    return false;
  }
}

function castStripMarkup(title, people, { hint = "", emptyText = "" } = {}) {
  const items = people || [];
  return `<div class="cast-block">
    <div class="section-header cast-header">
      <h3 class="detail-section-title">${esc(title)}</h3>
      <div class="strip-nav" role="group" aria-label="Scroll ${esc(title.toLowerCase())}">
        ${hint ? `<span class="section-hint">${esc(hint)}</span>` : ""}
      </div>
    </div>
    ${items.length ? `<div class="cast-strip" data-strip>${items.map((person) => {
      const role = person.role || person.character || "";
      const clickable = Boolean(person.clickable && person.id);
      return `<button type="button" class="cast-card${clickable ? " is-clickable" : ""}"${clickable ? ` data-person-id="${esc(person.id)}"` : " disabled"}>
        ${person.profile_url
          ? `<img class="cast-avatar" src="${esc(person.profile_url)}" alt="${esc(person.name)}" loading="lazy" decoding="async" />`
          : `<span class="cast-avatar cast-avatar-empty" aria-hidden="true">${esc((person.name || "?").slice(0, 1))}</span>`}
        <span class="cast-name">${esc(person.name)}</span>
        ${role ? `<span class="cast-role">${esc(role)}</span>` : ""}
      </button>`;
    }).join("")}</div>` : `<p class="explore-preview-muted">${esc(emptyText || "No details are available for this title.")}</p>`}
  </div>`;
}

function wireStripNav(root) {
  if (!root) return;
  root.querySelectorAll(".cast-block").forEach((block) => {
    const strip = block.querySelector(".cast-strip");
    const buttons = [...block.querySelectorAll("[data-strip-dir]")];
    if (!strip || !buttons.length) return;
    const update = () => {
      const max = Math.max(0, strip.scrollWidth - strip.clientWidth);
      buttons.forEach((btn) => {
        const dir = Number(btn.dataset.stripDir);
        btn.disabled = max <= 0 || (dir < 0 ? strip.scrollLeft <= 4 : strip.scrollLeft >= max - 4);
      });
    };
    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        strip.scrollBy({ left: Number(btn.dataset.stripDir) * Math.max(240, Math.round(strip.clientWidth * 0.8)), behavior: "smooth" });
      });
    });
    strip.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    requestAnimationFrame(update);
  });
}

function renderExplorePreview() {
  const item = state.previewItem;
  if (!item) return;
  const extras = item.extras || {};
  const extrasLoading = Boolean(item.extrasLoading);
  const verdict = state.previewVerdict;
  const category = CATEGORY_LABELS[item.category] || "Title";
  const regionNames = { IN: "India", US: "United States", GB: "United Kingdom" };
  const region = regionNames[extras.provider_region] || extras.provider_region || "";
  const providers = extras.providers || [];
  const poster = item.poster_url
    ? `<img class="detail-poster" src="${esc(posterUrlForSize(item.poster_url, "w500"))}" alt="" fetchpriority="high" decoding="async" data-poster-title="${esc(item.title)}" data-poster-category="${esc(CATEGORY_LABELS[item.category] || "Title")}" data-poster-year="${esc(item.year || "")}" />`
    : `<div class="detail-poster"></div>`;
  const backdrop = extras.backdrop_url
    ? `<img class="detail-hero-backdrop" src="${esc(extras.backdrop_url)}" alt="" aria-hidden="true" fetchpriority="high" decoding="async" />`
    : "";
  const runtimeText = formatRuntime(extras.runtime);
  const meta = [
    `<span>${esc(category)}</span>`,
    item.year ? `<span>•</span><span>${esc(item.year)}</span>` : "",
    runtimeText ? `<span>•</span><span>${esc(runtimeText)}</span>` : "",
  ].join("");
  const infoHtml = detailInfoMarkup({
    source: extras.source || item.external_source,
    director: extras.director,
    genres: item.genres,
    country: extras.country,
    language: extras.language,
    rating: extras.tmdb_rating,
  });
  let providersRow = "";
  if (extrasLoading) {
    providersRow = `<div class="detail-providers-row"><span class="providers-label">Where to watch</span><span class="providers-empty">Loading…</span></div>`;
  } else if (providers.length || extras.provider_region) {
    const chips = providers.length
      ? providers.map((provider) => {
          const href = safeExternalHref(provider.url || extras.provider_link);
          const contents = `${provider.logo_url ? `<img src="${esc(provider.logo_url)}" alt="" width="20" height="20" loading="lazy" />` : ""}<span>${esc(provider.name)}</span>${provider.access_type ? `<span class="provider-access">${esc(provider.access_type)}</span>` : ""}`;
          return href
            ? `<a class="provider-chip" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(provider.access_type || "Watch")} ${esc(provider.name)}${region ? ` in ${esc(region)}` : ""}">${contents}</a>`
            : `<span class="provider-chip">${contents}</span>`;
        }).join("")
      : `<span class="providers-empty">No streaming listings found for this region.</span>`;
    providersRow = `<div class="detail-providers-row"><span class="providers-label">Where to watch${region ? ` · ${esc(region)}` : ""}</span>${chips}</div>`;
  }

  document.title = `${item.title} | Explore | MovieList`;
  $("#detail-page-body").innerHTML = `
    <div class="detail-page-toolbar">
      <button type="button" class="detail-back" id="btn-back-explore-preview">← Back to Explore</button>
      <div class="detail-toolbar-right">
        <span class="detail-save-state">Explore title</span>
      </div>
    </div>
    <div class="explore-preview-content" id="explore-preview-content">
      <div class="detail-hero" id="explore-hero">
        <div class="detail-hero-media">
          ${backdrop}
          <div class="detail-hero-scrim" aria-hidden="true"></div>
          <button type="button" class="detail-hero-play" id="btn-preview-play" aria-label="Play trailer for ${esc(item.title)}" title="Play trailer">▶</button>
          <div class="detail-hero-top-actions">
            <button type="button" class="detail-hero-chip detail-hero-mute hidden" id="btn-preview-mute" aria-label="Unmute trailer" aria-pressed="true" title="Unmute trailer">◖</button>
            <button type="button" class="detail-hero-chip" id="btn-preview-share" title="Copy link to this title">Share</button>
          </div>
        </div>
      </div>
      <div class="detail-cols">
        <div class="detail-main-col">
          <div class="detail-head">
            ${poster}
            <div class="detail-hero-info">
              <div class="detail-meta" id="detail-meta-line">${meta}</div>
              <h1 class="detail-title">${esc(item.title)}</h1>
              ${item.overview ? `<p class="detail-hero-summary">${esc(item.overview)}</p>` : ""}
              <div class="detail-info-grid${infoHtml ? "" : " hidden"}" id="detail-info-grid">${infoHtml}</div>
            </div>
          </div>
          <div class="detail-main">
            <section class="detail-overview-section">
              <h2 class="detail-section-title">Overview</h2>
              <p class="detail-overview">${esc(item.overview || "No synopsis available yet.")}</p>
              ${item.genres && item.genres.length ? `<div class="detail-genre-chips">${item.genres.slice(0, 6).map((g) => `<span class="genre-chip">${esc(g)}</span>`).join("")}</div>` : ""}
            </section>
            <section class="detail-extras-section explore-preview-cast-section" aria-label="Cast">
              ${extrasLoading ? `<div class="cast-block"><div class="section-header cast-header"><h2 class="detail-section-title">Cast</h2></div><p class="explore-preview-muted">Loading cast…</p></div>` : castStripMarkup("Cast", extras.cast, {
                hint: extras.cast && extras.cast.some((person) => person.clickable) ? "Click an actor to view filmography" : "",
                emptyText: "Cast details are not available for this title.",
              })}
            </section>
            ${!extrasLoading && extras.crew && extras.crew.length ? `<section class="detail-extras-section explore-preview-crew-section" aria-label="Crew">${castStripMarkup("Crew", extras.crew)}</section>` : ""}
            <section class="detail-meter-section">
              ${meterPanelMarkup({ panelId: "explore-rating-panel", verdict })}
            </section>
          </div>
        </div>
        <aside class="detail-side" aria-label="Actions and where to watch">
          <button type="button" class="detail-side-watch" id="btn-preview-watch">▶ Watch</button>
          <div class="detail-status-pills" role="group" aria-label="Save to your library">
            <button type="button" class="status-pill primary" data-status-val="completed" data-preview-add="completed">✓ Mark as Watched</button>
            <div class="detail-secondary-actions">
              <button type="button" class="status-pill" data-status-val="plan_to_watch" data-preview-add="plan_to_watch">+ Watchlist</button>
              <button type="button" class="status-pill" data-status-val="watching" data-preview-add="watching">◉ Watching</button>
            </div>
          </div>
          <div class="detail-providers-card${providersRow ? "" : " hidden"}">
            ${providersRow}
          </div>
        </aside>
      </div>
    </div>`;

  const previewHero = $("#explore-hero");
  const previewGlowImage = safeExternalHref(extras.backdrop_url);
  if (previewHero && previewGlowImage) previewHero.style.setProperty("--detail-glow-image", `url("${previewGlowImage}")`);
  if (extras.trailer_key) applyTitleTrailer(extras.trailer_key, "explore", item.external_id);

  $("#btn-back-explore-preview").onclick = closeExplorePreview;
  const previewWatchBtn = $("#btn-preview-watch");
  if (previewWatchBtn) {
    previewWatchBtn.onclick = () => openWatchForExternal(item, extras);
  }
  const previewPlayBtn = $("#btn-preview-play");
  if (previewPlayBtn) {
    previewPlayBtn.onclick = () => {
      if (extras.trailer_key) openTrailerModal(item.title, extras.trailer_key);
      else openWatchForExternal(item, extras);
    };
  }
  const previewShareBtn = $("#btn-preview-share");
  if (previewShareBtn) {
    previewShareBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast("Link copied to clipboard");
      } catch {
        showToast("Could not copy the link");
      }
    };
  }
  bindMeterPanel($("#explore-rating-panel"), {
    getVerdict: () => state.previewVerdict,
    onSelect: (key) => {
      state.previewVerdict = state.previewVerdict === key ? null : key;
      renderExplorePreview();
    },
  });
  $("#explore-preview-content").querySelectorAll("[data-preview-add]").forEach((button) => {
    button.onclick = async () => {
      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = "Saving…";
      const saved = await addExternalTitle(item, button.dataset.previewAdd, button, state.previewVerdict);
      if (saved) closeExplorePreview();
      else {
        button.disabled = false;
        button.textContent = originalText;
      }
    };
  });
  $("#explore-preview-content").querySelectorAll("[data-person-id]").forEach((button) => {
    button.onclick = () => openPersonPage(button.dataset.personId);
  });
  wireStripNav($("#explore-preview-content"));
}

function getExploreRoute() {
  return getExploreRouteItemFromHistory();
}

async function openExploreTitlePage(entry, { fromRoute = false } = {}) {
  const item = entry;
  if (!item) return;
  if (item.already_in_library) return openDetailPage(Number(item.already_in_library.id));
  state.previewTrigger = document.activeElement;
  state.previewItem = { ...item, extras: {}, extrasLoading: true };
  state.previewVerdict = null;
  const requestId = ++state.previewRequestId;
  state.detailReturnTab = "search";
  state.detailId = null;
  state.page = "explore-detail";
  state.personId = null;
  state.tab = "search";
  localStorage.setItem("ml_tab", "search");
  document.querySelectorAll(".tab-btn").forEach((button) => button.classList.toggle("active", button.dataset.tab === "search"));
  updateTabIndicator();
  document.body.classList.add("detail-route");
  if (!fromRoute) {
    const routeParams = new URLSearchParams({
      title: item.title || "",
      category: item.category || "",
      year: item.year || "",
      poster: item.poster_url || "",
      overview: item.overview || "",
      episodes: item.total_episodes || 1,
      seasons: item.total_seasons || 1,
    });
    (item.genres || []).slice(0, 6).forEach((genre) => routeParams.append("genre", genre));
    const routePath = `/explore/${encodeURIComponent(item.external_source)}/${encodeURIComponent(item.external_id)}?${routeParams.toString()}`;
    history.pushState({ movieListExploreTitle: true, previewItem: item, returnTab: "search" }, "", routePath);
  }
  ["#search-view", "#library-view", "#person-page"].forEach((selector) => {
    const el = $(selector);
    if (el) el.classList.add("hidden");
  });
  $("#detail-page").classList.remove("hidden");
  renderExplorePreview();
  window.scrollTo(0, 0);

  const backdropParams = new URLSearchParams({
    source: item.external_source || "",
    id: item.external_id || "",
    title: item.title || "",
    category: item.category || "",
  });
  api(`/api/explore/backdrop?${backdropParams.toString()}`)
    .then((data) => applyTitleBackdrop(data.backdrop_url, "explore", item.external_id))
    .catch(() => {});

  const params = new URLSearchParams({
    source: item.external_source || "",
    id: item.external_id || "",
    title: item.title || "",
    category: item.category || "",
  });
  try {
    const extras = await api(`/api/explore/extras?${params.toString()}`);
    if (requestId !== state.previewRequestId || !state.previewItem) return;
    state.previewItem = { ...state.previewItem, extras: extras || {}, extrasLoading: false };
    renderExplorePreview();
  } catch {
    if (requestId !== state.previewRequestId || !state.previewItem) return;
    state.previewItem = { ...state.previewItem, extras: {}, extrasLoading: false };
    renderExplorePreview();
  }
}

function openExplorePreview(index) {
  const item = state.onlineResults[index];
  if (!item) return;
  return openExploreTitlePage(item);
}

function closeExplorePreview() {
  state.previewRequestId += 1;
  const returnTab = state.detailReturnTab || "search";
  state.previewItem = null;
  state.previewVerdict = null;
  const trigger = state.previewTrigger;
  state.previewTrigger = null;
  if (history.state?.movieListExploreTitle && window.location.pathname.startsWith("/explore/")) {
    state.tab = returnTab;
    localStorage.setItem("ml_tab", returnTab);
    history.back();
    return;
  }
  if (window.location.pathname.startsWith("/explore/")) {
    history.replaceState({ movieListTab: returnTab }, "", TAB_ROUTES[returnTab] || "/explore");
  }
  switchTabImpl(returnTab, { updateRoute: false });
  if (trigger?.isConnected) trigger.focus();
}

function externalPosterCardHtml(r, idx, attrPrefix) {
  const dup = r.already_in_library;
  const category = CATEGORY_LABELS[r.category] || "Title";
  const meta = [category, r.year].filter(Boolean).join(" · ");
  const poster = r.poster_url
    ? `<img class="poster-card-img" src="${esc(posterUrlForSize(r.poster_url))}" alt="" data-poster-title="${esc(r.title)}" data-poster-category="${esc(category)}" data-poster-year="${esc(r.year || "")}" loading="lazy" decoding="async" />`
    : `<div class="poster-card-fallback" aria-hidden="true"><span class="poster-fallback-cat">${esc(category)}</span><span class="poster-fallback-title">${esc(r.title)}</span><span class="poster-fallback-year">${esc(r.year || "")}</span></div>`;
  const previewAttr = attrPrefix === "data-add-credit" ? "data-preview-credit" : "data-preview-rec";
  const opener = dup
    ? `data-open="${dup.id}" role="link" tabindex="0" aria-label="Open ${esc(r.title)}"`
    : `${previewAttr}="${idx}" role="link" tabindex="0" aria-label="Open ${esc(r.title)}"`;
  const actions = dup
    ? `<div class="online-added"><span class="dup-badge">In ${dup.status === "plan_to_watch" ? "Watchlist" : CATEGORY_LABELS[dup.category] || "Library"}</span></div>`
    : `<button class="btn btn-sm btn-primary" ${attrPrefix}="${idx}" data-add-status="completed">+ Watched</button>` +
      `<button class="btn btn-sm" ${attrPrefix}="${idx}" data-add-status="plan_to_watch">+ Watchlist</button>`;
  return `
    <article class="poster-card online-poster-card">
      <div class="poster-card-art" ${opener}>
        ${poster}
      </div>
      <div class="poster-card-text">
        <div class="poster-card-title">${esc(r.title)}</div>
        <div class="poster-card-meta"><span>${esc(meta)}</span></div>
      </div>
      <div class="online-actions">${actions}</div>
    </article>
  `;
}

function applyTitleBackdrop(backdropUrl, pageType, pageId) {
  if (!backdropUrl) return;
  if (pageType === "detail" && (state.page !== "detail" || state.detailId !== pageId)) return;
  if (pageType === "explore" && (state.page !== "explore-detail" || String(state.previewItem?.external_id) !== String(pageId))) return;
  const hero = document.querySelector(pageType === "detail" ? "#detail-hero" : "#explore-hero");
  const heroMedia = hero?.querySelector(".detail-hero-media");
  const detailBody = $("#detail-page-body");
  const safeUrl = safeExternalHref(backdropUrl);
  if (!hero || !heroMedia || !detailBody || !safeUrl) return;
  hero.style.setProperty("--detail-glow-image", `url("${safeUrl}")`);
  detailBody.style.setProperty("--detail-backdrop-image", `url("${safeUrl}")`);
  let backdrop = heroMedia.querySelector(".detail-hero-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("img");
    backdrop.className = "detail-hero-backdrop";
    backdrop.alt = "";
    backdrop.setAttribute("aria-hidden", "true");
    heroMedia.prepend(backdrop);
  }
  if (backdrop.src !== safeUrl) {
    backdrop.loading = "eager";
    backdrop.fetchPriority = "high";
    backdrop.decoding = "async";
    backdrop.src = safeUrl;
  }
}

function applyTitleTrailer(trailerKey, pageType, pageId) {
  const cleanKey = extractYouTubeKey(trailerKey);
  if (!cleanKey) return;
  if (pageType === "detail" && (state.page !== "detail" || state.detailId !== pageId)) return;
  if (pageType === "explore" && (state.page !== "explore-detail" || String(state.previewItem?.external_id) !== String(pageId))) return;
  const hero = document.querySelector(pageType === "detail" ? "#detail-hero" : "#explore-hero");
  const heroMedia = hero?.querySelector(".detail-hero-media");
  if (!hero || !heroMedia) return;
  let frame = heroMedia.querySelector(".detail-hero-trailer");
  if (!frame) {
    frame = document.createElement("iframe");
    frame.className = "detail-hero-trailer";
    frame.title = `${pageType === "detail" ? state.items.find((entry) => entry.id === pageId)?.title : state.previewItem?.title || "Title"} trailer`;
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.allow = "autoplay; encrypted-media; picture-in-picture";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    const scrim = heroMedia.querySelector(".detail-hero-scrim");
    heroMedia.insertBefore(frame, scrim || null);
  }
  if (frame.dataset.trailerKey === cleanKey) return;
  frame.dataset.trailerKey = cleanKey;
  const params = new URLSearchParams({ autoplay: "1", mute: "1", controls: "0", loop: "1", playlist: cleanKey, playsinline: "1", rel: "0", modestbranding: "1", enablejsapi: "1" });
  if (window.location.origin && window.location.origin !== "null") params.set("origin", window.location.origin);
  frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(cleanKey)}?${params.toString()}`;
  hero.dataset.trailerPlaying = "true";
  const muteButton = document.querySelector(pageType === "detail" ? "#btn-hero-mute" : "#btn-preview-mute");
  if (muteButton) {
    muteButton.classList.remove("hidden");
    muteButton.onclick = () => {
      const muted = muteButton.getAttribute("aria-pressed") === "true";
      const nextMuted = !muted;
      muteButton.setAttribute("aria-pressed", String(nextMuted));
      muteButton.setAttribute("aria-label", nextMuted ? "Unmute trailer" : "Mute trailer");
      muteButton.title = nextMuted ? "Unmute trailer" : "Mute trailer";
      muteButton.textContent = nextMuted ? "◖" : "◖ ♪";
      frame.contentWindow?.postMessage(JSON.stringify({ event: "command", func: nextMuted ? "mute" : "unMute", args: [] }), "https://www.youtube-nocookie.com");
    };
  }
}

function loadDetailBackdrop(item) {
  const cached = state.extrasCache.get(item.id)?.backdrop_url;
  if (cached) {
    applyTitleBackdrop(cached, "detail", item.id);
    return;
  }
  api(`/api/items/${item.id}/backdrop`)
    .then((data) => applyTitleBackdrop(data.backdrop_url, "detail", item.id))
    .catch(() => {});
}

async function loadDetailSeasonEpisodes(item, seasonNumber) {
  if (!Number.isFinite(seasonNumber) || seasonNumber < 0) return;
  const host = document.querySelector(`#detail-page-body [data-season-episodes="${seasonNumber}"]`);
  if (!host) return;
  const season = (item.seasons_data || []).find((entry) => Number(entry.season) === seasonNumber);
  const cacheKey = `${item.id}:${seasonNumber}`;
  let episodes = state.detailSeasonCache.get(cacheKey);
  if (!episodes) {
    host.innerHTML = '<div class="detail-episodes-loading">Loading episode guide…</div>';
    try {
      const result = await api(`/api/items/${item.id}/season/${seasonNumber}`);
      episodes = Array.isArray(result.episodes) ? result.episodes : [];
      state.detailSeasonCache.set(cacheKey, episodes);
    } catch {
      host.innerHTML = '<div class="detail-episodes-empty">Episode guide is unavailable right now.</div>';
      return;
    }
  }
  if (state.page !== "detail" || state.detailId !== item.id || !host.isConnected) return;
  if (!episodes.length) {
    host.innerHTML = '<div class="detail-episodes-empty">Episode details are not available for this season.</div>';
    return;
  }
  host.innerHTML = episodes.map((episode) => {
    const number = Number(episode.episode_number) || 0;
    const watched = number > 0 && number <= Number(season?.watched_episodes || 0);
    const airDate = episode.air_date && !Number.isNaN(Date.parse(episode.air_date))
      ? new Date(`${episode.air_date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
      : "Release date unavailable";
    const meta = [number ? `Episode ${number}` : "Episode", episode.runtime ? `${episode.runtime} min` : "", airDate].filter(Boolean).join(" · ");
    return `<article class="detail-episode-card${watched ? " is-watched" : ""}" data-episode-number="${number}">
      <div class="detail-episode-still">${episode.still_url ? `<img src="${esc(episode.still_url)}" alt="" loading="lazy" decoding="async" />` : `<span aria-hidden="true">${number ? String(number).padStart(2, "0") : "EP"}</span>`}</div>
      <div class="detail-episode-copy"><div class="detail-episode-heading"><h3>${esc(episode.name || `Episode ${number}`)}</h3><span class="detail-episode-state">${watched ? "Watched" : "Not watched"}</span></div>
        <div class="detail-episode-meta">${esc(meta)}</div>
        ${episode.overview ? `<p>${esc(episode.overview)}</p>` : ""}
      </div>
    </article>`;
  }).join("");
}

async function loadDetailExtras(item) {
  let extras = state.extrasCache.get(item.id);
  if (!extras) {
    try {
      extras = await api(`/api/items/${item.id}/extras`);
      state.extrasCache.set(item.id, extras);
    } catch {
      extras = {};
    }
  }
  if (state.page !== "detail" || state.detailId !== item.id) return;

  const metaLine = $("#detail-meta-line");
  applyTitleBackdrop(extras.backdrop_url, "detail", item.id);
  if (metaLine) {
    const extraMeta = [];
    const runtimeText = formatRuntime(extras.runtime);
    if (runtimeText) extraMeta.push(runtimeText);
    if (extras.tmdb_rating) extraMeta.push(`★ ${extras.tmdb_rating}`);
    if (extraMeta.length) {
      metaLine.insertAdjacentHTML("beforeend", extraMeta.map((m) => `<span>${esc(m)}</span>`).join(""));
    }
  }

  const infoGrid = $("#detail-info-grid");
  if (infoGrid) {
    const infoHtml = detailInfoMarkup({
      source: extras.source || item.external_source,
      director: extras.director,
      genres: item.genres,
      country: extras.country,
      language: extras.language,
      rating: extras.tmdb_rating,
    });
    infoGrid.innerHTML = infoHtml;
    infoGrid.classList.toggle("hidden", !infoHtml);
  }

  const heroPlay = $("#btn-hero-play");
  if (heroPlay && extras.trailer_key) {
    applyTitleTrailer(extras.trailer_key, "detail", item.id);
    heroPlay.onclick = () => openTrailerModal(item.title, extras.trailer_key);
    heroPlay.setAttribute("aria-label", `Play trailer for ${item.title}`);
    heroPlay.title = "Play trailer";
  }

  const providersEl = $("#detail-providers");
  if (providersEl && ((extras.providers && extras.providers.length > 0) || extras.provider_region)) {
    const regionNames = { IN: "India", US: "United States", GB: "United Kingdom" };
    const regionName = regionNames[extras.provider_region] || extras.provider_region;
    const providerList = extras.providers || [];
    providersEl.innerHTML = `<span class="providers-label">Where to watch${regionName ? ` · ${esc(regionName)}` : ""}</span>` +
      (providerList.length
        ? providerList.map((p) => {
            const url = safeExternalHref(p.url || extras.provider_link);
            const content = `${p.logo_url ? `<img src="${esc(p.logo_url)}" alt="" width="20" height="20" loading="lazy" />` : ""}<span>${esc(p.name)}</span>${p.access_type ? `<span class="provider-access">${esc(p.access_type)}</span>` : ""}`;
            return url
              ? `<a class="provider-chip" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(p.access_type || "Watch")} ${esc(p.name)}${regionName ? ` in ${esc(regionName)}` : ""}">${content}</a>`
              : `<span class="provider-chip">${content}</span>`;
          }).join("")
        : `<span class="providers-empty">No streaming listings found for this region.</span>`);
    providersEl.classList.remove("hidden");
    const providersCard = providersEl.closest(".detail-providers-card");
    if (providersCard) providersCard.classList.remove("hidden");
  }

  const castEl = $("#detail-cast-section");
  if (castEl && extras.cast && extras.cast.length > 0) {
    castEl.innerHTML = castStripMarkup("Cast", extras.cast, {
      hint: extras.cast.some((c) => c.clickable) ? "Click an actor to view filmography" : "",
      emptyText: "Cast details are not available for this title.",
    });
    castEl.classList.remove("hidden");
    wireStripNav(castEl);
    castEl.querySelectorAll("[data-person-id]").forEach((btn) => {
      btn.onclick = () => openPersonPage(btn.dataset.personId);
    });
  }

  const crewEl = $("#detail-crew-section");
  if (crewEl && extras.crew && extras.crew.length > 0) {
    crewEl.innerHTML = castStripMarkup("Crew", extras.crew, { emptyText: "Crew details are not available for this title." });
    crewEl.classList.remove("hidden");
    wireStripNav(crewEl);
    crewEl.querySelectorAll("[data-person-id]").forEach((btn) => {
      btn.onclick = () => openPersonPage(btn.dataset.personId);
    });
  }

  const recsEl = $("#detail-recs-section");
  if (recsEl && extras.recommendations && extras.recommendations.length > 0) {
    recsEl.innerHTML = `
      <div class="section-header">
        <h3 class="detail-section-title">More Like This</h3>
        <span class="section-hint">${extras.recommendations.length} similar titles</span>
      </div>
      <div class="poster-row">
        ${extras.recommendations.map((r, idx) => externalPosterCardHtml(r, idx, "data-add-rec")).join("")}
      </div>
    `;
    recsEl.classList.remove("hidden");
    recsEl.querySelectorAll("[data-add-rec]").forEach((btn) => {
      btn.onclick = () => addExternalTitle(extras.recommendations[Number(btn.dataset.addRec)], btn.dataset.addStatus, btn);
    });
    recsEl.querySelectorAll("[data-preview-rec]").forEach((el) => {
      el.onclick = () => openExploreTitlePage(extras.recommendations[Number(el.dataset.previewRec)]);
    });
  }
}

async function renderPersonPage(personId) {
  const container = $("#person-page-body");
  document.title = "Actor | MovieList";
  container.innerHTML = `
    <div class="detail-page-toolbar">
      <button type="button" class="detail-back" id="btn-person-back">← Back</button>
    </div>
    <div class="detail-not-found"><p>Loading actor profile…</p></div>
  `;
  $("#btn-person-back").onclick = closePersonPage;

  let person = state.personCache.get(personId);
  if (!person) {
    try {
      person = await api("/api/person/" + personId + "?page=1");
      if (!person || !person.id) throw new Error("The actor profile did not return any data.");
      state.personCache.set(personId, person);
    } catch (err) {
      if (state.page !== "person" || state.personId !== personId) return;
      container.innerHTML = `
        <div class="detail-page-toolbar">
          <button type="button" class="detail-back" id="btn-person-back">← Back</button>
        </div>
        <div class="detail-not-found"><h1>Could not load actor</h1><p>${esc(err.message)}. Check that your TMDB key is set in Settings, then try again.</p><button type="button" class="btn btn-primary" id="btn-retry-person">Try again</button></div>
      `;
      $("#btn-person-back").onclick = closePersonPage;
      $("#btn-retry-person").onclick = () => renderPersonPage(personId);
      return;
    }
  }
  if (state.page !== "person" || state.personId !== personId) return;

  document.title = `${person.name} | MovieList`;
  const credits = Array.isArray(person.credits) ? person.credits : [];
  const creditsTotal = Number(person.credits_total) || credits.length;
  const metaParts = [person.known_for_department, person.birthday, person.place_of_birth].filter(Boolean);
  container.innerHTML = `
    <div class="detail-page-toolbar">
      <button type="button" class="detail-back" id="btn-person-back">← Back</button>
      <span class="detail-save-state">${credits.length}${creditsTotal > credits.length ? ` of ${creditsTotal}` : ""} titles</span>
    </div>
    <div class="person-hero">
      ${person.profile_url
        ? `<img class="person-photo" src="${esc(person.profile_url)}" alt="${esc(person.name)}" />`
        : `<div class="person-photo person-photo-empty">${esc((person.name || "?").slice(0, 1))}</div>`}
      <div class="person-hero-copy">
        <span class="library-eyebrow">FILMOGRAPHY</span>
        <h1 class="detail-title">${esc(person.name)}</h1>
        ${metaParts.length ? `<div class="detail-meta">${metaParts.map((m) => `<span>${esc(m)}</span>`).join("")}</div>` : ""}
        ${person.biography ? `<p class="person-bio">${esc(person.biography)}</p>` : ""}
      </div>
    </div>
    <div class="section-header" style="margin-top:20px">
      <h2 class="section-title">Movies &amp; Shows</h2>
      <span class="section-hint">${creditsTotal} titles</span>
    </div>
    <div class="poster-row" id="person-credits-grid">
      ${credits.length ? credits.map((c, idx) => externalPosterCardHtml(c, idx, "data-add-credit")).join("") : '<div class="search-empty-state"><strong>No filmography titles were returned.</strong><span>The profile may not have public movie or show credits.</span></div>'}
    </div>
    ${person.credits_has_more ? '<div class="person-credit-load-more"><button type="button" class="btn" id="btn-load-more-person">Load more titles</button><span class="section-hint" id="person-credit-load-status" role="status" aria-live="polite"></span></div>' : ''}
  `;
  $("#btn-person-back").onclick = closePersonPage;
  bindPersonCreditActions(personId);
  const loadMoreButton = $("#btn-load-more-person");
  if (loadMoreButton) loadMoreButton.onclick = () => loadMorePersonCredits(personId);
}

function bindPersonCreditActions(personId) {
  const person = state.personCache.get(personId);
  const grid = $("#person-credits-grid");
  if (!person || !grid) return;
  grid.querySelectorAll("[data-add-credit]").forEach((button) => {
    button.onclick = () => addExternalTitle(person.credits[Number(button.dataset.addCredit)], button.dataset.addStatus, button);
  });
  grid.querySelectorAll("[data-preview-credit]").forEach((el) => {
    el.onclick = () => openExploreTitlePage(person.credits[Number(el.dataset.previewCredit)]);
  });
}

async function loadMorePersonCredits(personId) {
  const person = state.personCache.get(personId);
  const button = $("#btn-load-more-person");
  if (!person || !button || button.disabled || !person.credits_has_more) return;
  const nextPage = (Number(person.credits_page) || 1) + 1;
  button.disabled = true;
  button.textContent = "Loading titles…";
  const status = $("#person-credit-load-status");
  if (status) status.textContent = "";
  try {
    const data = await api("/api/person/" + personId + "?page=" + nextPage);
    if (state.page !== "person" || state.personId !== personId) return;
    const startIndex = person.credits.length;
    const additions = Array.isArray(data.credits) ? data.credits : [];
    person.credits.push(...additions);
    person.credits_page = data.credits_page || nextPage;
    person.credits_total = data.credits_total || person.credits.length;
    person.credits_has_more = Boolean(data.credits_has_more);
    state.personCache.set(personId, person);
    const grid = $("#person-credits-grid");
    if (grid && additions.length) {
      grid.insertAdjacentHTML("beforeend", additions.map((credit, offset) => externalPosterCardHtml(credit, startIndex + offset, "data-add-credit")).join(""));
      bindPersonCreditActions(personId);
    }
    const count = $("#person-page-body .detail-save-state");
    if (count) count.textContent = person.credits.length + (person.credits_total > person.credits.length ? " of " + person.credits_total : "") + " titles";
    if (!person.credits_has_more) {
      button.remove();
      if (status) status.textContent = "All " + person.credits.length + " titles loaded";
    } else {
      button.disabled = false;
      button.textContent = "Load more titles";
    }
  } catch (error) {
    if (state.page !== "person" || state.personId !== personId) return;
    button.disabled = false;
    button.textContent = "Try again";
    if (status) status.textContent = "Could not load more titles: " + error.message;
  }
}

function syncStickyHeights() {
  const topbar = document.querySelector(".topbar");
  const controls = document.querySelector("#controls-bar");
  const topH = topbar ? topbar.offsetHeight : 70;
  const controlsH = controls && !controls.classList.contains("hidden") ? controls.offsetHeight : 0;
  document.documentElement.style.setProperty("--topbar-h", `${topH}px`);
  document.documentElement.style.setProperty("--controls-h", `${controlsH}px`);
}

function initEvents() {
  document.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.dataset.posterTitle) return;
    const fallback = document.createElement("div");
    fallback.className = `${image.className} poster-fallback`.trim();
    const category = document.createElement("span");
    category.className = "poster-fallback-cat";
    category.textContent = image.dataset.posterCategory || "Title";
    const title = document.createElement("span");
    title.className = "poster-fallback-title";
    title.textContent = image.dataset.posterTitle;
    const year = document.createElement("span");
    year.className = "poster-fallback-year";
    year.textContent = image.dataset.posterYear || "";
    fallback.append(category, title, year);
    fallback.setAttribute("role", "img");
    fallback.setAttribute("aria-label", `${category.textContent}: ${title.textContent}`);
    image.replaceWith(fallback);
  }, true);

  // Brand returns to the library's Movies home.
  $("#brand-home").addEventListener("click", (event) => {
    event.preventDefault();
    switchTabImpl("movie");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  syncStickyHeights();
  window.addEventListener("resize", syncStickyHeights);

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      switchTabImpl(btn.dataset.tab);
    });
  });
  const libSearchBtn = $("#btn-library-search");
  if (libSearchBtn) libSearchBtn.addEventListener("click", () => switchTabImpl("search"));

  // Delegated card/list/search clicks
  document.addEventListener("click", (e) => {
    // Close any open poster quick-action menus
    if (!e.target.closest(".poster-more")) {
      document.querySelectorAll(".poster-menu:not(.hidden)").forEach((menu) => {
        if (!menu.contains(e.target)) menu.classList.add("hidden");
      });
    }
    if (e.target.closest("[data-open-marvel-tv]")) {
      history.pushState({ movieListTab: "franchises", movieListMarvelTv: true }, "", "/franchises/marvel-television");
      state.marvelTvOpen = true;
      renderLibrary();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (e.target.closest("[data-close-marvel-tv]")) {
      if (history.state?.movieListMarvelTv && isMarvelTelevisionRoute()) {
        history.back();
        return;
      }
      history.replaceState({ movieListTab: "franchises" }, "", "/franchises");
      state.marvelTvOpen = false;
      renderLibrary();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const marvelPoster = e.target.closest("[data-marvel-poster]");
    if (marvelPoster) {
      e.preventDefault();
      return openMarvelTimelineTitle(marvelPoster);
    }
    const seeAll = e.target.closest("[data-seeall]");
    if (seeAll) {
      e.preventDefault();
      e.stopPropagation();
      return openSeeAll(seeAll.dataset.seeall);
    }
    const cardMenu = e.target.closest("[data-card-menu]");
    if (cardMenu) {
      e.preventDefault();
      e.stopPropagation();
      const card = cardMenu.closest(".poster-card");
      const menu = card ? card.querySelector(".poster-menu") : null;
      const wasOpen = menu && !menu.classList.contains("hidden");
      document.querySelectorAll(".poster-menu:not(.hidden)").forEach((m) => m.classList.add("hidden"));
      if (menu && !wasOpen) menu.classList.remove("hidden");
      return;
    }
    const goExplore = e.target.closest("[data-go-explore]");
    if (goExplore) {
      e.preventDefault();
      return switchTabImpl("search");
    }
    const preview = e.target.closest("[data-preview-online]");
    if (preview) {
      e.preventDefault();
      e.stopPropagation();
      return openExplorePreview(Number(preview.dataset.previewOnline));
    }
    const watchOnlineBtn = e.target.closest("[data-watch-online]");
    if (watchOnlineBtn) {
      e.preventDefault();
      e.stopPropagation();
      const entry = state.onlineResults[Number(watchOnlineBtn.dataset.watchOnline)];
      return openWatchForExternal(entry);
    }
    const watchBtn = e.target.closest("[data-watch]");
    if (watchBtn) {
      e.stopPropagation();
      return openWatchModal(Number(watchBtn.dataset.watch));
    }
    const plus = e.target.closest("[data-ep-plus]");
    if (plus) {
      e.stopPropagation();
      return stepEpisode(Number(plus.dataset.epPlus), 1);
    }
    const minus = e.target.closest("[data-ep-minus]");
    if (minus) {
      e.stopPropagation();
      return stepEpisode(Number(minus.dataset.epMinus), -1);
    }
    const watched = e.target.closest("[data-mark-watched]");
    if (watched) {
      e.stopPropagation();
      return markWatched(Number(watched.dataset.markWatched));
    }
    const addOnline = e.target.closest("[data-add-online]");
    if (addOnline) {
      e.stopPropagation();
      return addOnlineResult(Number(addOnline.dataset.addOnline), addOnline.dataset.addStatus);
    }
    const open = e.target.closest("[data-open]");
    if (open) {
      return openDetailPage(Number(open.dataset.open));
    }
  });

  // Filters & view mode
  $("#status-filter-group").addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    state.statusFilter = pill.dataset.status;
    state.homeView = false;
    $("#status-filter-group").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === pill));
    renderLibrary();
  });

  $("#verdict-filter").addEventListener("change", (e) => {
    state.verdictFilter = e.target.value;
    state.homeView = false;
    renderLibrary();
  });

  $("#genre-filter").addEventListener("change", (e) => {
    state.genreFilter = e.target.value;
    state.homeView = false;
    renderLibrary();
  });

  const homeBackBtn = $("#btn-home-back");
  if (homeBackBtn) {
    homeBackBtn.addEventListener("click", () => {
      resetLibraryFilters();
      state.homeView = true;
      renderLibrary();
    });
  }

  $("#sort-select").value = state.sort;
  $("#sort-select").addEventListener("change", (e) => {
    state.sort = e.target.value;
    localStorage.setItem("ml_sort", state.sort);
    state.homeView = false;
    renderLibrary();
  });

  // Watchlist Randomizer
  $("#btn-pick-random").addEventListener("click", () => {
    const pool = getFilteredLibraryItems();
    if (pool.length === 0) return showToast("Watchlist is empty!");
    const pick = pool[Math.floor(Math.random() * pool.length)];
    openDetailPage(pick.id);
  });

  // Search
  const libSearchInput = $("#library-search-input");
  const clearLibSearchBtn = $("#btn-clear-library-search");
  if (libSearchInput) {
    libSearchInput.addEventListener("input", () => {
      state.tabQueries[state.tab] = libSearchInput.value;
      state.homeView = !libSearchInput.value.trim() && state.tabQueries[state.tab] === "" ? state.homeView : false;
      if (clearLibSearchBtn) clearLibSearchBtn.hidden = !libSearchInput.value.trim();
      renderLibrary();
    });
    libSearchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && libSearchInput.value) {
        e.stopPropagation();
        libSearchInput.value = "";
        state.tabQueries[state.tab] = "";
        state.homeView = true;
        if (clearLibSearchBtn) clearLibSearchBtn.hidden = true;
        renderLibrary();
      }
    });
  }
  if (clearLibSearchBtn && libSearchInput) {
    clearLibSearchBtn.addEventListener("click", () => {
      libSearchInput.value = "";
      state.tabQueries[state.tab] = "";
      state.homeView = true;
      clearLibSearchBtn.hidden = true;
      renderLibrary();
      libSearchInput.focus();
    });
  }

  document.querySelectorAll("#search-type-pills [data-search-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextType = btn.dataset.searchType;
      if (state.searchType === nextType) return;
      state.searchType = nextType;
      document.querySelectorAll("#search-type-pills [data-search-type]").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      renderLocalSearch();
      if ($("#global-search-input").value.trim()) {
        runOnlineSearch();
      } else {
        loadTrending();
      }
    });
  });
  $("#explore-country-filter").addEventListener("change", (event) => {
    state.exploreCountry = event.target.value;
    renderOnlineResults();
  });
  $("#explore-language-filter").addEventListener("change", (event) => {
    state.exploreLanguage = event.target.value;
    renderOnlineResults();
  });
  $("#explore-year-filter").addEventListener("change", (event) => {
    state.exploreYear = event.target.value;
    renderOnlineResults();
  });
  $("#explore-sort-filter").addEventListener("change", (event) => {
    state.exploreSort = event.target.value;
    renderOnlineResults();
  });
  $("#recent-searches").addEventListener("click", (event) => {
    if (event.target.closest("[data-clear-recent-searches]")) {
      try { localStorage.removeItem("ml_recent_searches"); } catch { /* Ignore unavailable storage. */ }
      renderRecentSearches();
      return;
    }
    const chip = event.target.closest("[data-recent-search]");
    if (!chip) return;
    $("#global-search-input").value = chip.dataset.recentSearch;
    $("#global-search-input").dispatchEvent(new Event("input", { bubbles: true }));
  });
  setupOnlineInfiniteScroll();
  setupHorizontalRowControls();
  $("#search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    runOnlineSearch();
  });
  let searchTimer = null;
  $("#global-search-input").addEventListener("input", () => {
    updateSearchControls();
    renderLocalSearch();
    state.searchRequestId++;
    state.searchController?.abort();
    state.searchController = null;
    state.loadMoreController?.abort();
    state.loadMoreController = null;
    state.onlineLoadingMore = false;
    state.onlineMoreError = false;
    updateOnlinePagination();
    clearTimeout(searchTimer);
    const query = $("#global-search-input").value.trim();
    if (!query) {
      loadTrending();
    } else if (query.length < 2) {
      runOnlineSearch();
    } else {
      const key = `${state.searchType || "all"}:${query.toLocaleLowerCase().replace(/\s+/g, " ")}`;
      const cached = state.searchCache.get(key);
      if (cached && Date.now() - cached.savedAt < cached.ttlMs) {
        runOnlineSearch();
      } else {
        state.onlineResults = [];
        state.onlinePage = 0;
        state.onlineHasMore = false;
        $("#online-search-status").textContent = "Waiting to search…";
        $("#online-search-results").removeAttribute("aria-busy");
        $("#online-search-results").innerHTML = '<div class="search-empty-state"><strong>Searching for “' + esc(query) + '”</strong><span>Your library matches are already updated above.</span></div>';
        searchTimer = setTimeout(runOnlineSearch, 250);
      }
    }
  });
  $("#global-search-input").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && e.currentTarget.value) {
      e.preventDefault();
      e.currentTarget.value = "";
      e.currentTarget.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  $("#btn-clear-search").addEventListener("click", () => {
    $("#global-search-input").value = "";
    $("#global-search-input").dispatchEvent(new Event("input", { bubbles: true }));
    $("#global-search-input").focus();
  });
  // Forms and settings panels
  const updateManualEpisodeFields = () => {
    const category = $("#manual-category").value;
    $("#manual-episode-fields").classList.toggle("hidden", category !== "show" && category !== "anime_show");
  };
  $("#manual-category").addEventListener("change", updateManualEpisodeFields);
  updateManualEpisodeFields();
  $("#btn-manual-add").onclick = () => {
    $("#manual-add-error").classList.add("hidden");
    $("#manual-modal").classList.remove("hidden");
    lockPageScroll();
    $("#manual-add-form").querySelector('[name="title"]').focus();
  };
  $("#close-manual-modal").onclick = () => {
    $("#manual-modal").classList.add("hidden");
    unlockPageScroll();
  };
  $("#manual-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) {
      e.currentTarget.classList.add("hidden");
      unlockPageScroll();
    }
  });

  $("#manual-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const submit = e.target.querySelector('[type="submit"]');
    const error = $("#manual-add-error");
    submit.disabled = true;
    submit.textContent = "Saving…";
    error.classList.add("hidden");
    const genres = (fd.get("genres") || "")
      .toString()
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const created = await api("/api/items", {
        method: "POST",
        body: JSON.stringify({
          title: fd.get("title"),
          category: fd.get("category"),
          status: fd.get("status"),
          year: fd.get("year") ? Number(fd.get("year")) : null,
          total_seasons: Number(fd.get("total_seasons") || 1),
          total_episodes: Number(fd.get("total_episodes") || 1),
          poster_url: fd.get("poster_url") || null,
          genres,
        }),
      });
      e.target.reset();
      updateManualEpisodeFields();
      $("#manual-modal").classList.add("hidden");
      unlockPageScroll();
      await loadAll();
      switchTabImpl(created.status === "plan_to_watch" ? "watchlist" : created.category);
      showToast(`Added "${created.title}"`);
    } catch (err) {
      error.textContent = `Could not add title: ${err.message}`;
      error.classList.remove("hidden");
    } finally {
      submit.disabled = false;
      submit.textContent = "Save to Library";
    }
  });

  const viewStatsBtn = $("#btn-view-stats");
  const settingsStats = $("#settings-stats");
  if (viewStatsBtn && settingsStats) {
    viewStatsBtn.onclick = () => {
      const show = settingsStats.classList.toggle("hidden") === false;
      viewStatsBtn.textContent = show ? "Hide Stats" : "View Stats";
      if (show) renderStats();
    };
  }

  // Settings & Backup
  $("#btn-settings").onclick = async () => {
    try {
      const s = await api("/api/settings");
      $("#settings-tmdb-key").value = s.tmdb_api_key || "";
      $("#settings-modal").classList.remove("hidden");
      lockPageScroll();
    } catch (err) {
      showToast(`Could not open settings: ${err.message}`);
    }
  };
  $("#close-settings-modal").onclick = () => {
    $("#settings-modal").classList.add("hidden");
    unlockPageScroll();
  };
  $("#settings-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) {
      e.currentTarget.classList.add("hidden");
      unlockPageScroll();
    }
  });

  $("#btn-save-settings").onclick = async () => {
    const button = $("#btn-save-settings");
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      await api("/api/settings", {
        method: "POST",
        body: JSON.stringify({ tmdb_api_key: $("#settings-tmdb-key").value.trim() }),
      });
      $("#settings-modal").classList.add("hidden");
      unlockPageScroll();
      state.trendingCache = {};
      state.searchCache.clear();
      if (state.tab === "search") {
        if ($("#global-search-input").value.trim()) {
          runOnlineSearch();
        } else {
          loadTrending();
        }
      }
      showToast("Settings saved");
    } catch (err) {
      showToast(`Could not save settings: ${err.message}`);
    } finally {
      button.disabled = false;
      button.textContent = "Save API Key";
    }
  };

  $("#btn-export-json").onclick = async () => {
    try {
      const items = await api("/api/export");
      const blob = new Blob([JSON.stringify(items, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      const objectUrl = URL.createObjectURL(blob);
      a.href = objectUrl;
      a.download = `movielist-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      showToast(`Could not export backup: ${err.message}`);
    }
  };

  $("#input-import-json").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await api("/api/import", { method: "POST", body: text });
      $("#settings-modal").classList.add("hidden");
      unlockPageScroll();
      await loadAll();
      showToast(`Imported ${res.imported} items`);
    } catch (err) {
      showToast(`Could not import backup: ${err.message}`);
    } finally {
      e.target.value = "";
    }
  };

  $("#close-trailer-modal").onclick = closeTrailerModal;
  $("#btn-trailer-reload").onclick = reloadTrailerFrame;
  $("#btn-trailer-theater").onclick = toggleTrailerTheater;
  $("#btn-trailer-fullscreen").onclick = toggleTrailerFullscreen;
  $("#trailer-frame").addEventListener("load", () => {
    clearTimeout(trailerState.loadTimer);
    setPlayerLoading("#trailer-loading-overlay", false);
  });
  $("#trailer-modal").addEventListener("click", (e) => {
    if (e.target === $("#trailer-modal")) closeTrailerModal();
  });

  $("#close-watch-modal").onclick = closeWatchModal;
  $("#btn-watch-reload").onclick = reloadWatchFrame;
  $("#btn-watch-save-watchlist").onclick = async () => {
    const entry = watchState.externalItem;
    const btn = $("#btn-watch-save-watchlist");
    if (!entry || !btn) return;
    const saved = await addExternalTitle(entry, "plan_to_watch", btn);
    if (saved && saved.id) {
      watchState.itemId = saved.id;
      watchState.externalItem = null;
      watchState.seasons = getWatchSeasonsList(saved).map((s) => ({ ...s }));
      btn.classList.add("hidden");
      $("#btn-watch-episodes").classList.toggle("hidden", !watchState.isShow);
      $("#watch-sync-status").textContent = "Saved to Watchlist • Progress syncs automatically";
      showToast(`Saved "${saved.title}" to Watchlist`);
    }
  };
  $("#watch-frame").addEventListener("load", () => {
    watchState.frameLoaded = true;
    clearTimeout(watchState.loadTimer);
    clearTimeout(watchState.fallbackTimer);
    setPlayerLoading("#watch-loading-overlay", false);
    const fallbackBtn = $("#btn-watch-fallback");
    if (fallbackBtn) fallbackBtn.classList.add("hidden");
  });
  $("#btn-watch-fallback").onclick = tryFallbackSource;
  $("#watch-source-select").onchange = (e) => {
    setWatchSource(e.target.value);
  };
  $("#btn-watch-episodes").onclick = () => toggleWatchEpisodePanel();
  $("#close-watch-episode-panel").onclick = () => toggleWatchEpisodePanel(false);
  $("#btn-watch-theater").onclick = toggleWatchTheater;
  $("#btn-watch-fullscreen").onclick = toggleWatchFullscreen;
  $("#watch-modal").addEventListener("click", (e) => {
    if (e.target === $("#watch-modal")) closeWatchModal();
  });
  $("#btn-watch-prev-ep").onclick = () => stepWatchEpisode(-1);
  $("#btn-watch-next-ep").onclick = () => stepWatchEpisode(1);
  $("#watch-season-select").onchange = (e) => {
    watchState.season = Number(e.target.value) || 1;
    watchState.episode = 1;
    populateWatchEpisodeSelects();
    loadWatchFrame(0);
    renderWatchEpisodePanel();
  };
  $("#watch-episode-select").onchange = (e) => {
    watchState.episode = Number(e.target.value) || 1;
    loadWatchFrame(0);
    updateWatchEpisodeNav();
  };
  $("#watch-quality-select").onchange = (e) => {
    const quality = e.target.value || "1080p";
    localStorage.setItem("cinelite_quality", quality);
    const frame = $("#watch-frame");
    if (watchState.source === "cinelite" && frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ type: "CINELITE_SYNC_SETTINGS", preferredQuality: quality }, CINELITE_ORIGIN);
    }
  };

  window.addEventListener("message", (event) => {
    if (event.origin === VIDY_ORIGIN || event.origin === "https://www.vidy.st") {
      let data = event.data;
      if (typeof data === "string") {
        try { data = JSON.parse(data); } catch { return; }
      }
      if (data?.type === "PLAYER_EVENT" && data.data) {
        let nested = data.data;
        if (typeof nested === "string") {
          try { nested = JSON.parse(nested); } catch { return; }
        }
        data = nested;
      }
      if (!data || !["timeupdate", "ended"].includes(data.event)) return;
      const currentTime = Number(data.currentTime || 0);
      const duration = Number(data.duration || 0);
      if (!watchState.itemId || duration <= 0) return;
      const progress = Number(data.progress ?? (currentTime / duration) * 100);
      const completed = data.event === "ended" || progress >= 95;
      const payload = {
        currentTime,
        duration,
        progress,
        completed,
        season: data.season != null ? Number(data.season) : watchState.season,
        episode: data.episode != null ? Number(data.episode) : watchState.episode,
      };
      const timeStr = formatDuration(currentTime);
      const durStr = ` / ${formatDuration(duration)}`;
      $("#watch-sync-status").textContent = completed
        ? `Completed • ${timeStr}${durStr}`
        : `Synced • ${timeStr}${durStr} (${Math.round(progress)}%)`;
      syncPlaybackToServer(payload, completed);
      return;
    }

    if (event.origin === VIDEASY_ORIGIN || event.origin === "https://videasy.org") {
      let data = event.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== "object") return;
      const progressPct = Number(data.progress || 0);
      const payload = {
        currentTime: Number(data.timestamp || 0),
        duration: Number(data.duration || 0),
        progress: progressPct,
        completed: progressPct >= 95,
        season: data.season != null ? Number(data.season) : watchState.season,
        episode: data.episode != null ? Number(data.episode) : watchState.episode,
      };
      if (watchState.itemId && payload.duration > 0) {
        const pct = Math.round(progressPct);
        const timeStr = formatDuration(payload.currentTime);
        const durStr = ` / ${formatDuration(payload.duration)}`;
        $("#watch-sync-status").textContent = payload.completed
          ? `Completed • ${timeStr}${durStr}`
          : `Synced • ${timeStr}${durStr} (${pct}%)`;
        syncPlaybackToServer(payload, payload.completed);
      }
      return;
    }

    if (event.origin !== CINELITE_ORIGIN) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "CINELITE_EXIT_PLAYER") {
      closeWatchModal();
      return;
    }

    if (data.type === "CINELITE_PLAYBACK_PROGRESS" && data.payload) {
      const p = data.payload;
      if (watchState.itemId) {
        const pct = Math.round(Number(p.progress || 0));
        const timeStr = formatDuration(p.currentTime);
        const durStr = p.duration ? ` / ${formatDuration(p.duration)}` : "";
        $("#watch-sync-status").textContent = p.completed
          ? `Completed • ${timeStr}${durStr}`
          : `Synced • ${timeStr}${durStr} (${pct}%)`;
        syncPlaybackToServer(p, Boolean(p.completed));
      }
    }
  });

  document.addEventListener("wheel", preventBackgroundModalScroll, { passive: false, capture: true });
  document.addEventListener("touchmove", preventBackgroundModalScroll, { passive: false, capture: true });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const watchOpen = !$("#watch-modal").classList.contains("hidden");
    const trailerOpen = !$("#trailer-modal").classList.contains("hidden");
    const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "");
    if (trailerOpen && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === "f") {
        e.preventDefault();
        toggleTrailerFullscreen();
        return;
      }
      if (key === "t") {
        e.preventDefault();
        toggleTrailerTheater();
        return;
      }
    }
    if (watchOpen && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === "e" && watchState.isShow) {
        e.preventDefault();
        toggleWatchEpisodePanel();
        return;
      }
      if (key === "f") {
        e.preventDefault();
        toggleWatchFullscreen();
        return;
      }
      if (key === "t") {
        e.preventDefault();
        toggleWatchTheater();
        return;
      }
      if (key === "[" && watchState.isShow) {
        e.preventDefault();
        stepWatchEpisode(-1);
        return;
      }
      if (key === "]" && watchState.isShow) {
        e.preventDefault();
        stepWatchEpisode(1);
        return;
      }
    }
    if (e.key === "Escape") {
      if (!$("#watch-modal").classList.contains("hidden")) {
        closeWatchModal();
      } else if (!$("#trailer-modal").classList.contains("hidden")) {
        closeTrailerModal();
      } else if (!$("#manual-modal").classList.contains("hidden")) {
        $("#manual-modal").classList.add("hidden");
        unlockPageScroll();
      } else if (!$("#settings-modal").classList.contains("hidden")) {
        $("#settings-modal").classList.add("hidden");
        unlockPageScroll();
      } else if (state.page === "person") {
        closePersonPage();
      } else if (state.page === "detail") {
        closeDetailPage();
      } else if (state.page === "explore-detail") {
        closeExplorePreview();
      }
    } else if (
      e.key === "/" &&
      !document.querySelector(".modal-backdrop:not(.hidden)") &&
      !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
    ) {
      e.preventDefault();
      const controls = $("#controls-bar");
      if (state.page === "library" && $("#library-search-input") && controls && !controls.classList.contains("hidden")) {
        $("#library-search-input").focus();
      } else {
        switchTabImpl("search");
      }
    }
  });

  window.addEventListener("popstate", syncPageFromLocation);
  window.addEventListener("resize", () => updateTabIndicator(true));
  document.fonts?.ready?.then(() => updateTabIndicator(true));
}

initEvents();
const initialExploreItem = getExploreRoute();
const initialPersonId = getPersonRouteId();
const initialDetailId = getDetailRouteId();
if (isMarvelTelevisionRoute()) {
  syncPageFromLocation();
} else if (initialExploreItem) {
  openExploreTitlePage(initialExploreItem, { fromRoute: true });
} else if (initialPersonId) {
  openPersonPage(initialPersonId, { fromRoute: true });
} else if (initialDetailId) {
  state.detailReturnTab = state.tab;
  openDetailPage(initialDetailId, { fromRoute: true });
} else {
  switchTabImpl(state.tab);
}
loadAll();
