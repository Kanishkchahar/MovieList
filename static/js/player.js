const CINELITE_ORIGIN = "https://embed.cinelite.st";
const CINELITE_ACCENT = "a020f0";
const VIDEASY_ORIGIN = "https://player.videasy.org";
const VIDEASY_ACCENT = "a020f0";
const VIDY_ORIGIN = "https://vidy.st";
const VIDY_ACCENT = "8500FF";
const VIDRIFT_ORIGIN = "https://embed.vidrift.net";
const VIDRIFT_ORIGINS = [VIDRIFT_ORIGIN, "https://embed.vidrift.in"];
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
const WATCH_SOURCE_ORIGINS = {
  cinelite: [CINELITE_ORIGIN],
  videasy: [VIDEASY_ORIGIN, "https://videasy.org"],
  vidy: [VIDY_ORIGIN, "https://www.vidy.st"],
  vidrift: VIDRIFT_ORIGINS,
  vidarium: [VIDARIUM_ORIGIN],
  framextv: [FRAMEXTV_ORIGIN],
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
  browseSeason: null,
  lastSavedTime: 0,
  lastSyncedAt: 0,
  trackerPending: null,
  loadTimer: null,
  pendingResumeTime: 0,
  pendingResumeTarget: 0,
  resumeUntil: 0,
  progress: null,
  queuedProgress: null,
  source: "cinelite",
  find4k: false,
  audioPreference: "auto",
  findRequest: null,
  findTimer: null,
  vidriftOrigin: null,
  autoAttempt: null,
};
let watchReturnFocus = null;
let watchOpenRequest = 0;
const watchWrites = new Map();
const watchEpisodeLoads = new Set();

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

function hasPlaybackCatalog(item) {
  return Boolean(item.external_id && ["tmdb_movie", "tmdb_tv", "jikan"].includes(item.external_source));
}

function episodeResume(item, season, episode) {
  if (!item) return 0;
  const saved = item.episode_playback?.[season + ":" + episode];
  if (saved) return saved.playback_progress >= 90 ? 0 : Number(saved.playback_time) || 0;
  return (item.current_season || 1) === season && (item.current_episode || 1) === episode && (Number(item.playback_progress) || 0) < 90
    ? Number(item.playback_time) || 0 : 0;
}

function watchActionLabel(item) {
  const time = item.playback_progress >= 90 ? 0 : Number(item.playback_time);
  return time > 5 ? "▶ Resume (" + formatDuration(time) + ")" : "▶ Watch";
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
      watched_episodes: Math.min(total, Math.max(0, Number(prior?.watched_episodes ?? 0) || 0)),
      ...(prior?.watched_numbers ? { watched_numbers: prior.watched_numbers.filter(number => number <= total) } : {}),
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
        ...(prior?.watched_numbers ? { watched_numbers: prior.watched_numbers.filter(number => number <= total) } : {}),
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
const WATCH_AUDIO_CODES = { hi: "hin", en: "eng", ta: "tam", te: "tel", ml: "mal", ja: "jpn" };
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
  const origins = watchState.vidriftOrigin ? [watchState.vidriftOrigin] : VIDRIFT_ORIGINS;
  for (const origin of origins) frame.contentWindow.postMessage(message, origin);
}

function finishWatchFind(message, status = "missing") {
  cancelWatchFind();
  setWatchFindStatus(message, status);
  if (!watchState.autoAttempt) return;
  if (status === "found") stopWatchAuto();
  else if (watchState.autoAttempt.playing) keepWorkingWatchSource();
}

