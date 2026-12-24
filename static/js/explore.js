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

function renderOnlineResults(emptyMessage = "No online results found. Try another title or category.") {
  const container = $("#online-search-results");
  container.removeAttribute("aria-busy");
  refreshExploreYearOptions();
  const visible = state.onlineResults.map((item, index) => ({ item, index })).filter(({ item }) => {
    const meta = state.onlineMeta.get(onlineResultKey(item)) || {};
    const countryMatch = state.exploreCountry === "all" || (meta.country || "").split(", ").includes(state.exploreCountry);
    const languageMatch = state.exploreLanguage === "all" || (meta.language || "").split(", ").includes(state.exploreLanguage);
    const yearMatch = state.exploreYear === "all" || String(item.year || "") === state.exploreYear;
    return countryMatch && languageMatch && yearMatch;
  });
  if (state.exploreSort === "title") visible.sort((a, b) => a.item.title.localeCompare(b.item.title));
  if (state.exploreSort === "year_desc") visible.sort((a, b) => (b.item.year || 0) - (a.item.year || 0) || a.item.title.localeCompare(b.item.title));
  if (state.exploreSort === "year_asc") visible.sort((a, b) => (a.item.year || 9999) - (b.item.year || 9999) || a.item.title.localeCompare(b.item.title));
  updateExploreFilterOptions();
  queueExploreMetadata();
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

function topExploreFilterOptions(counts, selected) {
  const values = new Set(counts.keys());
  if (selected && selected !== "all") values.add(selected);
  return [...values].sort((a, b) => a.localeCompare(b));
}

let metadataTimer;
let metadataWorkers = 0;
let filterUpdateTimer;

function queueExploreMetadata(delay = 600) {
  clearTimeout(metadataTimer);
  metadataTimer = setTimeout(() => {
    while (metadataWorkers < 3 && nextMetadataItem()) loadExploreMetadata();
  }, delay);
}

function nextMetadataItem() {
  if (state.page !== "search") return null;
  return state.onlineResults.find(item => {
    const key = onlineResultKey(item);
    return !state.onlineMeta.has(key) && !state.onlineMetaLoading.has(key);
  });
}

async function loadExploreMetadata() {
  metadataWorkers++;
  try {
    let item;
    while ((item = nextMetadataItem())) {
      const key = onlineResultKey(item);
      state.onlineMetaLoading.add(key);
      try {
        const params = new URLSearchParams({ source: item.external_source, id: item.external_id, title: item.title, category: item.category });
        const meta = await api("/api/explore/extras?" + params);
        state.onlineMeta.set(key, { country: meta.country || "", language: meta.language || "" });
      } catch {
        state.onlineMeta.set(key, {});
      } finally {
        state.onlineMetaLoading.delete(key);
      }
      if (!filterUpdateTimer) filterUpdateTimer = setTimeout(() => {
        filterUpdateTimer = null;
        if (state.page !== "search") return;
        if (state.exploreCountry !== "all" || state.exploreLanguage !== "all") renderOnlineResults();
        else updateExploreFilterOptions();
      }, 200);
    }
  } finally {
    metadataWorkers--;
  }
}

function updateExploreFilterOptions() {
  const countries = new Map();
  const languages = new Map();
  for (const item of state.onlineResults) {
    const meta = state.onlineMeta.get(onlineResultKey(item)) || {};
    (meta.country || "").split(", ").filter(Boolean).forEach((value) => countries.set(value, (countries.get(value) || 0) + 1));
    (meta.language || "").split(", ").filter(Boolean).forEach(value => languages.set(value, (languages.get(value) || 0) + 1));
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
}

function appendOnlineResults(results, startIndex, emptyMessage) {
  const container = $("#online-search-results");
  container.removeAttribute("aria-busy");
  if (startIndex && state.exploreCountry === "all" && state.exploreLanguage === "all" &&
      state.exploreYear === "all" && !["title", "year_desc", "year_asc"].includes(state.exploreSort)) {
    container.insertAdjacentHTML("beforeend", results.map((item, offset) => onlineResultHtml(item, startIndex + offset)).join(""));
    refreshExploreYearOptions();
    queueExploreMetadata();
    updateOnlinePagination();
    return;
  }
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
