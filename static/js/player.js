const CINELITE_ORIGIN = "https://embed.cinelite.st";
const CINELITE_ACCENT = "a020f0";
const VIDEASY_ORIGIN = "https://player.videasy.org";
const VIDEASY_ACCENT = "a020f0";
const VIDY_ORIGIN = "https://vidy.st";
const VIDY_ACCENT = "8500FF";
const VIDRIFT_ORIGIN = "https://embed.vidrift.net";
const VIDARIUM_ORIGIN = "https://vidarium.st";
const FRAMEXTV_ORIGIN = "https://framextv.app";
const WATCH_SOURCES = {
  cinelite: "CineLite",
  videasy: "Videasy",
  vidy: "Vidy",
  vidrift: "VidRift",
  vidarium: "Vidarium",
  framextv: "FrameXTV",
};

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
  pendingResumeTime: 0,
  source: "cinelite",
  find4k: false,
  audioPreference: "auto",
  findRequest: null,
  findTimer: null,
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

function buildVidriftUrl(item, embedId, season, episode) {
  const isAnime = item.category === "anime_show" || item.category === "anime_movie";
  const isShow = item.category === "show" || item.category === "anime_show";
  const path = isAnime
    ? `/embed/anilist/${encodeURIComponent(embedId)}${isShow ? `/${episode}` : ""}`
    : `/embed${getWatchPath(item, embedId, season, episode)}`;
  const params = new URLSearchParams({ brandColor: CINELITE_ACCENT, exit: "1" });
  return `${VIDRIFT_ORIGIN}${path}?${params.toString()}`;
}

function buildVidariumUrl(item, embedId, season, episode, resumeTime = 0) {
  const params = new URLSearchParams({ color: CINELITE_ACCENT, autoplay: "1", back: "close" });
  if (resumeTime > 5) params.set("t", String(Math.floor(resumeTime)));
  return `${VIDARIUM_ORIGIN}/embed${getWatchPath(item, embedId, season, episode)}?${params.toString()}`;
}

function buildFramextvUrl(item, embedId, season, episode, resumeTime = 0) {
  const params = new URLSearchParams({ color: CINELITE_ACCENT, autoplay: "1" });
  if (resumeTime > 5) params.set("t", String(Math.floor(resumeTime)));
  return `${FRAMEXTV_ORIGIN}/embed${getWatchPath(item, embedId, season, episode)}?${params.toString()}`;
}

function buildWatchUrl(item, embedId, season, episode, quality, resumeTime = 0) {
  if (watchState.source === "vidy") return buildVidyUrl(item, embedId, season, episode, resumeTime);
  if (watchState.source === "videasy") return buildVideasyUrl(item, embedId, season, episode, resumeTime);
  if (watchState.source === "vidrift") return buildVidriftUrl(item, embedId, season, episode);
  if (watchState.source === "vidarium") return buildVidariumUrl(item, embedId, season, episode, resumeTime);
  if (watchState.source === "framextv") return buildFramextvUrl(item, embedId, season, episode, resumeTime);
  return buildCineliteUrl(item, embedId, season, episode, quality, resumeTime);
}

function syncWatchSourceControls() {
  const qualityShell = $("#watch-quality-shell");
  if (qualityShell) qualityShell.classList.toggle("hidden", watchState.source !== "cinelite");
}

const WATCH_AUDIO_LABELS = { hi: "Hindi", en: "English", ta: "Tamil", te: "Telugu", ml: "Malayalam", ja: "Japanese" };
const WATCH_AUDIO_MATCHES = {
  hi: /hindi|हिन्दी|हिंदी/i,
  en: /\b(english|eng)\b/i,
  ta: /tamil|தமிழ்/i,
  te: /telugu|తెలుగు/i,
  ml: /malayalam|മലയാളം/i,
  ja: /japanese|日本語/i,
};

function hasWatchFindPreference() {
  return watchState.find4k || watchState.audioPreference !== "auto";
}

function watchFindLabel() {
  return [watchState.find4k ? "4K" : "", WATCH_AUDIO_LABELS[watchState.audioPreference] || ""].filter(Boolean).join(" + ");
}

function setWatchFindStatus(message = "", state = "") {
  const el = $("#watch-find-status");
  if (!el) return;
  el.textContent = message;
  el.dataset.state = state;
}

function cancelWatchFind() {
  clearTimeout(watchState.findTimer);
  watchState.findTimer = null;
  watchState.findRequest = null;
}

function sendVidriftCommand(message) {
  const frame = $("#watch-frame");
  if (watchState.source !== "vidrift" || !frame?.contentWindow) return;
  frame.contentWindow.postMessage(message, VIDRIFT_ORIGIN);
}

