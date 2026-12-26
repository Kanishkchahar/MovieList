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

let exploreScrollObserver;
let nextExplorePage;
const MAX_EMPTY_EXPLORE_PAGES = 2;

function canAutoLoadExplore() {
  return state.page === "search" && state.tab === "search" && state.onlinePage > 0 &&
    state.onlineHasMore && !state.onlineLoadingMore && !state.onlineMoreError &&
    state.onlineEmptyPages < MAX_EMPTY_EXPLORE_PAGES;
}

function setupExplorePagination() {
  const footer = $("#online-pagination");
  if ("IntersectionObserver" in window) {
    exploreScrollObserver = new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting) && canAutoLoadExplore()) loadMoreOnlineResults();
    }, { rootMargin: "0px 0px 960px 0px" });
  }
  $("#btn-load-more-online").onclick = () => {
    state.onlineEmptyPages = 0;
    loadMoreOnlineResults();
  };
}

function updateOnlinePagination() {
  const footer = $("#online-pagination");
  const button = $("#btn-load-more-online");
  const manual = !exploreScrollObserver || state.onlineMoreError || state.onlineEmptyPages >= MAX_EMPTY_EXPLORE_PAGES;
  button.classList.toggle("hidden", !state.onlineHasMore);
  button.classList.toggle("online-pagination-shortcut", !manual);
  button.disabled = state.onlineLoadingMore;
  button.textContent = state.onlineMoreError ? "Retry loading titles" : "Load more titles";

  const finished = !state.onlineHasMore && state.onlinePage > 1 && state.onlineResults.length;
  const message = state.onlineLoadingMore ? "Loading more titles…"
    : state.onlineMoreError ? "Couldn’t load more titles."
    : finished ? "You’ve reached the end of these results."
    : state.onlineHasMore ? (manual ? "" : "Scroll for more titles") : "";
  $("#online-pagination-status").textContent = message;
  footer.hidden = !state.onlineHasMore && !finished;
  exploreScrollObserver?.unobserve(footer);
  if (exploreScrollObserver && canAutoLoadExplore()) {
    prepareNextExplorePage();
    exploreScrollObserver.observe(footer);
  }
}

function showCatalogNotice(message = "") {
  $("#online-catalog-notice").hidden = !message;
  $("#online-catalog-message").textContent = message;
}

function searchLoading(message) {
  showCatalogNotice();
  const container = $("#online-search-results");
  state.onlineResults = [];
  state.onlinePage = 0;
  state.onlineHasMore = false;
  state.onlineLoadingMore = false;
  state.onlineMoreError = false;
  state.onlineEmptyPages = 0;
  $("#online-search-status").textContent = message;
  container.setAttribute("aria-busy", "true");
  container.innerHTML = Array.from({ length: 12 }, () =>
    '<article class="poster-card online-poster-card online-skeleton" aria-hidden="true"><div class="poster-card-art"></div><div class="poster-card-text"><i class="skeleton-line"></i><i class="skeleton-line short"></i></div></article>'
  ).join("");
  updateOnlinePagination();
}

function onlineResultHtml(r, idx) {
  const savedPoster = state.items.find(item => item.external_source === r.external_source && String(item.external_id) === String(r.external_id));
  if (savedPoster?.poster_url) r = { ...r, poster_url: savedPoster.poster_url };

  const dup = r.already_in_library;
  const category = CATEGORY_LABELS[r.category] || "Title";
  const episodeCount = r.total_episodes > 1 ? ` · ${r.total_episodes} eps` : "";
  const meta = [category, r.year].filter(Boolean).join(" · ") + episodeCount;
  const poster = r.poster_url
    ? `<img class="poster-card-img" src="${esc(posterUrlForSize(r.poster_url))}" alt="" data-poster-title="${esc(r.title)}" data-poster-category="${esc(category)}" data-poster-year="${esc(r.year || "")}" loading="${idx < 6 ? "eager" : "lazy"}" decoding="async" />`
    : `<div class="poster-card-fallback" aria-hidden="true"><span class="poster-fallback-cat">${esc(category)}</span><span class="poster-fallback-title">${esc(r.title)}</span><span class="poster-fallback-year">${esc(r.year || "")}</span></div>`;
  const opener = dup
    ? `data-open="${dup.id}" role="link" tabindex="0" aria-label="Open ${esc(r.title)}"`
    : `data-preview-online="${idx}" role="link" tabindex="0" aria-label="View details for ${esc(r.title)}"`;
  const adding = state.addingResults.has(onlineResultKey(r));
  const actions = dup
    ? `<span class="card-saved" role="img" aria-label="Saved in ${dup.status === 'plan_to_watch' ? 'Watchlist' : 'Library'}" title="Saved in ${dup.status === 'plan_to_watch' ? 'Watchlist' : 'Library'}">✓</span>`
    : `<button type="button" class="btn btn-sm card-save" data-add-online="${idx}" data-add-status="plan_to_watch" aria-label="Add ${esc(r.title)} to Watchlist" title="Add to Watchlist" ${adding ? "disabled" : ""}><span aria-hidden="true">${adding ? "…" : "+"}</span></button>`;
  return `<article class="poster-card online-poster-card">
      <div class="poster-card-media">
        <div class="poster-card-art" ${opener}>${poster}</div>
        <div class="poster-corner-action">${actions}</div>
      </div>
      <div class="poster-card-text">
        <div class="poster-card-title" title="${esc(r.title)}">${esc(r.title)}</div>
        <div class="poster-card-meta"><span>${esc(meta)}</span></div>
      </div>
    </article>`;
}

