function syncStickyHeights() {
  const topbar = document.querySelector(".topbar");
  const controls = document.querySelector("#controls-bar");
  const topH = topbar ? topbar.offsetHeight : 70;
  const controlsH = controls && !controls.classList.contains("hidden") ? controls.offsetHeight : 0;
  document.documentElement.style.setProperty("--topbar-h", `${topH}px`);
  document.documentElement.style.setProperty("--controls-h", `${controlsH}px`);
}

function initEvents() {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches('[role="link"][tabindex="0"]')) {
      event.preventDefault();
      event.target.click();
    }
  });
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
    if (image.classList.contains("detail-poster")) {
      fallback.setAttribute("role", "button");
      fallback.tabIndex = 0;
      fallback.setAttribute("aria-label", "Choose a poster for " + title.textContent);
    }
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
    if (e.target.closest("[data-open-dc]")) {
      history.pushState({ movieListTab: "franchises", movieListMarvelTv: true }, "", "/franchises/dc");
      state.marvelTvOpen = true;
      renderLibrary();
      window.scrollTo(0, 0);
      return;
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
    const genreShortcut = e.target.closest("[data-library-genre]");
    if (genreShortcut) {
      const select = $("#genre-filter");
      select.value = genreShortcut.dataset.libraryGenre;
      select.dispatchEvent(new Event("change"));
      select.focus();
      return;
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
    if (e.target.closest("[data-reset-filters]")) return $("#btn-home-back").click();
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
      switchTabImpl(created.status === "plan_to_watch" ? "watchlist" : created.status === "watching" ? "watching" : created.category);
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
      viewStatsBtn.setAttribute("aria-expanded", String(show));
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

  $("#btn-import-json").onclick = () => $("#input-import-json").click();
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
    clearTimeout(watchState.loadTimer);
    setPlayerLoading("#watch-loading-overlay", false);
    if (watchState.source === "vidrift" && watchState.pendingResumeTime > 5) {
      const frame = $("#watch-frame");
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(
          { type: "vidrift:resume", currentTime: watchState.pendingResumeTime },
          VIDRIFT_ORIGIN
        );
      }
      watchState.pendingResumeTime = 0;
    }
    if (watchState.source === "vidrift" && watchState.findRequest) {
      sendVidriftCommand({ type: "vidrift:get-state" });
      watchFindTimeout();
    }
  });
  $("#btn-watch-fallback").onclick = tryFallbackSource;
  $("#btn-watch-open").onclick = openWatchExternal;
  $("#watch-source-select").onchange = (e) => {
    setWatchSource(e.target.value);
  };
  $("#btn-watch-find-4k").onclick = (event) => {
    watchState.find4k = event.currentTarget.getAttribute("aria-pressed") !== "true";
    event.currentTarget.setAttribute("aria-pressed", String(watchState.find4k));
    localStorage.setItem("watch_find_4k", String(watchState.find4k));
    requestWatchFind();
  };
  $("#watch-audio-preference").onchange = (event) => {
    watchState.audioPreference = event.target.value;
    localStorage.setItem("watch_audio_language", watchState.audioPreference);
    requestWatchFind();
  };
  $("#btn-watch-episodes").onclick = () => toggleWatchEpisodePanel();
  $("#close-watch-episode-panel").onclick = () => toggleWatchEpisodePanel(false);
  $("#btn-watch-theater").onclick = toggleWatchTheater;
  $("#btn-watch-fullscreen").onclick = toggleWatchFullscreen;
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

  function reportExternalProgress({ currentTime, duration, progress, completed, season, episode }) {
    if (!watchState.itemId || duration <= 0) return;
    const pct = Number.isFinite(progress) ? progress : (currentTime / duration) * 100;
    const isCompleted = Boolean(completed) || pct >= 95;
    const payload = {
      currentTime,
      duration,
      progress: pct,
      completed: isCompleted,
      season: season != null ? Number(season) : watchState.season,
      episode: episode != null ? Number(episode) : watchState.episode,
    };
    const timeStr = formatDuration(currentTime);
    const durStr = ` / ${formatDuration(duration)}`;
    $("#watch-sync-status").textContent = isCompleted
      ? `Completed • ${timeStr}${durStr}`
      : `Synced • ${timeStr}${durStr} (${Math.round(pct)}%)`;
    syncPlaybackToServer(payload, isCompleted);
  }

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
      reportExternalProgress({
        currentTime: Number(data.currentTime || 0),
        duration: Number(data.duration || 0),
        progress: data.progress != null ? Number(data.progress) : undefined,
        completed: data.event === "ended",
        season: data.season,
        episode: data.episode,
      });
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
      reportExternalProgress({
        currentTime: Number(data.timestamp || 0),
        duration: Number(data.duration || 0),
        progress: Number(data.progress || 0),
        completed: Number(data.progress || 0) >= 95,
        season: data.season,
        episode: data.episode,
      });
      return;
    }

    if (event.origin === VIDRIFT_ORIGIN || event.origin === "https://embed.vidrift.in") {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (event.source !== $("#watch-frame")?.contentWindow) return;
      if (data.type === "vidrift:exit") {
        closeWatchModal();
        return;
      }
      if (data.type === "vidrift:state") {
        inspectVidriftOptions(data);
        return;
      }
      if (data.type === "vidrift:command-error" && ["quality", "audio", "source", "server"].includes(data.field)) {
        cancelWatchFind();
        setWatchFindStatus("This stream could not apply the requested option. Try another choice in the player.", "missing");
        return;
      }
      if (data.type === "vidrift:progress" || data.type === "vidrift:ended") {
        reportExternalProgress({
          currentTime: Number(data.currentTime || 0),
          duration: Number(data.duration || 0),
          completed: data.type === "vidrift:ended",
          season: data.season,
          episode: data.episode,
        });
      }
      return;
    }

    if (event.origin === VIDARIUM_ORIGIN) {
      const data = event.data;
      if (!data || data.type !== "vidarium") return;
      if (data.event === "close") {
        closeWatchModal();
        return;
      }
      if (["time", "play", "pause", "seeked", "ended"].includes(data.event)) {
        reportExternalProgress({
          currentTime: Number(data.time || 0),
          duration: Number(data.duration || 0),
          completed: data.event === "ended",
          season: data.season,
          episode: data.episode,
        });
      }
      return;
    }

    if (event.origin === FRAMEXTV_ORIGIN) {
      const data = event.data;
      if (!data || typeof data.event !== "string" || !data.event.startsWith("frameXTV:")) return;
      if (["frameXTV:progress", "frameXTV:play", "frameXTV:pause", "frameXTV:ended"].includes(data.event)) {
        reportExternalProgress({
          currentTime: Number(data.currentTime || 0),
          duration: Number(data.duration || 0),
          completed: data.event === "frameXTV:ended",
          season: data.season,
          episode: data.episode,
        });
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
