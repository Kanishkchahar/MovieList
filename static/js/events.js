function syncStickyHeights() {
  const topbar = document.querySelector(".topbar");
  const controls = document.querySelector("#controls-bar");
  const topH = topbar ? topbar.offsetHeight : 70;
  const controlsH = controls && !controls.classList.contains("hidden") ? controls.offsetHeight : 0;
  document.documentElement.style.setProperty("--topbar-h", `${topH}px`);
  document.documentElement.style.setProperty("--controls-h", `${controlsH}px`);
}

function openTitleForm(item = null) {
  const form = $("#manual-add-form");
  form.reset();
  form.dataset.itemId = item?.id || "";
  const category = $("#manual-category");
  const status = $("#manual-status");
  category.closest("label").hidden = Boolean(item);
  status.closest("label").hidden = Boolean(item);
  $("#manual-overview-field").hidden = !item;
  $("#btn-remove-title").hidden = !item;
  $("#manual-modal-title").textContent = item ? "Edit title" : "Add title manually";
  $("#manual-add-error").classList.add("hidden");
  form.querySelector('[type="submit"]').textContent = item ? "Save changes" : "Save to library";
  if (item) {
    for (const key of ["title", "year", "poster_url", "overview"]) form.elements[key].value = item[key] ?? "";
    form.elements.genres.value = (item.genres || []).join(", ");
  }
  form.querySelectorAll("select").forEach(syncCompactSelect);
  category.dispatchEvent(new Event("change"));
  openUtilityDialog($("#manual-modal"), form.elements.title);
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
    if (!(image instanceof HTMLImageElement)) return;
    if (image.id === "watch-title-poster") {
      image.hidden = true;
      return;
    }
    if (image.closest(".watch-episode-art")) {
      image.remove();
      return;
    }
    const featureArt = image.closest(".collection-feature-art");
    if (featureArt) {
      featureArt.remove();
      return;
    }
    if (!image.dataset.posterTitle) return;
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
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      switchTabImpl(btn.dataset.tab);
      window.scrollTo(0, 0);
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
    const franchise = e.target.closest("[data-open-franchise]");
    const franchiseBack = e.target.closest("[data-close-franchise]");
    if ((franchise || franchiseBack) && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (franchiseBack && history.state?.movieListFranchise) {
        history.back();
        return;
      }
      if (franchise) {
        history.pushState({ movieListTab: "franchises", movieListFranchise: true }, "", franchise.pathname);
      } else {
        history.replaceState({ movieListTab: "franchises" }, "", "/franchises");
      }
      renderLibrary();
      window.scrollTo(0, 0);
      document.querySelector(franchise ? "[data-close-franchise]" : "#franchise-query")?.focus({ preventScroll: true });
      return;
    }
    const release = e.target.closest("[data-franchise-release]");
    if (release) return openFranchiseRelease(release);
    const genreShortcut = e.target.closest("[data-library-genre]");
    if (genreShortcut) {
      const select = $("#genre-filter");
      select.value = genreShortcut.dataset.libraryGenre;
      select.dispatchEvent(new Event("change"));
      focusCompactSelect(select);
      return;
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
    if (e.target.closest("[data-reset-filters]")) {
      resetLibraryFilters();
      renderLibrary();
      $("#library-search-input").focus();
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
  $("#library-type").onchange = event => { state.libraryType = event.target.value; renderLibrary(); };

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

  $("#btn-reset-library-filters").onclick = () => {
    resetLibraryFilters({ clearSearch: false });
    renderLibrary();
    focusCompactSelect($("#verdict-filter"));
  };

  $("#sort-select").value = state.sort;
  $("#sort-select").addEventListener("change", (e) => {
    state.sort = e.target.value;
    localStorage.setItem("ml_sort", state.sort);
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

  setupExploreFilters();
  setupExplorePagination();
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
    state.onlineHasMore = false;
    updateOnlinePagination();
    clearTimeout(searchTimer);
    const query = $("#global-search-input").value.trim();
    if (!query) {
      loadTrending();
    } else if (query.length < 2) {
      runOnlineSearch();
    } else {
      const key = exploreSearchPage(query, state.searchType || "all", 1);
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
        updateOnlinePagination();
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
  const manual = $("#manual-modal");
  const form = $("#manual-add-form");
  const updateManualEpisodeFields = () => {
    const category = $("#manual-category").value;
    $("#manual-episode-fields").classList.toggle("hidden", Boolean(form.dataset.itemId) || (category !== "show" && category !== "anime_show"));
  };
  $("#manual-category").addEventListener("change", updateManualEpisodeFields);
  $("#btn-manual-add").onclick = () => openTitleForm();
  wireUtilityDialog(manual, $("#close-manual-modal"));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = Number(form.dataset.itemId);
    const data = new FormData(form);
    const submit = form.querySelector('[type="submit"]');
    const error = $("#manual-add-error");
    const poster = String(data.get("poster_url") || "").trim();
    if (poster && !safeExternalHref(poster) && !poster.startsWith("/assets/") && !poster.startsWith("/uploads/")) {
      error.textContent = "Enter a valid HTTP or HTTPS poster URL.";
      error.classList.remove("hidden");
      return;
    }
    const payload = {
      title: data.get("title"),
      year: data.get("year") ? Number(data.get("year")) : null,
      genres: String(data.get("genres") || "").split(",").map(genre => genre.trim()).filter(Boolean),
    };
    if (id) {
      payload.overview = data.get("overview");
      if (poster) payload.poster_url = poster;
    } else {
      Object.assign(payload, {
        category: data.get("category"), status: data.get("status"), poster_url: poster || null,
        total_seasons: Number(data.get("total_seasons") || 1), total_episodes: Number(data.get("total_episodes") || 1),
      });
    }
    error.classList.add("hidden");
    submit.disabled = true;
    $("#btn-remove-title").disabled = true;
    submit.textContent = "Saving…";
    try {
      const item = await api(id ? "/api/items/" + id : "/api/items", {
        method: id ? "PATCH" : "POST", body: JSON.stringify(payload),
      });
      manual.close();
      await loadAll();
      if (id) {
        if (state.detailId === id) renderDetailPage(id);
      } else openDetailPage(item.id);
      showToast(id ? "Title updated" : 'Added "' + item.title + '"');
    } catch (err) {
      error.textContent = "Could not save title: " + err.message;
      error.classList.remove("hidden");
    } finally {
      submit.disabled = false;
      $("#btn-remove-title").disabled = false;
      submit.textContent = id ? "Save changes" : "Save to library";
    }
  });

  $("#btn-remove-title").onclick = async (event) => {
    const id = Number(form.dataset.itemId);
    const item = state.items.find(entry => entry.id === id);
    if (!item || !confirm('Remove "' + item.title + '" and its watch history from your library?')) return;
    event.currentTarget.disabled = true;
    try {
      await api("/api/items/" + id, { method: "DELETE" });
      manual.close();
      await loadAll();
      if (state.detailId === id) closeDetailPage();
      showToast("Title removed");
    } catch (error) {
      $("#manual-add-error").textContent = error.message;
      $("#manual-add-error").classList.remove("hidden");
    } finally {
      $("#btn-remove-title").disabled = false;
    }
  };

  const settings = $("#settings-modal");
  const stats = $("#stats-modal");
  wireUtilityDialog(settings, $("#close-settings-modal"));
  wireUtilityDialog(stats, $("#close-stats-modal"));
  $("#btn-view-stats").onclick = () => {
    renderStats();
    openUtilityDialog(stats, $("#close-stats-modal"));
  };
  $("#btn-settings").onclick = async () => {
    try {
      const s = await api("/api/settings");
      $("#settings-tmdb-key").value = s.tmdb_api_key || "";
      openUtilityDialog(settings, $("#settings-tmdb-key"));
    } catch (err) {
      showToast(`Could not open settings: ${err.message}`);
    }
  };
  $("#btn-save-settings").onclick = async () => {
    const button = $("#btn-save-settings");
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      await api("/api/settings", {
        method: "POST",
        body: JSON.stringify({ tmdb_api_key: $("#settings-tmdb-key").value.trim() }),
      });
      settings.close();
      state.trendingCache.clear();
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
      const preview = await api("/api/import/preview", { method: "POST", body: text });
      const summary = preview.imported + " new · " + preview.duplicates + " already in library · " + preview.invalid + " invalid";
      $("#backup-status").textContent = summary;
      if (!preview.imported || !confirm("Import backup? " + summary)) return;
      const res = await api("/api/import", { method: "POST", body: text });
      await loadAll();
      $("#backup-status").textContent = res.imported + " imported · " + res.duplicates + " duplicates skipped · " + res.invalid + " invalid";
    } catch (err) {
      showToast(`Could not import backup: ${err.message}`);
    } finally {
      e.target.value = "";
    }
  };

  wireUtilityDialog($("#trailer-modal"), $("#close-trailer-modal"), closeTrailerModal);
  $("#btn-trailer-reload").onclick = reloadTrailerFrame;
  $("#btn-trailer-theater").onclick = toggleTrailerTheater;
  $("#btn-trailer-fullscreen").onclick = toggleTrailerFullscreen;
  $("#trailer-frame").addEventListener("load", () => {
    clearTimeout(trailerState.loadTimer);
    setPlayerLoading("#trailer-loading-overlay", false);
    $("#trailer-status").textContent = "Trailer embed · use YouTube if it does not play";
  });
  $("#trailer-frame").addEventListener("error", () => {
    clearTimeout(trailerState.loadTimer);
    setPlayerLoading("#trailer-loading-overlay", false);
    $("#trailer-status").textContent = "Trailer could not load. Try YouTube.";
  });

  $("#close-watch-modal").onclick = closeWatchModal;
  $("#watch-modal").addEventListener("cancel", (event) => {
    event.preventDefault();
    closeWatchModal();
  });
  $("#btn-watch-reload").onclick = reloadWatchFrame;
  $("#btn-watch-options").onclick = () => toggleWatchOptions();
  $("#close-watch-options").onclick = () => toggleWatchOptions(false);
  $("#btn-watch-save-watchlist").onclick = async () => {
    const entry = watchState.externalItem;
    const btn = $("#btn-watch-save-watchlist");
    if (!entry || !btn) return;
    const request = watchOpenRequest;
    const saved = await addExternalTitle(entry, "plan_to_watch", btn);
    if (saved?.id && request === watchOpenRequest && watchState.externalItem === entry) {
      watchState.itemId = saved.id;
      watchState.externalItem = null;
      watchState.seasons = getWatchSeasonsList(saved).map((s) => ({ ...s }));
      btn.classList.add("hidden");
      $("#btn-watch-episodes").classList.toggle("hidden", !watchState.isShow);
      if (!$("#watch-episode-panel").classList.contains("hidden")) renderWatchEpisodePanel();
      $("#watch-sync-status").textContent = "Added to Watchlist";
      flushWatchProgress();
      showToast(`Saved "${saved.title}" to Watchlist`);
      if (document.activeElement === btn) focusCompactSelect($("#watch-source-select"));
    }
  };
  $("#btn-watch-recovery-reload").onclick = reloadWatchFrame;
  $("#btn-watch-recovery-next").onclick = tryFallbackSource;
  window.addEventListener("pagehide", flushWatchProgress);
  $("#btn-watch-auto").onclick = toggleWatchAuto;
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
  $("#btn-watch-find-stream").onclick = requestWatchFind;
  $("#watch-audio-preference").onchange = (event) => {
    watchState.audioPreference = event.target.value;
    localStorage.setItem("watch_audio_language", watchState.audioPreference);
    requestWatchFind();
  };
  $("#btn-watch-episodes").onclick = () => toggleWatchEpisodePanel();
  $("#close-watch-episode-panel").onclick = () => {
    toggleWatchEpisodePanel(false);
    $("#btn-watch-episodes").focus();
  };
  $("#btn-watch-theater").onclick = toggleWatchTheater;
  $("#btn-watch-fullscreen").onclick = toggleWatchFullscreen;
  document.addEventListener("fullscreenchange", syncWatchFullscreenControl);
  $("#btn-watch-prev-ep").onclick = () => stepWatchEpisode(-1);
  $("#btn-watch-next-ep").onclick = () => stepWatchEpisode(1);
  $("#watch-season-select").onchange = (e) => {
    watchState.season = Number(e.target.value) || 1;
    watchState.episode = 1;
    playWatchEpisode();
  };
  $("#watch-episode-select").onchange = (e) => {
    watchState.episode = Number(e.target.value) || 1;
    playWatchEpisode();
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
    if (!$("#watch-modal").open || event.source !== $("#watch-frame").contentWindow) return;
    if (!WATCH_SOURCE_ORIGINS[watchState.source]?.includes(event.origin)) return;
    if (watchState.source === "vidy") {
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
      recordWatchProgress({
        currentTime: data.currentTime,
        duration: data.duration,
        progress: data.progress != null ? Number(data.progress) : undefined,
        completed: data.event === "ended",
        isPlayback: data.event === "timeupdate",
        season: data.season,
        episode: data.episode,
      });
      return;
    }

    if (watchState.source === "videasy") {
      let data = event.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== "object" || data.timestamp == null) return;
      recordWatchProgress({
        currentTime: data.timestamp,
        duration: data.duration,
        progress: data.progress != null ? Number(data.progress) : undefined,
        isPlayback: true,
        season: data.season,
        episode: data.episode,
      });
      return;
    }

    if (watchState.source === "vidrift") {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      watchState.vidriftOrigin = event.origin;
      if (data.type === "vidrift:exit") {
        closeWatchModal();
        return;
      }
      if (data.type === "vidrift:state") {
        inspectVidriftOptions(data);
        return;
      }
      if (data.type === "vidrift:command-error") {
        handleVidriftFindError(data);
        return;
      }
      if (data.type === "vidrift:episode") {
        followWatchEpisode(data);
        return;
      }
      if (data.type === "vidrift:wont-play" || data.type === "vidrift:unreleased") {
        handleWatchSourceFailure(data.type === "vidrift:unreleased"
          ? "VidRift says this title or episode hasn’t been released yet."
          : "VidRift couldn’t play this stream. Reload or try another source.");
        return;
      }
      if (["vidrift:progress", "vidrift:paused", "vidrift:ended"].includes(data.type)) {
        if (data.type === "vidrift:progress") resumeVidriftFind();
        recordWatchProgress({
          currentTime: data.currentTime,
          duration: data.duration,
          completed: data.type === "vidrift:ended",
          paused: data.type === "vidrift:paused",
          isPlayback: data.type === "vidrift:progress" && data.paused !== true,
          season: data.season,
          episode: data.episode,
        });
      }
      return;
    }

    if (watchState.source === "vidarium") {
      const data = event.data;
      if (!data || data.type !== "vidarium") return;
      if (data.event === "close") {
        closeWatchModal();
        return;
      }
      if (["time", "play", "pause", "seeked", "ended"].includes(data.event)) {
        recordWatchProgress({
          currentTime: data.time,
          duration: data.duration,
          completed: data.event === "ended",
          paused: data.event === "pause",
          isPlayback: data.event === "time" || data.event === "play",
          season: data.season,
          episode: data.episode,
        });
      }
      return;
    }

    if (watchState.source === "framextv") {
      const data = event.data;
      if (!data || typeof data.event !== "string" || !data.event.startsWith("frameXTV:")) return;
      if (data.event === "frameXTV:episodechange") {
        followWatchEpisode(data);
        return;
      }
      if (["frameXTV:progress", "frameXTV:play", "frameXTV:pause", "frameXTV:ended"].includes(data.event)) {
        recordWatchProgress({
          currentTime: data.currentTime,
          duration: data.duration,
          completed: data.event === "frameXTV:ended",
          paused: data.event === "frameXTV:pause",
          isPlayback: data.event === "frameXTV:progress" || data.event === "frameXTV:play",
          season: data.season,
          episode: data.episode,
        });
      }
      return;
    }

    if (watchState.source !== "cinelite") return;
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "CINELITE_EXIT_PLAYER") {
      closeWatchModal();
      return;
    }

    if (data.type === "CINELITE_PLAYBACK_PROGRESS" && data.payload) {
      const p = data.payload;
      recordWatchProgress({
        currentTime: p.currentTime, duration: p.duration, progress: p.progress != null ? Number(p.progress) : undefined,
        season: p.season, episode: p.episode, completed: p.completed, paused: p.paused,
        isPlayback: !p.completed && p.paused !== true,
      });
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
      if (key === "f") {
        e.preventDefault();
        toggleWatchFullscreen();
        return;
      }
      if (!$("#watch-modal-card").classList.contains("is-expanded")) {
        if (key === "t") {
          e.preventDefault();
          toggleWatchTheater();
          return;
        }
        if (key === "e" && watchState.isShow) {
          e.preventDefault();
          toggleWatchEpisodePanel();
          return;
        }
        if ((key === "[" || key === "]") && watchState.isShow) {
          e.preventDefault();
          stepWatchEpisode(key === "[" ? -1 : 1);
          return;
        }
      }
    }
    if (e.key === "Escape") {
      if (watchOpen && CSS.supports("selector(select:open)") && $("#watch-modal select:open")) return;
      if (!$("#watch-modal").classList.contains("hidden")) {
        if (document.fullscreenElement === $("#watch-stage") || $("#watch-modal-card").classList.contains("is-expanded")) {
          e.preventDefault();
          toggleWatchFullscreen();
        } else if (!$("#watch-options").hidden || !$("#watch-episode-panel").classList.contains("hidden")) {
          e.preventDefault();
          if (!$("#watch-options").hidden) toggleWatchOptions(false);
          else toggleWatchEpisodePanel(false);
        } else {
          closeWatchModal();
        }
      } else if (document.querySelector(".utility-dialog[open], #poster-viewer[open]")) {
        return;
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
      } else if (state.page === "search") {
        $("#global-search-input").focus();
      } else {
        switchTabImpl("search");
      }
    }
  });

  window.addEventListener("popstate", syncPageFromLocation);
  window.addEventListener("resize", () => updateTabIndicator(true));
  document.fonts?.ready?.then(() => updateTabIndicator(true));
}
