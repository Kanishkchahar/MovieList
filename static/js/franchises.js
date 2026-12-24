function posterUrlForSize(url, size = "w342") {
  return String(url || "").replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/)/, `$1${size}$2`);
}

function activeFranchiseEntries() {
  return location.pathname.includes("/franchises/dc") ? DC_RELEASES : MARVEL_RELEASES;
}

function marvelDate(entry) {
  if (!entry.date) return String(entry.year);
  return new Intl.DateTimeFormat(undefined, {month:"short", day:"numeric", year:"numeric"})
    .format(new Date(entry.date + "T12:00:00"));
}

function marvelUpcoming(entry) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return entry.date ? new Date(entry.date + "T00:00:00") > now : entry.year > now.getFullYear();
}

function marvelLibraryItem(entry) {
  const source = entry.kind === "movie" ? "tmdb_movie" : "tmdb_tv";
  return state.items.find(item => entry.id && item.external_source === source && String(item.external_id) === String(entry.id))
    || state.items.find(item => item.title === entry.title && item.year === entry.year);
}

async function openMarvelTimelineTitle(button) {
  const entry = activeFranchiseEntries()[Number(button.dataset.marvelPoster)];
  if (!entry) return;
  const saved = marvelLibraryItem(entry);
  if (saved) return openDetailPage(saved.id);
  const category = entry.kind === "movie" ? "movie" : "show";
  if (entry.id) return openExploreTitlePage({
    title:entry.seriesTitle || entry.title, year:entry.seriesYear || entry.year, category, external_source:category === "movie" ? "tmdb_movie" : "tmdb_tv",
    external_id:String(entry.id), poster_url:entry.remotePoster || null, genres:[]
  });
  const params = new URLSearchParams({q:entry.title,type:category,page:"1"});
  try {
    const response = await api("/api/search/online?" + params);
    const match = response.results.find(item => item.year === entry.year && item.title.toLowerCase() === entry.title.toLowerCase());
    if (match) return openExploreTitlePage(match);
  } catch { /* The timeline stays available offline. */ }
  showToast("Title details are currently unavailable.");
}

function marvelCard(entry) {
  const artwork = marvelLibraryItem(entry)?.poster_url || entry.poster;
  return `<article class="marvel-tv-poster-card">
    <button type="button" class="marvel-tv-poster" data-marvel-poster="${activeFranchiseEntries().indexOf(entry)}" aria-label="View ${esc(entry.title)}">
      <span class="marvel-tv-poster-fallback" aria-hidden="true"><small>${esc(entry.format)}</small><strong>${esc(entry.title)}</strong></span>
      ${artwork ? `<img src="${esc(artwork)}" alt="" loading="lazy" decoding="async">` : ""}
    </button>
    <div class="marvel-tv-poster-copy"><span>${esc(marvelDate(entry))}</span><strong>${esc(entry.title)}</strong><small>${esc(entry.continuity)}</small></div></article>`;
}

function renderMarvelTelevisionTimeline(container) {
  const isDC = location.pathname.includes("/franchises/dc");
  const entries = activeFranchiseEntries();
  const name = isDC ? "DC" : "Marvel";
  container.className = "marvel-tv-history" + (isDC ? " dc-timeline" : "");
  container.innerHTML = `<button type="button" class="marvel-tv-back" data-close-marvel-tv>← Back to Franchises</button>
    <header class="marvel-tv-history-heading"><h1>${name} release timeline</h1>
    <p>${isDC ? "Release order · DC films and series across their separate continuities." : "Release order · Films, series premieres and selected season premieres across the MCU and X-Men."}</p></header>
    <nav class="marvel-filters" aria-label="Timeline filters">
    ${["All releases","Movies","Series","Upcoming"].map((label,i) => `<button type="button" class="btn" data-period="${i}" aria-pressed="${!i}">${label}</button>`).join("")}
    <select aria-label="Jump to release year"><option value="">Jump to year</option></select></nav>
    <div class="marvel-tv-timeline"></div>
    <p class="marvel-catalog-credit">Catalog checked 24 Dec 2026. Release dates and artwork via <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a>. Upcoming dates may change.</p>`;
  const select = container.querySelector("select");
  const list = container.querySelector(".marvel-tv-timeline");
  list.addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.remove(); },true);
  function draw(mode) {
    const groups = new Map();
    for (const entry of entries) {
      if ((mode===1 && entry.kind!=="movie") || (mode===2 && entry.kind!=="tv") || (mode===3 && !marvelUpcoming(entry))) continue;
      if (!groups.has(entry.year)) groups.set(entry.year,[]);
      groups.get(entry.year).push(entry);
    }
    select.innerHTML = '<option value="">Jump to year</option>' + [...groups.keys()].map(year => `<option>${year}</option>`).join("");
    list.innerHTML = [...groups].map(([year,entries]) => `<section class="marvel-tv-era" id="marvel-year-${year}"><h2>${year}</h2><div class="marvel-tv-poster-grid">${entries.map(marvelCard).join("")}</div></section>`).join("") || "<p>No upcoming releases are listed yet.</p>";
    container.querySelectorAll("[data-period]").forEach(btn => btn.setAttribute("aria-pressed",String(Number(btn.dataset.period)===mode)));
  }
  container.querySelector(".marvel-filters").onclick = e => {const btn=e.target.closest("[data-period]"); if(btn) draw(Number(btn.dataset.period));};
  select.onchange = () => document.getElementById("marvel-year-"+select.value)?.scrollIntoView({block:"start"});
  draw(0);
}

function renderFranchises(container) {
  if (state.marvelTvOpen || location.pathname.includes("/franchises/dc")) return renderMarvelTelevisionTimeline(container);
  container.className = "franchise-rows";
  const upcoming = MARVEL_RELEASES.find(marvelUpcoming);
  container.innerHTML = `<h1>Franchises</h1><button type="button" class="collection-link" data-open-marvel-tv>
    <img src="/assets/marvel-television-logo.svg" alt="Marvel">
    <span><strong>Marvel release timeline</strong><small>${MARVEL_RELEASES.length} films, series and specials${upcoming ? ` · Next up: ${esc(upcoming.title)}` : ""}</small>
    <b>Browse releases →</b></span></button>
    <button type="button" class="collection-link dc-collection" data-open-dc>
      <span class="dc-wordmark" aria-hidden="true">DC</span>
      <span><strong>DC release timeline</strong><small>${DC_RELEASES.length} films and series · Batman, Superman and beyond</small>
      <b>Browse releases →</b></span>
    </button>`;
}
