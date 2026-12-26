function extractYouTubeKey(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{6,20}$/.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.hostname.includes("youtu.be")) return parsed.pathname.replace(/^\/+/, "").split("/")[0];
    if (parsed.searchParams.get("v")) return parsed.searchParams.get("v");
    const embedMatch = parsed.pathname.match(/\/(?:embed|shorts)\/([^/?#]+)/);
    if (embedMatch) return embedMatch[1];
  } catch {
    // Fall back to raw value
  }
  return raw;
}

function openTrailerModal(title, youtubeKey) {
  const cleanKey = extractYouTubeKey(youtubeKey);
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(cleanKey)) return;
  trailerState.title = title;
  trailerState.key = cleanKey;
  $("#trailer-modal-title").textContent = `${title} — Trailer`;
  const originParam = window.location.origin && window.location.origin !== "null"
    ? `&origin=${encodeURIComponent(window.location.origin)}`
    : "";
  setPlayerLoading("#trailer-loading-overlay", true);
  $("#trailer-external").href = "https://www.youtube.com/watch?v=" + encodeURIComponent(cleanKey);
  $("#trailer-status").textContent = "Loading trailer…";
  clearTimeout(trailerState.loadTimer);
  trailerState.loadTimer = setTimeout(() => {
    setPlayerLoading("#trailer-loading-overlay", false);
    $("#trailer-status").textContent = "Trailer is slow to load. Try YouTube.";
  }, 7000);
  $("#trailer-frame").src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(cleanKey)}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1${originParam}`;
  $("#trailer-modal-card").classList.remove("is-theater");
  $("#btn-trailer-theater").setAttribute("aria-pressed", "false");
  openUtilityDialog($("#trailer-modal"), $("#close-trailer-modal"));
}

function reloadTrailerFrame() {
  if (!trailerState.key) return;
  openTrailerModal(trailerState.title, trailerState.key);
  showToast("Reloading trailer…");
}

function closeTrailerModal() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  clearTimeout(trailerState.loadTimer);
  setPlayerLoading("#trailer-loading-overlay", false);
  $("#trailer-modal").close();
  $("#trailer-frame").removeAttribute("src");
  $("#trailer-modal-card").classList.remove("is-theater");
  $("#btn-trailer-theater").setAttribute("aria-pressed", "false");
}

function toggleTrailerTheater() {
  const card = $("#trailer-modal-card");
  const active = card.classList.toggle("is-theater");
  $("#btn-trailer-theater").setAttribute("aria-pressed", String(active));
}

async function toggleTrailerFullscreen() {
  const stage = $("#trailer-stage");
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    showToast("Full screen is unavailable in this browser.");
  }
}
