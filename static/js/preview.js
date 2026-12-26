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
      const opener = btn.closest(".poster-card")?.querySelector(".poster-card-art");
      if (opener) {
        for (const attr of ["data-preview-rec", "data-preview-credit", "data-preview-online"]) opener.removeAttribute(attr);
        opener.setAttribute("data-open", String(created.id));
      }
      if (btn.closest(".poster-corner-action")) {
        btn.outerHTML = '<span class="card-saved" role="img" aria-label="Saved in Watchlist" title="Saved in Watchlist">✓</span>';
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
    ? `<img class="detail-poster" role="button" tabindex="0" aria-label="View full poster" src="${esc(posterUrlForSize(item.poster_url, "w500"))}" alt="" fetchpriority="high" decoding="async" data-poster-title="${esc(item.title)}" data-poster-category="${esc(CATEGORY_LABELS[item.category] || "Title")}" data-poster-year="${esc(item.year || "")}" />`
    : `<div class="detail-poster"></div>`;
  const backdrop = extras.backdrop_url
    ? `<img class="detail-hero-backdrop" src="${esc(backdropUrlForDisplay(extras.backdrop_url))}" alt="" aria-hidden="true" fetchpriority="high" decoding="async" />`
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
      : `<span class="providers-empty">Streaming availability${region ? ` in ${esc(region)}` : ""} is not listed yet.</span>`;
    providersRow = `<div class="detail-providers-row">${providers.length ? `<span class="providers-label">Where to watch${region ? ` · ${esc(region)}` : ""}</span>` : ""}${chips}</div>`;
  }

  document.title = `${item.title} | Explore | MovieList`;
  $("#detail-page-body").innerHTML = `
    <div class="explore-preview-content" id="explore-preview-content">
      <div class="detail-hero" id="explore-hero">
        <div class="detail-hero-media">
          ${backdrop}
          <div class="detail-hero-scrim" aria-hidden="true"></div>
          <button type="button" class="detail-hero-chip trailer-chip hidden" id="btn-preview-play" aria-label="Play trailer for ${esc(item.title)}" title="Play trailer"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2v12l10-6z"/></svg>Trailer</button>
          <div class="detail-hero-top-actions">
            <button type="button" class="detail-hero-chip" id="btn-back-explore-preview" aria-label="${state.detailReturnTab === "franchises" ? "Back to release timeline" : "Back to Explore"}">← Back</button>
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
          <div class="title-library-controls">
            <div class="title-save-control"><span class="title-control-label">WATCHLIST</span>
              <button type="button" class="title-save-button" data-preview-add="plan_to_watch">+ Add to Watchlist</button>
            </div>
            <label class="title-progress-control"><span>Tracking</span>
              <select id="preview-progress" aria-label="Save watching progress">
                <option value="">Not started</option>
                <option value="watching">Watching</option>
                <option value="completed">Watched</option>
              </select>
            </label>
          </div>
          <div class="detail-providers-card${providersRow ? "" : " hidden"}${!extrasLoading && !providers.length ? " is-empty" : ""}">
            ${providersRow}
          </div>
        </aside>
      </div>
    </div>`;

  const previewHero = $("#explore-hero");
  const previewBackdrop = previewHero?.querySelector(".detail-hero-backdrop");
  if (previewBackdrop && extras.backdrop_url) configureBackdropImage(previewBackdrop, extras.backdrop_url);
  const previewGlowImage = safeExternalHref(extras.backdrop_url);
  if (previewHero && previewGlowImage) previewHero.style.setProperty("--detail-glow-image", `url("${previewGlowImage}")`);


  $("#btn-back-explore-preview").onclick = closeExplorePreview;
  const previewWatchBtn = $("#btn-preview-watch");
  if (previewWatchBtn) {
    previewWatchBtn.onclick = () => openWatchForExternal(item, extras);
  }
  const previewPlayBtn = $("#btn-preview-play");
  if (previewPlayBtn && extras.trailer_key) {
    previewPlayBtn.classList.remove("hidden");
    previewPlayBtn.onclick = () => {
      if (extras.trailer_key) openTrailerModal(item.title, extras.trailer_key);
      else openWatchForExternal(item, extras);
    };
  }
  const previewShareBtn = $("#btn-preview-share");
  if (previewShareBtn) {
    previewShareBtn.onclick = async () => {
      try {
        const path = "/explore/" + encodeURIComponent(item.external_source) + "/" + encodeURIComponent(item.external_id);
        await navigator.clipboard.writeText(new URL(path, location.origin).href);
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
  $("#preview-progress").onchange = async (event) => {
    const select = event.target;
    if (!select.value) return;
    select.disabled = true;
    const saved = await addExternalTitle(item, select.value, null, state.previewVerdict);
    if (saved) closeExplorePreview();
    else { select.disabled = false; setCompactSelectValue(select, ""); }
  };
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

async function openExploreTitlePage(entry, { fromRoute = false, returnTab = fromRoute ? history.state?.returnTab || "search" : "search" } = {}) {
  const item = entry;
  if (!item) return;
  if (item.already_in_library) return openDetailPage(Number(item.already_in_library.id));
  state.loadMoreController?.abort();
  state.loadMoreController = null;
  state.previewTrigger = document.activeElement;
  state.previewItem = { ...item, extras: {}, extrasLoading: true };
  state.previewVerdict = null;
  const requestId = ++state.previewRequestId;
  state.detailReturnTab = returnTab;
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
    history.pushState({ movieListExploreTitle: true, previewItem: item, returnTab }, "", routePath);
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
  const savedPoster = state.items.find(item => item.external_source === r.external_source && String(item.external_id) === String(r.external_id));
  if (savedPoster?.poster_url) r = { ...r, poster_url: savedPoster.poster_url };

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
    ? `<span class="card-saved" role="img" aria-label="Saved in ${dup.status === 'plan_to_watch' ? 'Watchlist' : 'Library'}" title="Saved in ${dup.status === 'plan_to_watch' ? 'Watchlist' : 'Library'}">✓</span>`
    : `<button type="button" class="btn btn-sm card-save" ${attrPrefix}="${idx}" data-add-status="plan_to_watch" aria-label="Add ${esc(r.title)} to Watchlist" title="Add to Watchlist"><span aria-hidden="true">+</span></button>`;
  return `
    <article class="poster-card online-poster-card">
      <div class="poster-card-media">
        <div class="poster-card-art" ${opener}>${poster}</div>
        <div class="poster-corner-action">${actions}</div>
      </div>
      <div class="poster-card-text">
        <div class="poster-card-title" title="${esc(r.title)}">${esc(r.title)}</div>
        <div class="poster-card-meta"><span>${esc(meta)}</span></div>
      </div>
    </article>
  `;
}
