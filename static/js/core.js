const VALID_TABS = new Set(["movie", "show", "anime_show", "anime_movie", "watching", "watchlist", "franchises", "search"]);
const VALID_VIEWS = new Set(["grid", "list"]);
const VALID_SORTS = new Set(["updated", "verdict", "year", "title"]);
const TAB_ROUTES = { movie: "/movies", show: "/shows", anime_show: "/anime", anime_movie: "/anime", watching: "/watching", watchlist: "/watchlist", franchises: "/franchises", search: "/explore" };

function tabFromLocation() {
  const path = window.location.pathname.replace(/\/$/, "") || "/";
  if (path === "/shows") return "show";
  if (path === "/anime") return "anime_show";
  if (path === "/watching") return "watching";
  if (path === "/watchlist") return "watchlist";
  if (path === "/franchises" || path.startsWith("/franchises/")) return "franchises";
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
  libraryType: "all",
  verdictFilter: "all",
  genreFilter: "all",
  items: [],
  libraryLoaded: false,
  stats: null,
  onlineResults: [],
  exploreCountry: "all",
  exploreLanguage: "all",
  exploreYear: "all",
  exploreSort: "popular",
  onlinePage: 0,
  onlineHasMore: false,
  onlineLoadingMore: false,
  onlineMoreError: false,
  onlineEmptyPages: 0,
  hasTmdbKey: true,
  searchRequestId: 0,
  searchType: "all",
  tabQueries: { movie: "", show: "", anime_show: "", anime_movie: "", watching: "", watchlist: "", franchises: "" },
  trendingCache: new Map(),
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
  rowFilter: null,
  providerFilter: "all",
  providerMap: new Map(),
  providerLoading: new Set(),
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

const VERDICT_DESCRIPTIONS = {
  skip_it: "Not for me",
  timepass: "An easy watch",
  go_for_it: "Worth watching",
  perfection: "A favourite",
};

function meterPanelMarkup({ panelId, verdict }) {
  return `<section class="personal-verdict" id="${panelId}" aria-label="Your verdict">
    <header class="personal-verdict-heading">
      <h2>Your verdict</h2><span class="personal-verdict-eyebrow">PERSONAL RATING</span>
    </header>
    <div class="personal-verdict-options" role="group" aria-label="Choose your verdict">
      ${METER_TIERS.map(key => `<button type="button" class="verdict-choice tier-${key}" data-verdict="${key}" aria-pressed="${verdict === key}">
        <span class="verdict-choice-top"><i class="meter-dot" aria-hidden="true"></i><span class="verdict-check" aria-hidden="true">✓</span></span>
        <strong>${VERDICT_LABELS[key]}</strong><span class="verdict-description">${VERDICT_DESCRIPTIONS[key]}</span>
      </button>`).join("")}
    </div>
    <p class="personal-verdict-note" aria-live="polite" data-verdict-note>${verdict ? "Select your verdict again to clear it." : "How did this one feel?"}</p>
  </section>`;
}

function bindMeterPanel(panel, { getVerdict, onSelect }) {
  if (!panel) return null;
  const buttons = [...panel.querySelectorAll(".verdict-choice")];
  const note = panel.querySelector("[data-verdict-note]");
  const refresh = () => {
    const current = getVerdict();
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.verdict === current)));
    note.textContent = current ? "Select your verdict again to clear it." : "How did this one feel?";
  };
  buttons.forEach(button => button.addEventListener("click", () => {
    onSelect(button.dataset.verdict);
    if (button.isConnected) refresh();
  }));
  refresh();
  return { refresh };
}

const $ = (sel) => document.querySelector(sel);
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const EMPTY_SEARCH_CACHE_TTL_MS = 45 * 1000;

function openUtilityDialog(dialog, target) {
  if (dialog.open) return;
  dialog.classList.remove("hidden");
  dialog.showModal();
  lockPageScroll();
  target?.focus({ preventScroll: true });
}

function wireUtilityDialog(dialog, close, closeAction = () => dialog.close()) {
  close.onclick = closeAction;
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeAction();
  });
  dialog.addEventListener("click", event => {
    if (event.target === dialog) closeAction();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    dialog.classList.add("hidden");
    unlockPageScroll();
  });
}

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
  const card = event.target.closest?.(".modal-card, .modal-drawer, .compact-select-menu");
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
    ["Estimated watch time", `${st.estimated_hours ?? 0}h`],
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

function episodeIsWatched(season, number) {
  return season?.watched_numbers?.includes(number) ?? (number <= (Number(season?.watched_episodes) || 0));
}

function firstUnwatchedEpisode(season) {
  for (let number = 1; number <= Number(season?.total_episodes); number++) {
    if (!episodeIsWatched(season, number)) return number;
  }
  return 1;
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
