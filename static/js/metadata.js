function backdropUrlForDisplay(url) {
  const pixels = window.innerWidth * Math.min(window.devicePixelRatio || 1, 2);
  const size = navigator.connection?.saveData ? "w780" : pixels > 1280 ? "original" : pixels > 780 ? "w1280" : "w780";
  return posterUrlForSize(url, size);
}

function configureBackdropImage(image, url) {
  image.dataset.backdropSource = url;
  image.loading = "eager";
  image.fetchPriority = "high";
  image.decoding = "async";
  image.onerror = () => {
    image.onerror = null;
    image.src = posterUrlForSize(url, "w1280");
  };
  const next = backdropUrlForDisplay(url);
  if (image.getAttribute("src") !== next) image.src = next;
}

let backdropResizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(backdropResizeTimer);
  backdropResizeTimer = setTimeout(() => {
    document.querySelectorAll("img[data-backdrop-source]").forEach(image => configureBackdropImage(image, image.dataset.backdropSource));
  }, 180);
});

function applyTitleBackdrop(backdropUrl, pageType, pageId) {
  if (!backdropUrl) return;
  if (pageType === "detail" && (state.page !== "detail" || state.detailId !== pageId)) return;
  if (pageType === "explore" && (state.page !== "explore-detail" || String(state.previewItem?.external_id) !== String(pageId))) return;
  const hero = document.querySelector(pageType === "detail" ? "#detail-hero" : "#explore-hero");
  if (pageType === "detail" && hero?.dataset.backdropGalleryReady === "true") return;
  const heroMedia = hero?.querySelector(".detail-hero-media");
  const detailBody = $("#detail-page-body");
  const safeUrl = safeExternalHref(backdropUrl);
  if (!hero || !heroMedia || !detailBody || !safeUrl) return;
  hero.style.setProperty("--detail-glow-image", `url("${posterUrlForSize(safeUrl, "w780")}")`);
  detailBody.style.setProperty("--detail-backdrop-image", `url("${posterUrlForSize(safeUrl, "w780")}")`);
  let backdrop = heroMedia.querySelector(".detail-hero-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("img");
    backdrop.className = "detail-hero-backdrop";
    backdrop.alt = "";
    backdrop.setAttribute("aria-hidden", "true");
    heroMedia.prepend(backdrop);
  }
  configureBackdropImage(backdrop, safeUrl);
}

let detailBackdropSlideshow = null;

function stopDetailBackdropSlideshow() {
  if (detailBackdropSlideshow?.timer) clearInterval(detailBackdropSlideshow.timer);
  if (detailBackdropSlideshow) detailBackdropSlideshow.request += 1;
  detailBackdropSlideshow = null;
}

function showDetailBackdropSlide(gallery, index) {
  const { hero, itemId, urls } = gallery;
  if (state.page !== "detail" || state.detailId !== itemId || !hero.isConnected) return;
  const nextIndex = (index + urls.length) % urls.length;
  if (nextIndex === gallery.index && hero.querySelector(".detail-hero-backdrop")) return;
  const safeUrl = safeExternalHref(urls[nextIndex]);
  if (!safeUrl) return;
  const request = ++gallery.request;
  const source = backdropUrlForDisplay(safeUrl);
  const preload = new Image();
  preload.onload = () => {
    if (detailBackdropSlideshow !== gallery || request !== gallery.request || !hero.isConnected) return;
    const media = hero.querySelector(".detail-hero-media");
    if (!media) return;
    const incoming = document.createElement("img");
    incoming.className = "detail-hero-backdrop backdrop-slide-incoming";
    incoming.alt = "";
    incoming.setAttribute("aria-hidden", "true");
    incoming.dataset.backdropSource = safeUrl;
    incoming.src = source;
    const outgoing = [...media.querySelectorAll(".detail-hero-backdrop")];
    media.prepend(incoming);
    requestAnimationFrame(() => incoming.classList.add("backdrop-slide-visible"));
    setTimeout(() => {
      if (incoming.isConnected) {
        incoming.classList.remove("backdrop-slide-incoming", "backdrop-slide-visible");
        outgoing.forEach((image) => image.remove());
      }
    }, 600);
    gallery.index = nextIndex;
    hero.style.setProperty("--detail-glow-image", `url("${posterUrlForSize(safeUrl, "w780")}")`);
    $("#detail-page-body").style.setProperty("--detail-backdrop-image", `url("${posterUrlForSize(safeUrl, "w780")}")`);
    const count = hero.querySelector("#backdrop-slide-count");
    if (count) count.textContent = `${nextIndex + 1} / ${urls.length}`;
  };
  preload.onerror = () => { if (gallery.request === request) gallery.request += 1; };
  preload.src = source;
}