function scheduleWatchFind(callback, delay) {
  clearTimeout(watchState.findTimer);
  const request = watchState.findRequest;
  watchState.findTimer = setTimeout(() => {
    watchState.findTimer = null;
    if (request && watchState.findRequest === request) callback();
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
    waitingForClick: false,
    incomplete: false,
    checked: 0,
  };
  setWatchFindStatus(`Searching VidRift for ${watchFindLabel()}…`);
  scheduleWatchFind(() => {
    finishWatchFind("VidRift didn’t share stream options. Play the stream and try again.");
  }, 12000);
}

function pollWatchFind() {
  if (watchState.findRequest && !watchState.findRequest.waitingForClick) {
    sendVidriftCommand({ type: "vidrift:get-state" });
  }
}

function restoreWatchFindPreferences() {
  watchState.find4k = localStorage.getItem("watch_find_4k") === "true";
  const audio = localStorage.getItem("watch_audio_language") || "auto";
  watchState.audioPreference = Object.hasOwn(WATCH_AUDIO_MATCHES, audio) ? audio : "auto";
  const button = $("#btn-watch-find-4k");
  if (button) button.setAttribute("aria-pressed", String(watchState.find4k));
  const select = $("#watch-audio-preference");
  setCompactSelectValue(select, watchState.audioPreference);
  $("#btn-watch-find-stream").disabled = !hasWatchFindPreference();
  setWatchFindStatus();
}

function requestWatchFind() {
  stopWatchAuto();
  $("#btn-watch-find-stream").disabled = !hasWatchFindPreference();
  if (!hasWatchFindPreference()) {
    cancelWatchFind();
    setWatchFindStatus();
    return;
  }
  if (watchState.source !== "vidrift") {
    setWatchSource("vidrift", { remember: false });
    return;
  }
  beginWatchFind();
  pollWatchFind();
}

function matchesWatchAudio(option, language) {
  const pattern = WATCH_AUDIO_MATCHES[language];
  if (!pattern || !option) return false;
  const code = String(option.language || option.lang || option.value || "").toLowerCase().split(/[-_]/)[0];
  return code === language || code === WATCH_AUDIO_CODES[language] || pattern.test(String(option.label || ""));
}

function useVidriftOption(request, field, value, server) {
  request.pending = { [field]: value, field, server };
  sendVidriftCommand({ type: "vidrift:set", [field]: value });
  scheduleWatchFind(retryOtherVidriftOption, 9000);
}

function retryOtherVidriftOption() {
  const request = watchState.findRequest;
  if (!request?.lastState) return;
  if (request.pending?.source != null) {
    request.visitedSources.add(`${request.pending.server}|${request.pending.source}`);
  }
  request.pending = null;
  request.incomplete = true;
  inspectVidriftOptions(request.lastState, { skipCurrent: true });
}

function handleVidriftFindError(data) {
  const request = watchState.findRequest;
  const pending = request?.pending;
  if (!pending || (pending.choice ? !Object.hasOwn(pending.choice, data.field) : pending.field !== data.field)) return;
  if (data.reason === "click-required") {
    clearTimeout(watchState.findTimer);
    request.waitingForClick = true;
    setWatchFindStatus("Press Play inside VidRift to continue the search.", "waiting");
    return;
  }
  retryOtherVidriftOption();
}

function resumeVidriftFind() {
  if (watchState.findRequest?.waitingForClick) {
    beginWatchFind();
    pollWatchFind();
  }
}

function inspectVidriftOptions(data, { readyToMove = false, skipCurrent = false } = {}) {
  const request = watchState.findRequest;
  if (!request || watchState.source !== "vidrift" || !data || request.waitingForClick) return;
  if (request.pending?.choice) {
    const confirmed = Object.entries(request.pending.choice).every(([field, value]) => String(data[field]) === String(value));
    if (confirmed) finishWatchFind(`Found ${watchFindLabel()} on VidRift.`, "found");
    return;
  }

  const server = String(data.server ?? "default");
  const source = String(data.source ?? "default");
  if (request.pending && (
    request.pending.server !== server ||
    (request.pending.source != null && request.pending.source !== source)
  )) return;
  const switchedStream = Boolean(request.pending);
  request.pending = null;

  const qualities = Array.isArray(data.qualities) ? data.qualities : [];
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const audios = Array.isArray(data.audios) ? data.audios : [];
  const servers = Array.isArray(data.servers) ? data.servers : [];
  const sourceKey = `${server}|${source}`;
  const currentSource = sources.find((option) => String(option.value) === source);
  const currentServer = servers.find((option) => String(option.value) === server);
  const qualityOption = qualities.find((option) => /\b(4k|2160p?|uhd)\b/i.test(`${option.label || ""} ${option.value || ""}`));
  const matchesAudio = (option) => matchesWatchAudio(option, watchState.audioPreference);
  const audioOption = audios.find(matchesAudio);
  const hasAudio = Boolean(audioOption) || (!audios.length && (matchesAudio(currentSource) || matchesAudio(currentServer)));
  const qualityReady = qualities.some((option) => String(option.value) !== "auto");
  const sameStream = request.lastState && String(request.lastState.server ?? "default") === server &&
    String(request.lastState.source ?? "default") === source;
  request.lastState = data;

  if (!skipCurrent && (!watchState.find4k || qualityOption) && (watchState.audioPreference === "auto" || hasAudio)) {
    const choice = {};
    if (watchState.find4k && String(data.quality) !== String(qualityOption.value)) choice.quality = qualityOption.value;
    if (audioOption && String(data.audio) !== String(audioOption.value)) choice.audio = audioOption.value;
    if (!Object.keys(choice).length) {
      finishWatchFind(`Found ${watchFindLabel()} on VidRift.`, "found");
      return;
    }
    request.pending = { choice };
    sendVidriftCommand({ type: "vidrift:set", ...choice });
    setWatchFindStatus(`Applying ${watchFindLabel()} on VidRift…`);
    scheduleWatchFind(retryOtherVidriftOption, 6000);
    return;
  }

  const optionsStillLoading = (watchState.find4k && !qualityReady) ||
    (watchState.audioPreference !== "auto" && !audios.length && !hasAudio);
  if (!skipCurrent && !readyToMove && currentServer?.state !== "failed" && optionsStillLoading) {
    if (!sameStream || switchedStream) {
      scheduleWatchFind(() => inspectVidriftOptions(request.lastState, { readyToMove: true }), 5000);
    }
    return;
  }

  if (!qualities.length && !sources.length && !audios.length && !servers.length) request.incomplete = true;
  request.visitedServers.add(server);
  if (!skipCurrent && !request.visitedSources.has(sourceKey)) request.checked += 1;
  request.visitedSources.add(sourceKey);
  if (request.checked >= 30) {
    finishWatchFind(`No verified ${watchFindLabel()} match after checking ${request.checked} VidRift streams.`);
    return;
  }

  const remainingSources = sources.filter((option) => !request.visitedSources.has(`${server}|${option.value}`));
  const nextSource = remainingSources.find(matchesAudio) || remainingSources[0];
  const remainingServers = servers.filter((option) => !request.visitedServers.has(String(option.value)) && option.state !== "failed");
  const nextServer = remainingServers.find(matchesAudio) || remainingServers[0];
  if (nextSource || nextServer) {
    setWatchFindStatus(`Searching VidRift for ${watchFindLabel()}… ${request.checked} checked`);
  }
  if (nextSource) {
    const value = String(nextSource.value);
    useVidriftOption(request, "source", value, server);
  } else if (nextServer) {
    const value = String(nextServer.value);
    request.visitedServers.add(value);
    useVidriftOption(request, "server", value, value);
  } else {
    const suffix = request.incomplete ? " Some streams couldn’t be checked." : "";
    finishWatchFind(`No verified ${watchFindLabel()} match on VidRift.${suffix}`);
  }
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

function updateWatchTitle(item) {
  const meta = [CATEGORY_LABELS[item.category], item.year];
  if (watchState.isShow) {
    if (!watchState.isAnime) meta.push(`Season ${watchState.season}`);
    meta.push(`Episode ${watchState.episode}`);
  }
  $("#watch-modal-title").textContent = item.title;
  $("#watch-title-meta").textContent = meta.filter(Boolean).join(" · ");
}

function setWatchConnection(label, state) {
  const status = $("#watch-connection-state");
  if (status.textContent !== label) status.textContent = label;
  if (status.dataset.state !== state) status.dataset.state = state;
}

function setWatchRecovery(message = "") {
  const recovery = $("#watch-recovery");
  if (message || !recovery.hidden) {
    $("#watch-load-note").textContent = message;
    if (!message && recovery.contains(document.activeElement)) $("#btn-watch-options").focus();
    recovery.hidden = !message;
  }
}

function handleWatchFrameLoad(event) {
  if (!$("#watch-modal").open || event.currentTarget !== $("#watch-frame")) return;
  clearTimeout(watchState.loadTimer);
  setPlayerLoading("#watch-loading-overlay", false);
  if ($("#watch-connection-state").dataset.state === "loading") {
    setWatchConnection("Embed loaded · press Play", "ready");
    setWatchRecovery();
  }
  if (watchState.source === "vidrift") {
    if (watchState.pendingResumeTime > 5) {
      sendVidriftCommand({ type: "vidrift:resume", currentTime: watchState.pendingResumeTime });
      watchState.pendingResumeTime = 0;
    }
    pollWatchFind();
  }
}

function handleWatchSourceFailure(message) {
  flushWatchProgress();
  clearTimeout(watchState.loadTimer);
  setPlayerLoading("#watch-loading-overlay", false);
  cancelWatchFind();
  setWatchFindStatus("");
  if (watchState.autoAttempt) {
    advanceWatchAuto();
    return;
  }
  setWatchConnection("Stream unavailable", "error");
  setWatchRecovery(message);
}

function loadWatchFrame(resumeTime = 0) {
  const item = getWatchItem();
  if (!item || !watchState.embedId) return;
  if (watchState.source === "vidrift" && hasWatchFindPreference()) beginWatchFind();
  else {
    cancelWatchFind();
    setWatchFindStatus(hasWatchFindPreference() && !watchState.autoAttempt
      ? `${WATCH_SOURCES[watchState.source]} doesn’t share stream options with MovieList. Use Find stream to search VidRift.`
      : "");
  }
  const quality = watchState.autoAttempt && watchState.find4k ? "4k" : $("#watch-quality-select").value || "1080p";
  const sourceName = WATCH_SOURCES[watchState.source];
  updateWatchTitle(item);
  setWatchRecovery();
  setWatchConnection("Loading", "loading");
  setPlayerLoading("#watch-loading-overlay", true, `Opening ${sourceName}…`);
  updateWatchFallbackButton();

  // Each load gets its own frame so late messages cannot affect the new stream.
  const previous = $("#watch-frame");
  const frame = previous.cloneNode(false);
  frame.title = `${item.title} on ${sourceName}`;
  if (["vidy", "vidrift", "vidarium", "framextv"].includes(watchState.source)) frame.removeAttribute("sandbox");
  else frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-presentation");
  frame.addEventListener("load", handleWatchFrameLoad);
  watchState.vidriftOrigin = null;
  watchState.pendingResumeTime = resumeTime > 5 ? Math.floor(resumeTime) : 0;
  watchState.pendingResumeTarget = resumeTime;
  watchState.resumeUntil = resumeTime > 5 ? Date.now() + 12000 : 0;
  frame.src = buildWatchUrl(item, watchState.embedId, watchState.season, watchState.episode, quality, resumeTime);
  previous.replaceWith(frame);
  if (watchState.progress) renderWatchProgress(watchState.progress);
  else $("#watch-progress").hidden = true;
  $("#watch-sync-status").textContent = watchState.externalItem
    ? "Add to Watchlist to keep your progress."
    : resumeTime > 5 ? `Resuming at ${formatDuration(resumeTime)}` : "Waiting for playback progress.";
  clearTimeout(watchState.loadTimer);
  watchState.loadTimer = setTimeout(() => {
    if (frame !== $("#watch-frame")) return;
    setPlayerLoading("#watch-loading-overlay", false);
    setWatchConnection("Slow to load", "loading");
    setWatchRecovery(`${sourceName} is taking longer than expected.`);
  }, 9000);
  updateWatchEpisodeNav();
}

function resetWatchPlayback(resumeTime = 0) {
  watchState.progress = null;
  watchState.queuedProgress = null;
  watchState.lastSavedTime = resumeTime;
  watchState.lastSyncedAt = 0;
  watchState.resumeUntil = 0;
  watchState.pendingResumeTarget = 0;
  $("#watch-progress").hidden = true;
}

function playWatchEpisode() {
  flushWatchProgress();
  stopWatchAuto();
  const resume = episodeResume(getWatchItem(), watchState.season, watchState.episode);
  resetWatchPlayback(resume);
  watchState.browseSeason = watchState.season;
  populateWatchEpisodeSelects();
  loadWatchFrame(resume);
  if (!$("#watch-episode-panel").classList.contains("hidden")) renderWatchEpisodePanel();
}

function followWatchEpisode({ season, episode }) {
  const nextSeason = watchState.isAnime ? 1 : Number(season);
  const nextEpisode = Number(episode);
  const available = watchState.seasons.find((entry) => Number(entry.season) === nextSeason);
  if (!watchState.isShow || !available || !Number.isInteger(nextEpisode) || nextEpisode < 1 ||
      nextEpisode > Number(available.total_episodes) ||
      (nextSeason === watchState.season && nextEpisode === watchState.episode)) return;
  flushWatchProgress();
  stopWatchAuto();
  setWatchRecovery();
  resetWatchPlayback();
  watchState.season = nextSeason;
  watchState.browseSeason = nextSeason;
  watchState.episode = nextEpisode;
  const resume = episodeResume(getWatchItem(), nextSeason, nextEpisode);
  watchState.pendingResumeTime = 0;
  if (resume > 5 && watchState.source === "vidrift") {
    watchState.pendingResumeTarget = resume;
    watchState.resumeUntil = Date.now() + 12000;
    sendVidriftCommand({ type: "vidrift:resume", currentTime: Math.floor(resume) });
  }
  updateWatchTitle(getWatchItem());
  populateWatchEpisodeSelects();
  setWatchConnection("Loading", "loading");
  $("#watch-sync-status").textContent = "Waiting for playback progress.";
  if (watchState.source === "vidrift" && hasWatchFindPreference()) beginWatchFind();
  if (!$("#watch-episode-panel").classList.contains("hidden")) renderWatchEpisodePanel();
}

function setWatchSource(source, { remember = true } = {}) {
  flushWatchProgress();
  if (remember) stopWatchAuto();
  const next = Object.hasOwn(WATCH_SOURCES, source) ? source : "cinelite";
  watchState.source = next;
  if (remember) localStorage.setItem("cinelite_source", next);
  const select = $("#watch-source-select");
  setCompactSelectValue(select, next);
  syncWatchSourceControls();
  if (!watchState.embedId) return;
  const resumeTime = watchState.lastSavedTime;
  loadWatchFrame(resumeTime);
}

function nextWatchSource() {
  const sources = Object.keys(WATCH_SOURCES);
  return sources[(sources.indexOf(watchState.source) + 1) % sources.length];
}

function updateWatchFallbackButton() {
  $("#btn-watch-fallback").classList.toggle("hidden", !watchState.autoAttempt);
}

function stopWatchAuto(message = "") {
  clearTimeout(watchState.autoAttempt?.timer);
  watchState.autoAttempt = null;
  $("#btn-watch-auto").textContent = "Try all sources";
  $("#watch-auto-status").textContent = message;
  updateWatchFallbackButton();
}

function toggleWatchAuto() {
  if (!watchState.embedId) return;
  if (watchState.autoAttempt) {
    cancelWatchFind();
    setWatchFindStatus("");
    stopWatchAuto(`Staying on ${WATCH_SOURCES[watchState.source]}.`);
    return;
  }
  const first = hasWatchFindPreference() ? "vidrift" : watchState.source;
  const queue = [first, ...Object.keys(WATCH_SOURCES).filter((source) => source !== first)];
  watchState.autoAttempt = { queue, total: queue.length, timer: null, lastTime: null, playing: false };
  $("#btn-watch-auto").textContent = "Keep this source";
  advanceWatchAuto();
}

function advanceWatchAuto() {
  const attempt = watchState.autoAttempt;
  clearTimeout(attempt.timer);
  const source = attempt.queue.shift();
  if (!source) {
    cancelWatchFind();
    setWatchFindStatus("");
    stopWatchAuto("No embed confirmed playback. To use a source manually, select it and press Play.");
    return;
  }
  attempt.lastTime = null;
  attempt.playing = false;
  setWatchSource(source, { remember: false });
  const position = attempt.total - attempt.queue.length;
  $("#watch-auto-status").textContent = `Trying ${WATCH_SOURCES[source]} (${position} of ${attempt.total}). Press Play if prompted.`;
  const checkingPreferences = source === "vidrift" && hasWatchFindPreference();
  attempt.timer = setTimeout(() => {
    if (watchState.autoAttempt !== attempt) return;
    if (attempt.playing) keepWorkingWatchSource();
    else advanceWatchAuto();
  }, checkingPreferences ? 30000 : 12000);
}

function keepWorkingWatchSource() {
  cancelWatchFind();
  setWatchFindStatus("");
  const preferenceNote = hasWatchFindPreference() ? ` ${watchFindLabel()} wasn’t verified.` : "";
  stopWatchAuto(`Playback confirmed on ${WATCH_SOURCES[watchState.source]}.${preferenceNote}`);
}

function observeWatchAutoPlayback({ currentTime, duration, season, episode, isPlayback }) {
  const attempt = watchState.autoAttempt;
  if (!attempt) return true;
  if (!isPlayback || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime) || currentTime < 0) return false;
  if (watchState.isShow && (
    (!watchState.isAnime && Number(season ?? watchState.season) !== watchState.season) ||
    Number(episode ?? watchState.episode) !== watchState.episode
  )) return false;
  if (attempt.lastTime === null) {
    attempt.lastTime = currentTime;
    return false;
  }
  const elapsed = currentTime - attempt.lastTime;
  if (elapsed < 0 || elapsed >= 0.25) attempt.lastTime = currentTime;
  attempt.playing ||= elapsed >= 0.25 && elapsed <= 15;
  if (!attempt.playing || watchState.findRequest) return false;
  keepWorkingWatchSource();
  return true;
}

function tryFallbackSource() {
  if (watchState.autoAttempt) advanceWatchAuto();
  else setWatchSource(nextWatchSource());
}

function reloadWatchFrame() {
  if (!watchState.embedId) return;
  flushWatchProgress();
  stopWatchAuto();
  const resumeTime = watchState.lastSavedTime;
  loadWatchFrame(resumeTime);
  showToast("Reloading stream…");
}

function openWatchExternal() {
  const item = getWatchItem();
  if (!item || !watchState.embedId) return;
  const quality = ($("#watch-quality-select") && $("#watch-quality-select").value) || "1080p";
  const resumeTime = watchState.lastSavedTime;
  const url = buildWatchUrl(item, watchState.embedId, watchState.season, watchState.episode, quality, resumeTime);
  window.open(url, "_blank", "noopener,noreferrer");
}

function getWatchItem() {
  if (watchState.itemId) {
    return state.items.find((i) => i.id === watchState.itemId) || null;
  }
  return watchState.externalItem || null;
}

function watchEpisodeCacheKey(item, seasonNumber) {
  if (item.category !== "show" || !watchState.embedId) return null;
  return watchState.itemId && item.external_source === "tmdb_tv"
    ? `${watchState.itemId}:${seasonNumber}`
    : `tmdb_tv:${watchState.embedId}:${seasonNumber}`;
}

async function loadWatchEpisodeGuide(key, seasonNumber) {
  if (watchEpisodeLoads.has(key)) return;
  watchEpisodeLoads.add(key);
  const path = /^\d+:/.test(key)
    ? `/api/items/${watchState.itemId}/season/${seasonNumber}`
    : "/api/explore/season?" + new URLSearchParams({ id: watchState.embedId, season: seasonNumber });
  try {
    const data = await api(path);
    state.detailSeasonCache.set(key, Array.isArray(data.episodes) ? data.episodes : []);
  } catch {
    state.detailSeasonCache.set(key, []);
  } finally {
    watchEpisodeLoads.delete(key);
    const item = getWatchItem();
    if (item && !$("#watch-episode-panel").classList.contains("hidden") &&
        watchEpisodeCacheKey(item, watchState.browseSeason) === key) {
      renderWatchEpisodePanel();
    }
  }
}

function renderWatchEpisodePanel() {
  const host = $("#watch-season-list");
  const item = getWatchItem();
  if (!item || !watchState.isShow || !watchState.seasons.length) return;
  const seasons = watchState.seasons;
  const season = seasons.find((entry) => Number(entry.season) === watchState.browseSeason)
    || seasons.find((entry) => Number(entry.season) === watchState.season) || seasons[0];
  const number = Number(season.season);
  const index = seasons.indexOf(season);
  watchState.browseSeason = number;
  const cacheKey = watchEpisodeCacheKey(item, number);
  const guide = cacheKey ? state.detailSeasonCache.get(cacheKey) : [];
  const byNumber = new Map((guide || []).map((entry) => [Number(entry.episode_number), entry])
    .filter(([episode]) => Number.isInteger(episode) && episode > 0));
  const count = Math.max(Number(season.total_episodes) || 0, ...byNumber.keys(), 0);
  if (count > (Number(season.total_episodes) || 0)) {
    season.total_episodes = count;
    populateWatchEpisodeSelects();
  }
  const watched = Math.min(count, Number(season.watched_episodes) || 0);
  $("#watch-tracker-summary").textContent = watchState.itemId
    ? `${watched} / ${count} watched`
    : `${count} ${count === 1 ? "episode" : "episodes"}`;
  const focusId = host.contains(document.activeElement)
    ? document.activeElement.dataset.selectFor || document.activeElement.id : null;
  const previousList = host.querySelector(".watch-episode-items");
  const scrollTop = previousList?.dataset.season === String(number) ? previousList.scrollTop : 0;
  host.innerHTML = `
    ${seasons.length > 1 ? `<label class="watch-browse-season">Season
      <select id="watch-browse-season">${seasons.map((entry) =>
        `<option value="${Number(entry.season)}"${entry === season ? " selected" : ""}>${esc(entry.name || `Season ${entry.season}`)}</option>`).join("")}</select>
    </label>` : ""}
    <ol class="watch-episode-items" data-season="${number}" aria-label="Episode list">
      ${Array.from({ length: count }, (_, offset) => {
        const episode = offset + 1;
        const details = byNumber.get(episode);
        const current = number === watchState.season && episode === watchState.episode;
        const seen = Boolean(watchState.itemId) && episodeIsWatched(season, episode);
        const title = details?.name || `Episode ${episode}`;
        const resume = episodeResume(item, number, episode);
        const meta = [details?.name ? `Episode ${episode}` : "", details?.runtime ? `${details.runtime} min` : "",
          current ? "Selected" : seen ? "Watched" : resume > 5 ? "Resume " + formatDuration(resume) : ""].filter(Boolean).join(" · ");
        return `<li><button type="button" id="watch-play-episode-${episode}" class="watch-episode-row"
          data-watch-play-episode="${episode}"${current ? ' aria-current="true"' : ""}>
          <span class="watch-episode-art" aria-hidden="true">
            ${details?.still_url ? `<img src="${esc(details.still_url)}" alt="" loading="lazy" decoding="async">` : ""}
            <span>${String(episode).padStart(2, "0")}</span>
          </span>
          <span class="watch-episode-copy"><strong>${esc(title)}</strong>${meta ? `<small>${esc(meta)}</small>` : ""}</span>
          <span class="watch-episode-symbol" aria-hidden="true">${current ? "▶" : seen ? "✓" : "›"}</span>
        </button></li>`;
      }).join("")}
    </ol>
    ${watchState.itemId ? `<div class="watch-episode-tools" role="group" aria-label="Track season progress">
      <button type="button" id="watch-episode-minus" class="watch-action" aria-label="Remove one watched episode"${watched <= 0 ? " disabled" : ""}>−1</button>
      <button type="button" id="watch-episode-plus" class="watch-action" aria-label="Add one watched episode"${watched >= count ? " disabled" : ""}>+1</button>
      <button type="button" id="watch-episode-done" class="watch-action"${watched >= count ? " disabled" : ""}>Mark season watched</button>
    </div>` : ""}
  `;
  const list = host.querySelector(".watch-episode-items");
  list.scrollTop = scrollTop;
  if (!previousList || previousList.dataset.season !== String(number)) {
    const current = list.querySelector('[aria-current="true"]');
    if (current) list.scrollTop = Math.max(0, current.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3);
  }
  if (focusId) {
    const next = document.getElementById(focusId);
    focusCompactSelect(next && !next.disabled ? next : list.querySelector('[aria-current="true"]') || $("#close-watch-episode-panel"));
  }
  const picker = $("#watch-browse-season");
  if (picker) picker.onchange = () => {
    watchState.browseSeason = Number(picker.value);
    renderWatchEpisodePanel();
  };
  host.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const episode = Number(button.dataset.watchPlayEpisode);
    if (episode && (watchState.season !== number || watchState.episode !== episode)) {
      watchState.season = number;
      watchState.episode = episode;
      playWatchEpisode();
    } else if (button.id === "watch-episode-minus") stepWatchSeasonWatched(index, -1);
    else if (button.id === "watch-episode-plus") stepWatchSeasonWatched(index, 1);
    else if (button.id === "watch-episode-done") completeWatchSeason(index);
  };
  if (cacheKey && guide === undefined) loadWatchEpisodeGuide(cacheKey, number);
}