function watchFindTimeout(delay = 5500) {
  clearTimeout(watchState.findTimer);
  const request = watchState.findRequest;
  if (!request) return;
  watchState.findTimer = setTimeout(() => {
    if (watchState.findRequest !== request) return;
    if (!request.lastState) {
      cancelWatchFind();
      setWatchFindStatus("Could not read stream options. Try again or choose inside the player.", "missing");
      return;
    }
    request.pending = null;
    inspectVidriftOptions(request.lastState);
  }, delay);
}

function beginWatchFind() {
  cancelWatchFind();
  if (!hasWatchFindPreference()) {
    setWatchFindStatus();
    return;
  }
  watchState.findRequest = {
    visitedSources: new Set(),
    visitedServers: new Set(),
    lastState: null,
    pending: null,
    steps: 0,
  };
  setWatchFindStatus(`Looking for ${watchFindLabel()}…`);
  watchFindTimeout(12000);
}

function restoreWatchFindPreferences() {
  watchState.find4k = localStorage.getItem("watch_find_4k") === "true";
  const audio = localStorage.getItem("watch_audio_language") || "auto";
  watchState.audioPreference = WATCH_AUDIO_MATCHES[audio] ? audio : "auto";
  const button = $("#btn-watch-find-4k");
  if (button) button.setAttribute("aria-pressed", String(watchState.find4k));
  const select = $("#watch-audio-preference");
  if (select) select.value = watchState.audioPreference;
  setWatchFindStatus();
}

function requestWatchFind() {
  if (!hasWatchFindPreference()) {
    cancelWatchFind();
    setWatchFindStatus();
    return;
  }
  if (watchState.source !== "vidrift") {
    setWatchSource("vidrift");
    return;
  }
  beginWatchFind();
  sendVidriftCommand({ type: "vidrift:get-state" });
  watchFindTimeout();
}

