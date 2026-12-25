function renderDetailPage(id) {
  stopDetailBackdropSlideshow();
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
  const totalShowEps = isShow ? getTotalEps(item) : 0;
  const watchedShowEps = isShow ? getWatchedEps(item) : 0;
  const seasonsHtml = isShow && item.seasons_data.length > 0
    ? `
      <section class="detail-seasons-wrap">
        <div class="season-section-heading">
          <h2 class="detail-section-title">Seasons &amp; Episodes</h2>
          <span class="season-section-meta">${item.seasons_data.length} ${item.seasons_data.length === 1 ? "season" : "seasons"}${totalShowEps ? ` · ${watchedShowEps} / ${totalShowEps} watched` : ""}</span>
        </div>
        <div class="seasons-box">
          ${item.seasons_data
            .map((s, sIdx) => {
              const isCurrent = s.season === (item.current_season || 1);
              const isCompleted = s.watched_episodes >= s.total_episodes;
              const pct = s.total_episodes ? (s.watched_episodes / s.total_episodes) * 100 : 0;
              return `
              <details class="season-row season-collapse${isCompleted ? " season-completed" : ""}"${isCurrent ? " open" : ""}>
                <summary>
                  <span class="season-number" aria-hidden="true">${String(s.season).padStart(2, "0")}</span>
                  <span class="season-title-wrap">
                    <span class="season-name">${esc(s.name)}</span>
                    <span class="season-subtitle">${s.total_episodes} ${s.total_episodes === 1 ? "episode" : "episodes"}</span>
                  </span>
                  <span class="season-summary-right">
                    <span class="season-episode-count"><strong>${s.watched_episodes} / ${s.total_episodes}</strong><span>watched</span></span>
                    <span class="season-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
                  </span>
                </summary>
                <div class="season-collapse-body">
                  <div class="season-progress" role="progressbar" aria-label="${esc(s.name)} watched episodes" aria-valuemin="0" aria-valuemax="${s.total_episodes}" aria-valuenow="${s.watched_episodes}" style="--season-progress:${pct}%"><span></span></div>
                  <div class="season-actions">
                    <div class="season-stepper" role="group" aria-label="${esc(s.name)} episode progress">
                      <button type="button" class="btn btn-sm season-step-btn" data-season-step="${sIdx}" data-delta="-1" aria-label="Mark one fewer episode watched" ${s.watched_episodes === 0 ? "disabled" : ""}>−</button>
                      <span class="season-step-label"><strong>${s.watched_episodes} / ${s.total_episodes}</strong> watched</span>
                      <button type="button" class="btn btn-sm btn-accent season-step-btn" data-season-step="${sIdx}" data-delta="1" aria-label="Mark next episode watched" ${isCompleted ? "disabled" : ""}>+</button>
                    </div>
                    <button type="button" class="btn btn-sm season-complete-btn" data-season-complete="${sIdx}" ${isCompleted ? "disabled" : ""}>${isCompleted ? "✓ Completed" : "Mark all watched"}</button>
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
        <button type="button" class="detail-hero-chip trailer-chip hidden" id="btn-hero-play" aria-label="Play trailer for ${esc(item.title)}" title="Play trailer"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2v12l10-6z"/></svg>Trailer</button>
        <div class="detail-hero-top-actions">
          <div class="backdrop-slideshow-controls hidden" id="backdrop-slideshow-controls" role="group" aria-label="Backdrop slideshow">
            <button type="button" id="backdrop-slide-prev" aria-label="Previous backdrop">‹</button>
            <span id="backdrop-slide-count" aria-live="polite"></span>
            <button type="button" id="backdrop-slide-next" aria-label="Next backdrop">›</button>
            <button type="button" id="backdrop-slide-toggle" aria-label="Pause backdrop slideshow" aria-pressed="false">Ⅱ</button>
          </div>
          <button type="button" class="detail-hero-chip" id="btn-detail-back">← Back</button>
          <button type="button" class="detail-hero-chip" id="btn-hero-share" title="Copy link to this title">Share</button>
        </div>
      </div>
    </div>
          <div class="detail-cols">
      <div class="detail-main-col">
        <div class="detail-head">
          ${item.poster_url ? `<img class="detail-poster" role="button" tabindex="0" aria-label="View full poster" src="${esc(posterUrlForSize(item.poster_url, "w500"))}" alt="" fetchpriority="high" decoding="async" data-poster-title="${esc(item.title)}" data-poster-category="${esc(CATEGORY_LABELS[item.category] || "Title")}" data-poster-year="${esc(item.year || "")}" />` : `<div class="detail-poster"></div>`}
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
          ${seasonsHtml}
          <section class="detail-extras-section hidden" id="detail-cast-section" aria-label="Cast"></section>
          <section class="detail-extras-section hidden" id="detail-crew-section" aria-label="Crew"></section>
          <section class="detail-extras-section hidden" id="detail-recs-section" aria-label="Similar titles"></section>
        </div>
      </div>
      <aside class="detail-side" aria-label="Actions and where to watch">
        <section class="detail-side-card detail-actions-card" aria-label="Watch and library actions">
          <button type="button" class="detail-side-watch" id="btn-watch-now">${item.playback_time > 10 ? `▶ Resume (${formatDuration(item.playback_time)})` : "▶ Watch"}</button>
          <div class="title-library-controls">
            <div class="title-save-control"><span class="title-control-label">WATCHLIST</span>
              <button type="button" class="title-save-button" data-status-val="plan_to_watch" aria-pressed="${item.status === 'plan_to_watch'}">${item.status === "plan_to_watch" ? "✓ Saved" : "+ Add to Watchlist"}</button>
            </div>
            <label class="title-progress-control"><span>Tracking</span>
              <select id="detail-status" aria-label="Watching progress">
                ${[["none","Not started"],["plan_to_watch","Watchlist"],["watching","Watching"],["completed","Watched"]].map(([value,label]) => `<option value="${value}"${item.status === value ? " selected" : ""}>${label}</option>`).join("")}
              </select>
            </label>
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

  $("#btn-detail-back").onclick = closeDetailPage;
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
  loadDetailBackdropGallery(item);
  loadDetailExtras(item);
  if (isShow && item.seasons_data?.length) {
    const firstOpenSeason = item.seasons_data.find((season) => season.season === (item.current_season || 1)) || item.seasons_data[0];
    if (firstOpenSeason) loadDetailSeasonEpisodes(item, firstOpenSeason.season);
    document.querySelectorAll("#detail-page-body .season-collapse").forEach((row) => {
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
      state.detailReturnTab = statusVal === "plan_to_watch" ? "watchlist" : statusVal === "watching" ? "watching" : item.category;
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
  const saveButton = $("#detail-page-body").querySelector("[data-status-val]");
  const syncStatusButtons = (status) => {
    statusInput.value = status;
    const saved = status === "plan_to_watch";
    saveButton.textContent = saved ? "✓ Saved" : "+ Add to Watchlist";
    saveButton.setAttribute("aria-pressed", String(saved));
  };
  statusInput.addEventListener("change", () => {
    syncStatusButtons(statusInput.value);
    autoSaveDetail();
  });
  saveButton.addEventListener("click", () => {
    syncStatusButtons(statusInput.value === "plan_to_watch" ? "none" : "plan_to_watch");
    autoSaveDetail();
  });

  const refreshSeasonRows = () => {
    $("#detail-page-body").querySelectorAll(".season-row").forEach((row, idx) => {
      const s = workingSeasons[idx];
      if (s) {
        const countText = `${s.watched_episodes} / ${s.total_episodes}`;
        row.querySelector(".season-episode-count strong").textContent = countText;
        const stepCount = row.querySelector(".season-step-label strong");
        if (stepCount) stepCount.textContent = countText;
        const complete = s.watched_episodes >= s.total_episodes;
        row.classList.toggle("season-completed", complete);
        row.querySelector('[data-delta="-1"]').disabled = s.watched_episodes === 0;
        row.querySelector('[data-delta="1"]').disabled = complete;
        const completeButton = row.querySelector("[data-season-complete]");
        completeButton.disabled = complete;
        completeButton.textContent = complete ? "✓ Completed" : "Mark all watched";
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