async function persistWatchTracker(season, message) {
  const itemId = watchState.itemId;
  if (!itemId) return;
  const change = { season: season.season, watched: season.watched_episodes };
  watchState.trackerPending = change;

  try {
    await queueWatchWrite(itemId, async () => {
      const index = state.items.findIndex((item) => item.id === itemId);
      const updated = await api(`/api/items/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ season_progress: change }),
      });
      if (index !== -1) state.items[index] = updated;
      if (watchState.trackerPending === change) {
        watchState.trackerPending = null;
        watchState.seasons = getWatchSeasonsList(updated);
        renderWatchEpisodePanel();
        showToast(message);
      }
      renderContinueWatching();
      renderCounts();
      api("/api/stats").then((stats) => { state.stats = stats; renderStats(); }).catch(() => {});
      if (state.page === "detail" && state.detailId === updated.id) renderDetailPage(updated.id);
    });
  } catch (error) {
    if (watchState.trackerPending === change) {
      watchState.trackerPending = null;
      const item = getWatchItem();
      if (item) watchState.seasons = getWatchSeasonsList(item);
      renderWatchEpisodePanel();
      showToast(`Could not save episode progress: ${error.message}`);
    }
  }
}

function stepWatchSeasonWatched(index, delta) {
  if (!watchState.itemId) return;
  const season = watchState.seasons[index];
  if (!season) return;
  const total = Math.max(0, Number(season.total_episodes) || 0);
  const current = Math.max(0, Number(season.watched_episodes) || 0);
  const next = Math.max(0, Math.min(total, current + delta));
  if (next === current) return;
  season.watched_episodes = next;
  renderWatchEpisodePanel();
  persistWatchTracker(season, `${season.name || "Season"} • ${next} / ${total} watched`);
}

function completeWatchSeason(index) {
  if (!watchState.itemId) return;
  const season = watchState.seasons[index];
  if (!season) return;
  const total = Math.max(0, Number(season.total_episodes) || 0);
  if (Number(season.watched_episodes) === total) return;
  season.watched_episodes = total;
  renderWatchEpisodePanel();
  persistWatchTracker(season, `${season.name || "Season"} marked complete`);
}

function toggleWatchEpisodePanel(force) {
  const panel = $("#watch-episode-panel");
  const btn = $("#btn-watch-episodes");
  if (!panel || !btn) return;
  const open = typeof force === "boolean" ? force : panel.classList.contains("hidden");
  if (open && !watchState.isShow) return;
  const focusWasInside = !open && panel.contains(document.activeElement);
  panel.classList.toggle("hidden", !open);
  btn.setAttribute("aria-expanded", String(open));
  btn.classList.toggle("is-active", open);
  if (open) {
    toggleWatchOptions(false);
    watchState.browseSeason = watchState.season;
    $("#watch-season-list").innerHTML = "";
    renderWatchEpisodePanel();
    if (window.matchMedia("(max-width: 999px)").matches) $("#close-watch-episode-panel").focus();
  } else if (focusWasInside) {
    btn.focus();
  }
}

function prepareWatchControls() {
  const quality = $("#watch-quality-select");
  setCompactSelectValue(quality, localStorage.getItem("cinelite_quality") || "1080p");
  if (!quality.value) setCompactSelectValue(quality, "1080p");
  restoreWatchFindPreferences();
  const savedSource = localStorage.getItem("cinelite_source");
  watchState.source = hasWatchFindPreference() ? "vidrift" : Object.hasOwn(WATCH_SOURCES, savedSource) ? savedSource : "cinelite";
  setCompactSelectValue($("#watch-source-select"), watchState.source);
  syncWatchSourceControls();
  $("#watch-episode-step-controls").classList.toggle("hidden", !watchState.isShow);
  $("#btn-watch-episodes").classList.toggle("hidden", !watchState.isShow);
  const save = $("#btn-watch-save-watchlist");
  save.classList.toggle("hidden", Boolean(watchState.itemId));
  save.disabled = false;
  save.textContent = "Add to Watchlist";
  toggleWatchEpisodePanel(false);
  populateWatchEpisodeSelects();
}

function toggleWatchOptions(open = $("#watch-options").hidden) {
  const panel = $("#watch-options");
  if (!open && !panel.hidden && panel.contains(document.activeElement)) $("#btn-watch-options").focus();
  panel.hidden = !open;
  $("#btn-watch-options").setAttribute("aria-expanded", String(open));
  if (open) {
    toggleWatchEpisodePanel(false);
    $("#close-watch-options").focus();
  }
}

function showWatchPlayer(resumeTime) {
  const modal = $("#watch-modal");
  stopWatchAuto();
  if (!modal.open) watchReturnFocus = document.activeElement;
  $("#watch-modal-card").classList.remove("is-theater", "is-expanded");
  $("#btn-watch-theater").setAttribute("aria-pressed", "false");
  syncWatchFullscreenControl();
  toggleWatchOptions(false);
  const poster = $("#watch-title-poster");
  const posterUrl = safeExternalHref(posterUrlForSize(getWatchItem()?.poster_url, "w185"));
  poster.hidden = !posterUrl;
  if (posterUrl) poster.src = posterUrl;
  else poster.removeAttribute("src");
  loadWatchFrame(resumeTime);
  modal.classList.remove("hidden");
  if (!modal.open) modal.showModal();
  $("#watch-modal-card").scrollTop = 0;
  lockPageScroll();
}

async function openWatchModal(itemId, overrideSeason = null, overrideEpisode = null) {
  let item = state.items.find((i) => i.id === itemId);
  if (!item) return;
  const request = ++watchOpenRequest;

  let extras = state.extrasCache.get(item.id);
  const ready = item.external_id && (
    item.external_source === "tmdb_movie" ||
    (item.external_source === "tmdb_tv" && item.seasons_data?.length && Number(item.total_episodes) > 1)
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
  if (request !== watchOpenRequest) return;
  const next = !overrideEpisode && item.playback_progress >= 90
    ? seasons.find(entry => entry.watched_episodes < entry.total_episodes) : null;
  const requestedSeason = overrideSeason || next?.season || item.current_season || seasons[0]?.season || 1;
  const selectedSeason = seasons.find(entry => Number(entry.season) === Number(requestedSeason)) || seasons[0];
  const initialSeason = Number(selectedSeason?.season) || 1;
  const initialEpisode = Math.max(1, Math.min(
    Number(selectedSeason?.total_episodes) || 1,
    Number(overrideEpisode) || (next ? firstUnwatchedEpisode(next) : Number(item.current_episode)) || 1,
  ));
  const resumeTime = isShow ? episodeResume(item, initialSeason, initialEpisode)
    : item.playback_progress >= 90 ? 0 : Number(item.playback_time) || 0;

  flushWatchProgress();
  watchState.itemId = item.id;
  watchState.externalItem = null;
  watchState.season = initialSeason;
  watchState.episode = initialEpisode;
  watchState.isShow = isShow;
  watchState.isAnime = isAnime;
  watchState.embedId = embedId;
  watchState.seasons = getWatchSeasonsList(item, extras).map((s) => ({ ...s }));
  resetWatchPlayback(resumeTime);
  watchState.trackerPending = null;

  prepareWatchControls();
  showWatchPlayer(resumeTime);
}

async function openWatchForExternal(entry, providedExtras = null) {
  if (!entry) return;
  if (entry.already_in_library && entry.already_in_library.id) {
    return openWatchModal(Number(entry.already_in_library.id));
  }
  const request = ++watchOpenRequest;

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

  if (request !== watchOpenRequest) return;
  flushWatchProgress();
  watchState.itemId = null;
  watchState.externalItem = entry;
  watchState.season = Number(seasons[0]?.season) || 1;
  watchState.episode = 1;
  watchState.isShow = isShow;
  watchState.isAnime = isAnime;
  watchState.embedId = embedId;
  watchState.seasons = seasons;
  resetWatchPlayback();
  watchState.trackerPending = null;

  prepareWatchControls();
  showWatchPlayer(0);
}

function closeWatchModal() {
  const modal = $("#watch-modal");
  if (!modal.open) return;
  watchOpenRequest++;
  flushWatchProgress();
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  clearTimeout(watchState.loadTimer);
  stopWatchAuto();
  cancelWatchFind();
  setPlayerLoading("#watch-loading-overlay", false);
  modal.close();
  modal.classList.add("hidden");
  unlockPageScroll();
  $("#watch-frame").removeAttribute("src");
  resetWatchPlayback();
  $("#watch-modal-card").classList.remove("is-theater", "is-expanded");
  $("#btn-watch-theater").setAttribute("aria-pressed", "false");
  syncWatchFullscreenControl();
  const saveWatchlistBtn = $("#btn-watch-save-watchlist");
  if (saveWatchlistBtn) saveWatchlistBtn.classList.add("hidden");
  toggleWatchEpisodePanel(false);
  watchState.itemId = null;
  watchState.externalItem = null;
  watchState.embedId = null;
  watchState.trackerPending = null;
  const focusTarget = watchReturnFocus?.isConnected
    ? watchReturnFocus
    : $("#btn-watch-now") || $(".tab-btn[aria-current='page']");
  focusTarget?.focus({ preventScroll: true });
  watchReturnFocus = null;
}

function toggleWatchTheater() {
  const card = $("#watch-modal-card");
  const active = card.classList.toggle("is-theater");
  $("#btn-watch-theater").setAttribute("aria-pressed", String(active));
}

async function toggleWatchFullscreen() {
  const stage = $("#watch-stage");
  const card = $("#watch-modal-card");
  if (card.classList.contains("is-expanded")) {
    card.classList.remove("is-expanded");
  } else if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
  } else {
    try {
      await stage.requestFullscreen();
    } catch {
      if (!$("#watch-modal").open) return;
      card.classList.add("is-expanded");
      $("#btn-watch-fullscreen").focus();
    }
  }
  syncWatchFullscreenControl();
}

function syncWatchFullscreenControl() {
  const active = document.fullscreenElement === $("#watch-stage") || $("#watch-modal-card").classList.contains("is-expanded");
  $("#btn-watch-fullscreen").setAttribute("aria-pressed", String(active));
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
  playWatchEpisode();
}

function renderWatchProgress(progress) {
  $("#watch-progress").hidden = false;
  $("#watch-progress-time").textContent = `${formatDuration(progress.currentTime)} / ${formatDuration(progress.duration)}`;
  $("#watch-progress-bar").value = progress.progress;
}

function recordWatchProgress({ currentTime, duration, progress, completed, season, episode, isPlayback, paused }) {
  const isShow = watchState.isShow;
  const activeSeason = watchState.season;
  const activeEpisode = watchState.episode;
  if (isShow && (
    (!watchState.isAnime && season != null && Number(season) !== activeSeason) ||
    (episode != null && Number(episode) !== activeEpisode)
  )) return;
  const time = Number(currentTime ?? watchState.progress?.currentTime);
  const total = Number(duration || watchState.progress?.duration);
  if (!Number.isFinite(time) || time < 0 || !Number.isFinite(total) || total <= 0) return;
  if (Date.now() < watchState.resumeUntil && time + 10 < watchState.pendingResumeTarget && !completed) return;
  if (!observeWatchAutoPlayback({ currentTime: time, duration: total, season, episode, isPlayback })) return;
  watchState.resumeUntil = 0;

  const percentage = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : time / total * 100));
  const previous = watchState.progress;
  const sample = {
    currentTime: Math.min(time, total), duration: total, progress: percentage,
    completed: Boolean(completed) || percentage >= 95,
    season: activeSeason, episode: activeEpisode,
  };
  watchState.progress = sample;
  watchState.lastSavedTime = sample.currentTime;
  renderWatchProgress(sample);
  setWatchConnection(sample.completed ? "Completed" : paused ? "Paused" : "Playing", "playing");
  setWatchRecovery();
  setPlayerLoading("#watch-loading-overlay", false);
  clearTimeout(watchState.loadTimer);
  if (watchState.itemId) syncPlaybackToServer(sample, paused || (sample.completed && !previous?.completed));
}

function flushWatchProgress() {
  if (watchState.itemId && watchState.progress) syncPlaybackToServer(watchState.progress, true);
}

function queueWatchWrite(itemId, operation) {
  const previous = watchWrites.get(itemId);
  const next = (previous ? previous.catch(() => {}) : Promise.resolve()).then(operation);
  watchWrites.set(itemId, next);
  const clear = () => {
    if (watchWrites.get(itemId) === next) watchWrites.delete(itemId);
  };
  next.then(clear, clear);
  return next;
}

function syncPlaybackToServer(sample, force = false) {
  const itemId = watchState.itemId;
  if (!itemId) return;
  const queued = watchState.queuedProgress;
  const now = Date.now();
  const delta = queued ? Math.abs(sample.currentTime - queued.currentTime) : Infinity;
  if (queued && delta < 0.5 && queued.completed === sample.completed) return;
  if (!force && now - watchState.lastSyncedAt < 8000 && delta < 10) return;
  watchState.queuedProgress = sample;
  watchState.lastSyncedAt = now;
  $("#watch-sync-status").textContent = "Saving progress…";

  return queueWatchWrite(itemId, async () => {
    const updated = await api(`/api/items/${itemId}/progress`, {
      method: "POST",
      keepalive: true,
      body: JSON.stringify({
        current_time: sample.currentTime, duration: sample.duration, progress: sample.progress,
        completed: sample.completed, season: sample.season, episode: sample.episode,
      }),
    });
    const index = state.items.findIndex((item) => item.id === updated.id);
    const previous = state.items[index];
    if (index !== -1) state.items[index] = updated;
    const seasonsChanged = JSON.stringify(previous?.seasons_data) !== JSON.stringify(updated.seasons_data);
    if (watchState.itemId === itemId && watchState.queuedProgress === sample) {
      $("#watch-sync-status").textContent = "Progress saved";
    }
    if (seasonsChanged && watchState.itemId === itemId && !watchState.trackerPending) {
      watchState.seasons = getWatchSeasonsList(updated).map((season) => ({ ...season }));
      if (watchState.isShow && !$("#watch-episode-panel").classList.contains("hidden")) renderWatchEpisodePanel();
    }
    if (state.page === "detail" && state.detailId === itemId) {
      if (seasonsChanged) renderDetailPage(itemId);
      const watchBtn = $("#btn-watch-now");
      if (watchBtn) watchBtn.textContent = watchActionLabel(updated);
      if (["show", "anime_show"].includes(updated.category)) {
        document.querySelectorAll("#detail-page-body .status-pill").forEach((button) => {
          button.classList.toggle("active", button.dataset.statusVal === updated.status);
        });
      }
    }
    renderContinueWatching();
    renderCounts();
    if (previous?.status !== updated.status || seasonsChanged) {
      api("/api/stats").then((stats) => { state.stats = stats; renderStats(); }).catch(() => {});
    }
  }).catch(() => {
    if (watchState.itemId === itemId && watchState.queuedProgress === sample) {
      watchState.queuedProgress = null;
      watchState.lastSyncedAt = 0;
      $("#watch-sync-status").textContent = "Progress couldn’t be saved yet.";
    }
  });
}