function inspectVidriftOptions(data) {
  const request = watchState.findRequest;
  if (!request || watchState.source !== "vidrift" || !data || request.steps >= 30) {
    if (request?.steps >= 30) {
      cancelWatchFind();
      setWatchFindStatus(`No advertised ${watchFindLabel()} match found on VidRift.`, "missing");
    }
    return;
  }
  const server = String(data.server ?? "default");
  const source = String(data.source ?? "default");
  if (request.pending && (
    request.pending.server !== server ||
    (request.pending.source != null && request.pending.source !== source)
  )) return;
  request.pending = null;
  request.lastState = data;
  clearTimeout(watchState.findTimer);

  const qualities = Array.isArray(data.qualities) ? data.qualities : [];
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const audios = Array.isArray(data.audios) ? data.audios : [];
  const servers = Array.isArray(data.servers) ? data.servers : [];
  if (!qualities.length && !sources.length && !servers.length && request.steps < 3) {
    request.steps += 1;
    sendVidriftCommand({ type: "vidrift:get-state" });
    watchFindTimeout();
    return;
  }
  const qualityOption = qualities.find((option) => /\b(4k|2160p|uhd)\b/i.test(String(option.label || option.value || "")));
  const audioPattern = WATCH_AUDIO_MATCHES[watchState.audioPreference];
  const audioOption = audioPattern && audios.find((option) => audioPattern.test(String(option.label || "")));
  const currentSource = sources.find((option) => String(option.value) === source);
  const currentServer = servers.find((option) => String(option.value) === server);
  const sourceHasAudio = audioPattern && currentSource && audioPattern.test(String(currentSource.label || ""));
  const serverHasAudio = audioPattern && currentServer && audioPattern.test(String(currentServer.label || ""));
  if ((!watchState.find4k || qualityOption) && (!audioPattern || audioOption || sourceHasAudio || serverHasAudio)) {
    const choice = { type: "vidrift:set" };
    if (qualityOption) choice.quality = qualityOption.value;
    if (audioOption) choice.audio = audioOption.value;
    sendVidriftCommand(choice);
    cancelWatchFind();
    setWatchFindStatus(`Found ${watchFindLabel()} option on VidRift. Check playback in the player.`, "found");
    return;
  }

  request.steps += 1;
  setWatchFindStatus(`Checking sources for ${watchFindLabel()}… ${request.steps} checked`);
  request.visitedServers.add(server);
  request.visitedSources.add(`${server}|${source}`);
  const remainingSources = sources.filter((option) => !request.visitedSources.has(`${server}|${String(option.value)}`));
  remainingSources.sort((a, b) => Number(Boolean(audioPattern && audioPattern.test(String(b.label || "")))) - Number(Boolean(audioPattern && audioPattern.test(String(a.label || "")))));
  if (remainingSources.length) {
    const nextSource = String(remainingSources[0].value);
    request.visitedSources.add(`${server}|${nextSource}`);
    request.pending = { server, source: nextSource };
    sendVidriftCommand({ type: "vidrift:set", source: nextSource });
    watchFindTimeout();
    return;
  }
  const remainingServers = servers.filter((option) => !request.visitedServers.has(String(option.value)) && option.state !== "failed");
  remainingServers.sort((a, b) => Number(Boolean(audioPattern && audioPattern.test(String(b.label || "")))) - Number(Boolean(audioPattern && audioPattern.test(String(a.label || "")))));
  const nextServer = remainingServers[0];
  if (nextServer) {
    const nextServerId = String(nextServer.value);
    request.visitedServers.add(nextServerId);
    request.pending = { server: nextServerId };
    sendVidriftCommand({ type: "vidrift:set", server: nextServerId });
    watchFindTimeout();
    return;
  }
  cancelWatchFind();
  setWatchFindStatus(`No advertised ${watchFindLabel()} match found on VidRift.`, "missing");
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
  if (watchState.source === "vidrift" && hasWatchFindPreference()) beginWatchFind();
  else {
    cancelWatchFind();
    setWatchFindStatus(hasWatchFindPreference() ? "Choose Find 4K or an audio language to search VidRift." : "");
  }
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
  const nextName = WATCH_SOURCES[nextWatchSource()];
  $("#btn-watch-fallback").textContent = `Try ${nextName}`;
  $("#btn-watch-fallback").title = `Switch to ${nextName}`;
  $("#watch-frame").title = `${sourceName} Player`;
  // Vidy, VidRift, Vidarium, and FrameXTV reject or break under sandboxed embeds.
  const frame = $("#watch-frame");
  if (["vidy", "vidrift", "vidarium", "framextv"].includes(watchState.source)) frame.removeAttribute("sandbox");
  else frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-presentation");
  watchState.pendingResumeTime = resumeTime > 5 ? Math.floor(resumeTime) : 0;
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

function nextWatchSource() {
  const sources = Object.keys(WATCH_SOURCES);
  return sources[(sources.indexOf(watchState.source) + 1) % sources.length];
}

function tryFallbackSource() {
  setWatchSource(nextWatchSource());
}

function reloadWatchFrame() {
  if (!watchState.embedId) return;
  const resumeTime = watchState.externalItem ? 0 : watchState.lastSavedTime;
  loadWatchFrame(resumeTime);
  showToast("Reloading stream…");
}

function openWatchExternal() {
  const item = getWatchItem();
  if (!item || !watchState.embedId) return;
  const quality = ($("#watch-quality-select") && $("#watch-quality-select").value) || "1080p";
  const resumeTime = watchState.externalItem ? 0 : watchState.lastSavedTime;
  const url = buildWatchUrl(item, watchState.embedId, watchState.season, watchState.episode, quality, resumeTime);
  window.open(url, "_blank", "noopener,noreferrer");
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
  const ready = item.external_id && (
    item.external_source === "tmdb_movie" ||
    (item.external_source === "tmdb_tv" && item.seasons_data?.length)
  );
  if (!extras && !ready) {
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
  restoreWatchFindPreferences();
  watchState.source = hasWatchFindPreference()
    ? "vidrift"
    : WATCH_SOURCES[localStorage.getItem("cinelite_source")] ? localStorage.getItem("cinelite_source") : "cinelite";
  $("#watch-source-select").value = watchState.source;
  syncWatchSourceControls();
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
  restoreWatchFindPreferences();
  watchState.source = hasWatchFindPreference()
    ? "vidrift"
    : WATCH_SOURCES[localStorage.getItem("cinelite_source")] ? localStorage.getItem("cinelite_source") : "cinelite";
  $("#watch-source-select").value = watchState.source;
  syncWatchSourceControls();
  $("#watch-episode-step-controls").classList.toggle("hidden", !isShow);
  $("#btn-watch-episodes").classList.toggle("hidden", !isShow);
  const saveWatchlistBtn = $("#btn-watch-save-watchlist");
  if (saveWatchlistBtn) {
    saveWatchlistBtn.classList.remove("hidden");
    saveWatchlistBtn.disabled = false;
    saveWatchlistBtn.textContent = "Add to Watchlist";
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
  cancelWatchFind();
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
  if (!watchState.isShow || !getWatchItem()) return;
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
        document.querySelectorAll("#detail-page-body .status-pill").forEach((b) => {
          b.classList.toggle("active", b.dataset.statusVal === updated.status);
        });
      }
    }
  } catch {
    // Non-fatal background sync error
  }
}