function updateExploreResultCount(visibleCount = state.onlineResults.length) {
  const total = state.onlineResults.length;
  if (!total) return;
  $("#online-search-status").textContent = visibleCount < total
    ? `${visibleCount} of ${total} titles`
    : `${total} ${total === 1 ? "title" : "titles"}`;
}

const EXPLORE_FILTERS = [
  ["country", "exploreCountry", "all"],
  ["language", "exploreLanguage", "all"],
  ["year", "exploreYear", "all"],
  ["sort", "exploreSort", "popular"],
];

function setExploreCategory(type) {
  state.searchType = type;
  document.querySelectorAll("#search-type-pills [data-search-type]").forEach(button => {
    const selected = button.dataset.searchType === type;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  renderLocalSearch();
}

function setupExploreFilters() {
  for (const [filter, type, upperCase] of [["country", "region", true], ["language", "language", false]]) {
    const names = new Intl.DisplayNames(["en"], { type, fallback: "none" });
    const options = [];
    for (const first of "abcdefghijklmnopqrstuvwxyz") {
      for (const second of "abcdefghijklmnopqrstuvwxyz") {
        const code = upperCase ? (first + second).toUpperCase() : first + second;
        const canonical = upperCase ? new Intl.Locale(`und-${code}`).region : Intl.getCanonicalLocales(code)[0];
        if (canonical !== code) continue;
        const label = code === "tw" ? "Twi" : names.of(code);
        if (label && !["ZZ", "xx"].includes(code)) options.push({ code, label });
      }
    }
    options.sort((a, b) => a.label.localeCompare(b.label));
    $(`#explore-${filter}-filter`).insertAdjacentHTML("beforeend", options.map(({ code, label }) =>
      `<option value="${code}">${esc(label)}</option>`
    ).join(""));
  }
  const latest = new Date().getFullYear() + 5;
  const firstReleaseYear = 1878;
  const years = Array.from({ length: latest - firstReleaseYear + 1 }, (_, i) => latest - i);
  $("#explore-year-filter").insertAdjacentHTML("beforeend", years.map((year) =>
    `<option value="${year}">${year}</option>`
  ).join(""));

  for (const [filter, key] of EXPLORE_FILTERS) {
    $(`#explore-${filter}-filter`).addEventListener("change", (event) => {
      state[key] = event.target.value;
      applyExploreFilters(filter === "sort");
    });
  }
  $("#search-type-pills").onclick = event => {
    const button = event.target.closest("[data-search-type]");
    if (!button || button.dataset.searchType === state.searchType) return;
    setExploreCategory(button.dataset.searchType);
    applyExploreFilters();
  };
  $("#btn-reset-explore-filters").onclick = () => {
    for (const [filter, key, defaultValue] of EXPLORE_FILTERS) {
      if (filter === "sort") continue;
      state[key] = defaultValue;
      setCompactSelectValue($(`#explore-${filter}-filter`), defaultValue);
    }
    setExploreCategory("all");
    applyExploreFilters();
    focusCompactSelect($("#explore-country-filter"));
  };
  $("#btn-retry-catalog").onclick = () => {
    if ($("#global-search-input").value.trim()) runOnlineSearch();
    else loadTrending();
  };
}

function exploreCatalogParams() {
  const params = new URLSearchParams();
  for (const [filter, key, defaultValue] of EXPLORE_FILTERS) {
    if (state[key] !== defaultValue) params.set(filter, state[key]);
  }
  return params;
}

function applyExploreFilters(previewSort = false) {
  const options = exploreCatalogParams();
  options.delete("sort");
  const count = options.size + Number(state.searchType !== "all");
  $("#btn-reset-explore-filters").disabled = count === 0;
  $("#btn-explore-filters").textContent = count ? "Filters (" + count + ")" : "Filters";
  if (!$("#global-search-input").value.trim()) loadTrending({ previewSort });
  else runOnlineSearch();
}

function sortedExploreMatches(results, sort) {
  if (sort === "title") results.sort((a, b) => a.item.title.localeCompare(b.item.title));
  if (sort === "year_desc") results.sort((a, b) => (b.item.year || 0) - (a.item.year || 0) || a.item.title.localeCompare(b.item.title));
  if (sort === "year_asc") results.sort((a, b) => (a.item.year || 9999) - (b.item.year || 9999) || a.item.title.localeCompare(b.item.title));
  return results;
}

function renderOnlineResults(emptyMessage = "No online results found. Try another title or category.") {
  const container = $("#online-search-results");
  container.removeAttribute("aria-busy");
  $("#tmdb-key-hint").hidden = state.hasTmdbKey || !["all", "movie", "show"].includes(state.searchType);
  const visible = sortedExploreMatches(
    state.onlineResults.map((item, index) => ({ item, index })),
    state.exploreSort,
  );
  updateExploreResultCount(visible.length);
  $("#online-sort-scope").hidden = state.exploreSort === "popular" || !state.onlineHasMore || !visible.length;
  if (!visible.length) {
    const message = state.onlineHasMore ? "This batch has no matches. More results are available." : emptyMessage;
    container.innerHTML = '<div class="search-empty-state"><strong>' + esc(message) + '</strong></div>';
  } else {
    container.innerHTML = visible.map(({ item, index }) => onlineResultHtml(item, index)).join("");
  }
  updateOnlinePagination();
}

function appendOnlineResults(results, startIndex) {
  const container = $("#online-search-results");
  if (!startIndex) {
    renderOnlineResults();
    return;
  }

  if (state.exploreSort === "popular") {
    container.insertAdjacentHTML("beforeend", results.map((item, offset) => onlineResultHtml(item, startIndex + offset)).join(""));
  } else if (results.length) {
    // Insert new cards into the sorted grid so existing cards keep their focus and images.
    const sorted = sortedExploreMatches(state.onlineResults.map((item, index) => ({ item, index })), state.exploreSort);
    let existing = container.firstElementChild;
    let newCards = [];
    for (const { item, index } of sorted) {
      if (index >= startIndex) {
        newCards.push(onlineResultHtml(item, index));
      } else {
        if (newCards.length) {
          existing.insertAdjacentHTML("beforebegin", newCards.join(""));
          newCards = [];
        }
        existing = existing.nextElementSibling;
      }
    }
    if (newCards.length) container.insertAdjacentHTML("beforeend", newCards.join(""));
  }
  updateExploreResultCount();
  $("#online-sort-scope").hidden = state.exploreSort === "popular" || !state.onlineHasMore;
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

function exploreSearchPage(query, type, page, params = exploreCatalogParams()) {
  const values = new URLSearchParams(params);
  values.set("q", query);
  values.set("type", type);
  values.set("page", page);
  return "/api/search/online?" + values;
}

function exploreBrowsePage(type, page, params = exploreCatalogParams()) {
  const query = new URLSearchParams(params);
  query.set("type", type);
  query.set("page", page);
  return "/api/trending?" + query;
}

const EXPLORE_FILTERS_NOT_APPLIED = "The MovieList server didn’t apply these filters. Restart it to load the Explore update.";

function requireExploreFilters(data, params) {
  for (const [filter, value] of params) {
    if (data.applied_filters?.[filter] !== value) throw new Error(EXPLORE_FILTERS_NOT_APPLIED);
  }
}

function rememberExploreBrowsePage(key) {
  state.trendingCache.set(key, {
    results: state.onlineResults, hasTmdbKey: state.hasTmdbKey, page: state.onlinePage,
    hasMore: state.onlineHasMore, savedAt: Date.now(),
  });
  if (state.trendingCache.size > 30) state.trendingCache.delete(state.trendingCache.keys().next().value);
}

async function loadTrending({ previewSort = false } = {}) {
  if (state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim()) return;
  state.searchController?.abort();
  state.searchController = null;
  state.loadMoreController?.abort();
  state.loadMoreController = null;
  state.onlineLoadingMore = false;
  state.onlineMoreError = false;
  state.onlineEmptyPages = 0;
  const type = state.searchType || "all";
  const requestId = ++state.searchRequestId;
  const params = exploreCatalogParams();
  const browseKey = exploreBrowsePage(type, 1, params);
  showCatalogNotice();
  const discover = params.size > 0;
  $("#online-section-title").textContent = discover ? "Discover titles" : "Trending this week";

  const cached = state.trendingCache.get(browseKey);
  const emptyMessage = () => discover && (state.hasTmdbKey || !["all", "movie", "show"].includes(type))
    ? "No titles match these filters."
    : noResultsMessage(state.hasTmdbKey, type, true);
  if (cached && Date.now() - cached.savedAt < SEARCH_CACHE_TTL_MS) {
    state.trendingCache.delete(browseKey);
    state.trendingCache.set(browseKey, cached);
    state.onlineResults = cached.results;
    state.hasTmdbKey = cached.hasTmdbKey;
    state.onlinePage = cached.page || 1;
    state.onlineHasMore = Boolean(cached.hasMore);
    $("#online-search-status").textContent = state.onlineResults.length ? "" : "0 titles";
    renderOnlineResults(emptyMessage());
    return;
  }

  const controller = new AbortController();
  state.searchController = controller;
  const showingPreview = previewSort && state.onlineResults.length > 0;
  if (showingPreview) {
    state.onlineHasMore = false;
    renderOnlineResults();
    $("#online-search-status").textContent = "Updating catalog order…";
    $("#online-search-results").setAttribute("aria-busy", "true");
  } else {
    searchLoading(discover ? "Applying filters…" : "Loading popular titles…");
  }
  try {
    const data = await api(browseKey, { signal: controller.signal });
    if (requestId !== state.searchRequestId || state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim()) return;
    requireExploreFilters(data, params);
    state.onlineResults = data.results || [];
    state.hasTmdbKey = data.has_tmdb_key;
    state.onlinePage = data.page || 1;
    state.onlineHasMore = Boolean(data.has_more);
    if (data.unavailable?.length) showCatalogNotice("Some catalogs could not load: " + data.unavailable.join(", ") + ".");
    else if (state.onlineResults.length) rememberExploreBrowsePage(browseKey);
    $("#online-search-status").textContent = state.onlineResults.length ? "" : "0 titles";
    renderOnlineResults(emptyMessage());
  } catch (error) {
    if (controller.signal.aborted || requestId !== state.searchRequestId) return;
    if (error.message === EXPLORE_FILTERS_NOT_APPLIED) {
      state.onlineResults = [];
      state.onlinePage = 0;
      state.onlineHasMore = false;
      $("#online-search-status").textContent = "Filters unavailable";
      renderOnlineResults(EXPLORE_FILTERS_NOT_APPLIED);
      return;
    }
    if (showingPreview) {
      $("#online-search-results").removeAttribute("aria-busy");
      $("#online-search-status").textContent = "Couldn’t refresh order. Showing loaded titles.";
    } else {
      $("#online-search-status").textContent = "Could not load titles";
      renderOnlineResults("Explore is unavailable right now.");
      showCatalogNotice("Try the same filters again.");
    }
  }
}

async function runOnlineSearch() {
  if (state.tab !== "search" || state.page !== "search") return;
  const q = $("#global-search-input").value.trim();
  if (!q) return loadTrending();
  showCatalogNotice();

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
  const params = exploreCatalogParams();
  const cacheKey = exploreSearchPage(q, type, 1, params);
  const requestId = ++state.searchRequestId;
  state.searchController?.abort();
  state.searchController = null;
  state.loadMoreController?.abort();
  state.loadMoreController = null;
  state.onlinePage = 0;
  state.onlineHasMore = false;
  state.onlineLoadingMore = false;
  state.onlineMoreError = false;
  state.onlineEmptyPages = 0;
  const cached = state.searchCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < cached.ttlMs) {
    state.onlineResults = cached.results;
    state.hasTmdbKey = cached.hasTmdbKey;
    state.onlinePage = cached.page || 1;
    state.onlineHasMore = Boolean(cached.hasMore);
    $("#online-section-title").textContent = "Online results";
    $("#online-search-status").textContent = `${state.onlineResults.length} results`;
    renderOnlineResults(noResultsMessage(state.hasTmdbKey, type));
    return;
  }

  const controller = new AbortController();
  state.searchController = controller;
  renderLocalSearch();
  $("#online-section-title").textContent = "Online results";
  searchLoading("Searching TMDB and Tenrai...");
  try {
    const data = await api(cacheKey, { signal: controller.signal });
    if (requestId !== state.searchRequestId || state.tab !== "search" || state.page !== "search" || $("#global-search-input").value.trim() !== q) return;
    requireExploreFilters(data, params);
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
    $("#online-search-status").textContent = state.onlineResults.length + (state.onlineResults.length === 1 ? " result" : " results");
    renderOnlineResults(noResultsMessage(state.hasTmdbKey, type));
  } catch (err) {
    if (controller.signal.aborted || requestId !== state.searchRequestId) return;
    $("#online-search-status").textContent = "Search failed: " + err.message;
    renderOnlineResults("Search is unavailable right now.");
    showCatalogNotice("Try the same search again.");
  }
}

function prepareNextExplorePage() {
  const page = state.onlinePage + 1;
  const requestId = state.searchRequestId;
  if (nextExplorePage?.page === page && nextExplorePage.requestId === requestId &&
      nextExplorePage.controller === state.loadMoreController) {
    return nextExplorePage;
  }

  const query = $("#global-search-input").value.trim();
  const type = state.searchType || "all";
  const params = exploreCatalogParams();
  const url = query ? exploreSearchPage(query, type, page, params) : exploreBrowsePage(type, page, params);
  const controller = new AbortController();
  // Keep one page ready without changing the grid or announcing background loading.
  const response = api(url, { signal: controller.signal }).then(data => ({ data }), error => ({ error }));
  state.loadMoreController = controller;
  nextExplorePage = { page, requestId, query, type, params, controller, response };
  return nextExplorePage;
}

async function loadMoreOnlineResults() {
  if (!state.onlineHasMore || state.onlineLoadingMore || state.tab !== "search" || state.page !== "search") return;
  const { page, requestId, query, type, params, controller, response } = prepareNextExplorePage();
  state.onlineLoadingMore = true;
  state.onlineMoreError = false;
  updateOnlinePagination();

  try {
    const { data, error } = await response;
    if (controller.signal.aborted || requestId !== state.searchRequestId || state.page !== "search" ||
        $("#global-search-input").value.trim() !== query) return;
    if (error) throw error;
    requireExploreFilters(data, params);

    const existing = new Set(state.onlineResults.map(onlineResultKey));
    const additions = (data.results || []).filter((item) => {
      const key = onlineResultKey(item);
      if (existing.has(key)) return false;
      existing.add(key);
      return true;
    });
    const startIndex = state.onlineResults.length;
    state.onlineResults = state.onlineResults.concat(additions);
    state.onlinePage = data.page || page;
    state.onlineHasMore = Boolean(data.has_more) && state.onlinePage < 500;
    state.onlineEmptyPages = additions.length ? 0 : state.onlineEmptyPages + 1;
    state.hasTmdbKey = data.has_tmdb_key;
    state.onlineMoreError = false;
    appendOnlineResults(additions, startIndex);

    if (data.unavailable?.length) {
      showCatalogNotice("Some catalogs could not load: " + data.unavailable.join(", ") + ".");
      if (!query) state.trendingCache.delete(exploreBrowsePage(type, 1, params));
    } else if (query) {
      const cacheKey = exploreSearchPage(query, type, 1, params);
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
      rememberExploreBrowsePage(exploreBrowsePage(type, 1, params));
    }
  } catch (error) {
    if (controller.signal.aborted || requestId !== state.searchRequestId) return;
    if (error.message === EXPLORE_FILTERS_NOT_APPLIED) {
      state.onlineHasMore = false;
      $("#online-search-status").textContent = EXPLORE_FILTERS_NOT_APPLIED;
    } else {
      state.onlineMoreError = true;
    }
  } finally {
    if (nextExplorePage?.controller === controller) nextExplorePage = null;
    if (state.loadMoreController === controller) {
      state.loadMoreController = null;
      state.onlineLoadingMore = false;
      updateOnlinePagination();
    }
  }
}