function loadDetailBackdropGallery(item) {
  const hero = $("#detail-hero");
  if (!hero) return;
  api(`/api/items/${item.id}/backdrops`).then((data) => {
    if (state.page !== "detail" || state.detailId !== item.id || !hero.isConnected) return;
    const urls = [...new Set((Array.isArray(data.backdrops) ? data.backdrops : []).filter(safeExternalHref))];
    if (urls.length < 2) return;
    const controls = hero.querySelector("#backdrop-slideshow-controls");
    if (!controls) return;
    stopDetailBackdropSlideshow();
    const gallery = { hero, itemId: item.id, urls, index: 0, request: 0, timer: null, paused: window.matchMedia("(prefers-reduced-motion: reduce)").matches };
    detailBackdropSlideshow = gallery;
    applyTitleBackdrop(urls[0], "detail", item.id);
    hero.dataset.backdropGalleryReady = "true";
    controls.classList.remove("hidden");
    hero.querySelector("#backdrop-slide-count").textContent = `1 / ${urls.length}`;
    const toggle = hero.querySelector("#backdrop-slide-toggle");
    const updateToggle = () => {
      toggle.textContent = gallery.paused ? "▶" : "Ⅱ";
      toggle.setAttribute("aria-label", gallery.paused ? "Play backdrop slideshow" : "Pause backdrop slideshow");
      toggle.setAttribute("aria-pressed", String(gallery.paused));
    };
    updateToggle();
    hero.querySelector("#backdrop-slide-prev").onclick = () => showDetailBackdropSlide(gallery, gallery.index - 1);
    hero.querySelector("#backdrop-slide-next").onclick = () => showDetailBackdropSlide(gallery, gallery.index + 1);
    toggle.onclick = () => { gallery.paused = !gallery.paused; updateToggle(); };
    gallery.timer = setInterval(() => {
      if (state.page !== "detail" || state.detailId !== item.id || !hero.isConnected) {
        stopDetailBackdropSlideshow();
        return;
      }
      if (!gallery.paused && !window.matchMedia("(max-width: 650px)").matches &&
          !document.hidden && hero.dataset.trailerPlaying !== "true") {
        showDetailBackdropSlide(gallery, gallery.index + 1);
      }
    }, 8000);
  }).catch(() => {});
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
    host.innerHTML = '<div class="detail-episodes-empty">No episode guide yet. You can still track your progress above.</div>';
    return;
  }
  host.innerHTML = episodes.map((episode) => {
    const number = Number(episode.episode_number) || 0;
    const watched = number > 0 && episodeIsWatched(season, number);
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
      ${hasPlaybackCatalog(item) && number ? `<button type="button" class="btn btn-ghost detail-play-episode" data-play-detail-episode="${number}" aria-label="Play episode ${number}">Play</button>` : ""}
    </article>`;
  }).join("");
  host.querySelectorAll("[data-play-detail-episode]").forEach(button => {
    button.onclick = () => openWatchModal(item.id, seasonNumber, Number(button.dataset.playDetailEpisode));
  });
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

  const unavailable = $("#detail-page-body .detail-playback-note");
  if (unavailable && (extras.external_id || extras.anilist_id)) {
    const watch = document.createElement("button");
    watch.type = "button";
    watch.className = "detail-side-watch";
    watch.id = "btn-watch-now";
    watch.textContent = watchActionLabel(item);
    watch.onclick = () => openWatchModal(item.id);
    unavailable.replaceWith(watch);
  }

  const heroPlay = $("#btn-hero-play");
  if (heroPlay && extras.trailer_key) {
    heroPlay.classList.remove("hidden");
    heroPlay.onclick = () => openTrailerModal(item.title, extras.trailer_key);
    heroPlay.setAttribute("aria-label", `Play trailer for ${item.title}`);
    heroPlay.title = "Play trailer";
  }

  const providersEl = $("#detail-providers");
  if (providersEl && ((extras.providers && extras.providers.length > 0) || extras.provider_region)) {
    const regionNames = { IN: "India", US: "United States", GB: "United Kingdom" };
    const regionName = regionNames[extras.provider_region] || extras.provider_region;
    const providerList = extras.providers || [];
    providersEl.innerHTML = (providerList.length
        ? `<span class="providers-label">Where to watch${regionName ? ` · ${esc(regionName)}` : ""}</span>`
        : "") +
      (providerList.length
        ? providerList.map((p) => {
            const url = safeExternalHref(p.url || extras.provider_link);
            const content = `${p.logo_url ? `<img src="${esc(p.logo_url)}" alt="" width="20" height="20" loading="lazy" />` : ""}<span>${esc(p.name)}</span>${p.access_type ? `<span class="provider-access">${esc(p.access_type)}</span>` : ""}`;
            return url
              ? `<a class="provider-chip" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(p.access_type || "Watch")} ${esc(p.name)}${regionName ? ` in ${esc(regionName)}` : ""}">${content}</a>`
              : `<span class="provider-chip">${content}</span>`;
          }).join("")
        : `<span class="providers-empty">Streaming availability${regionName ? ` in ${esc(regionName)}` : ""} is not listed yet.</span>`);
    providersEl.classList.remove("hidden");
    const providersCard = providersEl.closest(".detail-providers-card");
    if (providersCard) {
      providersCard.classList.remove("hidden");
      providersCard.classList.toggle("is-empty", providerList.length === 0);
    }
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
