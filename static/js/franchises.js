function posterUrlForSize(url, size = "w342") {
  return String(url || "").replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/)/, `$1${size}$2`);
}

const FRANCHISES = [
  { slug: "marvel-television", name: "Marvel", theme: "marvel", entries: MARVEL_RELEASES,
    summary: "Films, series premieres, and selected seasons across the MCU and X-Men.",
    covers: ["movie1726", "movie284054", "movie118340"].map(file => "/assets/marvel/" + file + ".jpg") },
  { slug: "dc", name: "DC", theme: "dc", entries: DC_RELEASES,
    summary: "Films and series across DC continuities.",
    covers: ["movie1924", "movie414906", "movie155"].map(file => "/assets/dc/" + file + ".jpg") },
  ...FRANCHISE_CATALOG.map(({ releases, covers, ...franchise }) => ({
    ...franchise,
    covers,
    entries: releases.map(([id, title, date, posterPath, kind, continuity]) => {
      const thumbnail = "/assets/franchises" + posterPath;
      const remotePoster = posterPath ? "https://image.tmdb.org/t/p/w342" + posterPath : "";
      return {
        id, title, date, kind, continuity, year: Number(date.slice(0, 4)) || null,
        format: kind === "movie" ? "Film" : "Series",
        poster: covers.includes(thumbnail) ? thumbnail : remotePoster,
        remotePoster,
      };
    }),
  })),
];

const FRANCHISE_YEAR_RANGES = [2000, 2010, 2020, 0];
const savedFranchiseYear = Number(localStorage.getItem("ml_franchise_start_year") ?? 2000);
let franchiseStartYear = FRANCHISE_YEAR_RANGES.includes(savedFranchiseYear) ? savedFranchiseYear : 2000;

function franchiseYearSelect() {
  return `<span class="select-shell franchise-year-range">
    <select id="franchise-start-year" aria-label="Franchise release years">
      ${FRANCHISE_YEAR_RANGES.map(year => `<option value="${year}"${year === franchiseStartYear ? " selected" : ""}>${year ? year + " onward" : "All years"}</option>`).join("")}
    </select><span class="select-chevron" aria-hidden="true"></span>
  </span>`;
}

function bindFranchiseYearSelect(container, refresh) {
  container.querySelector("#franchise-start-year").onchange = event => {
    franchiseStartYear = Number(event.target.value);
    localStorage.setItem("ml_franchise_start_year", String(franchiseStartYear));
    refresh();
  };
}

function franchiseInYearRange(entry) {
  return !entry.year || entry.year >= franchiseStartYear;
}

function franchiseFromPath(path = location.pathname) {
  const match = path.match(/^\/franchises\/([a-z0-9-]+)\/?$/);
  return match ? FRANCHISES.find(franchise => franchise.slug === match[1]) : undefined;
}

function franchiseReleaseDate(entry) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date || "")) return entry.year ? String(entry.year) : "Release TBA";
  return new Intl.DateTimeFormat(undefined, {month:"short", day:"numeric", year:"numeric"})
    .format(new Date(entry.date + "T12:00:00"));
}

function franchiseReleaseUpcoming(entry) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return /^\d{4}-\d{2}-\d{2}$/.test(entry.date || "")
    ? new Date(entry.date + "T00:00:00") > now : entry.year > now.getFullYear();
}

function franchiseLibraryItem(entry) {
  const source = entry.kind === "movie" ? "tmdb_movie" : "tmdb_tv";
  return state.items.find(item => entry.id && item.external_source === source && String(item.external_id) === String(entry.id))
    || state.items.find(item => item.title === (entry.seriesTitle || entry.title) && item.year === (entry.seriesYear || entry.year) &&
      (entry.kind === "movie" ? ["movie", "anime_movie"].includes(item.category) : ["show", "anime_show"].includes(item.category)));
}

function franchiseProgress(entry) {
  const item = franchiseLibraryItem(entry);
  const seasonNumber = Number(entry.title.match(/ · Season (\d+)$/)?.[1]);
  if (!item) return "";
  const season = seasonNumber && item.seasons_data?.find(part => part.season === seasonNumber);
  if (seasonNumber) return season ? season.watched_episodes + "/" + season.total_episodes + " watched" : "Season not tracked";
  return { completed: "Watched", watching: "Watching", plan_to_watch: "Watchlist", none: "Not started" }[item.status] || "";
}

function franchiseReleaseWatched(progress) {
  const counts = progress.match(/^(\d+)\/(\d+) watched$/);
  return progress === "Watched" || Boolean(counts && counts[1] === counts[2]);
}

async function openFranchiseRelease(button) {
  const entry = franchiseFromPath()?.entries[Number(button.dataset.franchiseRelease)];
  if (!entry) return;
  const saved = franchiseLibraryItem(entry);
  if (saved) {
    openDetailPage(saved.id);
    const seasonNumber = Number(entry.title.match(/ · Season (\d+)$/)?.[1]);
    const guide = seasonNumber && document.querySelector('[data-season-episodes="' + seasonNumber + '"]')?.closest("details");
    if (guide) {
      guide.open = true;
      requestAnimationFrame(() => guide.scrollIntoView({ block: "center" }));
    }
    return;
  }
  const category = entry.kind === "movie" ? "movie" : "show";
  if (entry.id) return openExploreTitlePage({
    title:entry.seriesTitle || entry.title, year:entry.seriesYear || entry.year, category, external_source:category === "movie" ? "tmdb_movie" : "tmdb_tv",
    external_id:String(entry.id), poster_url:entry.remotePoster || entry.poster || null, genres:[]
  }, { returnTab: "franchises" });
  const params = new URLSearchParams({q:entry.title,type:category,page:"1"});
  try {
    const response = await api("/api/search/online?" + params);
    const match = response.results.find(item => item.year === entry.year && item.title.toLowerCase() === entry.title.toLowerCase());
    if (match) return openExploreTitlePage(match, { returnTab: "franchises" });
  } catch { /* The timeline stays available offline. */ }
  showToast("Title details are currently unavailable.");
}

function franchiseReleaseCard(entry, index) {
  const artwork = franchiseLibraryItem(entry)?.poster_url || entry.poster;
  const progress = franchiseProgress(entry);
  return `<article class="marvel-tv-poster-card">
    <button type="button" class="marvel-tv-poster" data-franchise-release="${index}" aria-label="View ${esc(entry.title)}">
      <span class="marvel-tv-poster-fallback" aria-hidden="true"><small>${esc(entry.format)}</small><strong>${esc(entry.title)}</strong></span>
      ${artwork ? `<img src="${esc(artwork)}" alt="" loading="lazy" decoding="async">` : ""}
    </button>
    <div class="marvel-tv-poster-copy"><span>${esc(franchiseReleaseDate(entry))}</span><strong>${esc(entry.title)}</strong><small>${esc(entry.continuity)}</small>${progress ? `<small class="franchise-tracked">${esc(progress)}</small>` : ""}</div></article>`;
}

function renderFranchiseTimeline(container, { slug, name, entries, summary = "Selected films and series in release order." }) {
  document.title = name + " release timeline | MovieList";
  container.className = "marvel-tv-history" + (slug === "dc" ? " dc-timeline" : "");
  container.innerHTML = `<a class="marvel-tv-back" href="/franchises" data-close-franchise>← Back to Franchises</a>
    <header class="collection-heading timeline-heading"><h1>${esc(name)} release timeline</h1>
    <p>${esc(summary)}</p></header>
    <div class="browse-toolbar compact-toolbar" role="group" aria-label="Timeline search and filters">
      <div class="browse-field browse-search browse-primary">
        <label class="browse-field-name" for="timeline-query">Find a release</label>
        <input id="timeline-query" type="search" placeholder="Find a release">
      </div>
      <div class="browse-field browse-sort browse-primary">
        <label class="browse-field-name" for="timeline-year">Jump to year</label>
        <span class="select-shell">
          <select id="timeline-year"><option value="">Year</option></select>
          <span class="select-chevron" aria-hidden="true"></span>
        </span>
      </div>
      <button type="button" id="btn-timeline-filters" class="btn browse-filter-toggle" data-browse-filters aria-expanded="false" aria-controls="timeline-filters">Filters</button>
      <div class="browse-filter-panel" id="timeline-filters" role="group" aria-label="Release filters" popover="manual" hidden>
        <div class="browse-type-field">
          <span class="browse-field-name" id="timeline-type-label">Release type</span>
          <div class="browse-toggle-group marvel-filters" role="group" aria-labelledby="timeline-type-label">
            ${["All releases", "Movies", "Series", "Upcoming"].map((label, i) => `<button type="button" class="pill" data-period="${i}" aria-pressed="${!i}">${label}</button>`).join("")}
          </div>
        </div>
        <div class="browse-fields">
          <div class="browse-field">
            <label class="browse-field-name" for="timeline-continuity">Continuity</label>
            <span class="select-shell"><select id="timeline-continuity">
              <option value="">All continuities</option>
              ${[...new Set(entries.map(entry => entry.continuity))].sort().map(name => `<option>${esc(name)}</option>`).join("")}
            </select><span class="select-chevron" aria-hidden="true"></span></span>
          </div>
          <div class="browse-field">
            <label class="browse-field-name" for="timeline-tracking">Tracking</label>
            <span class="select-shell"><select id="timeline-tracking">
              <option value="">All releases</option><option value="completed">Watched</option><option value="remaining">Unwatched</option>
            </select><span class="select-chevron" aria-hidden="true"></span></span>
          </div>
        </div>
        <div class="browse-filter-actions">
          <button type="button" class="browse-reset" id="btn-reset-timeline-filters" disabled>Clear filters</button>
          <button type="button" class="browse-filter-done" data-close-browse-filters>Done</button>
        </div>
      </div>
    </div>
    <div class="timeline-meta">
      <p class="section-hint" id="timeline-count" role="status"></p>
      ${franchiseYearSelect()}
    </div>
    <div class="marvel-tv-timeline"></div>
    <p class="marvel-catalog-credit">Release dates and artwork via <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a>. Upcoming dates may change.</p>`;
  const select = container.querySelector("#timeline-year");
  const query = container.querySelector("#timeline-query");
  const continuity = container.querySelector("#timeline-continuity");
  const tracking = container.querySelector("#timeline-tracking");
  const count = container.querySelector("#timeline-count");
  const filterToggle = container.querySelector("#btn-timeline-filters");
  const clearFilters = container.querySelector("#btn-reset-timeline-filters");
  const list = container.querySelector(".marvel-tv-timeline");
  list.addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.remove(); },true);
  let mode = 0;
  function draw() {
    const groups = new Map();
    const needle = query.value.trim().toLocaleLowerCase();
    let watched = 0;
    let shown = 0;
    for (const [index, entry] of entries.entries()) {
      if (!franchiseInYearRange(entry)) continue;
      if ((mode===1 && entry.kind!=="movie") || (mode===2 && entry.kind!=="tv") || (mode===3 && !franchiseReleaseUpcoming(entry))) continue;
      if (needle && !entry.title.toLocaleLowerCase().includes(needle)) continue;
      if (continuity.value && continuity.value !== entry.continuity) continue;
      const progress = franchiseProgress(entry);
      const completed = franchiseReleaseWatched(progress);
      if (tracking.value && completed !== (tracking.value === "completed")) continue;
      watched += Number(completed);
      shown++;
      const year = entry.year || "TBA";
      if (!groups.has(year)) groups.set(year, []);
      groups.get(year).push({ entry, index });
    }
    count.textContent = watched + " of " + shown + " releases watched";
    const filterCount = Number(mode !== 0) + Number(Boolean(continuity.value)) + Number(Boolean(tracking.value));
    filterToggle.textContent = filterCount ? "Filters (" + filterCount + ")" : "Filters";
    clearFilters.disabled = filterCount === 0;
    select.disabled = !shown;
    select.innerHTML = '<option value="">Year</option>' + [...groups.keys()].map(year => `<option>${year}</option>`).join("");
    const emptyMessage = franchiseStartYear ? "No releases match. Try All years or adjust your filters." : "No releases match these filters.";
    list.innerHTML = [...groups].map(([year,entries]) => `<section class="marvel-tv-era" id="marvel-year-${year}"><h2>${year}</h2><div class="marvel-tv-poster-grid">${entries.map(({ entry, index }) => franchiseReleaseCard(entry, index)).join("")}</div></section>`).join("") || `<p>${emptyMessage}</p>`;
    container.querySelectorAll("[data-period]").forEach(btn => btn.setAttribute("aria-pressed",String(Number(btn.dataset.period)===mode)));
  }
  container.querySelector(".marvel-filters").onclick = e => {const btn=e.target.closest("[data-period]"); if (btn) { mode = Number(btn.dataset.period); draw(); }};
  select.onchange = () => document.getElementById("marvel-year-"+select.value)?.scrollIntoView({block:"start"});
  query.addEventListener("input", draw);
  continuity.onchange = tracking.onchange = draw;
  clearFilters.onclick = () => {
    mode = 0;
    setCompactSelectValue(continuity, "");
    setCompactSelectValue(tracking, "");
    draw();
    container.querySelector('[data-period="0"]').focus({ preventScroll: true });
  };
  bindFranchiseYearSelect(container, draw);
  draw();
}

function franchiseCollectionCard({ slug, name, theme, entries, covers }, index) {
  const visibleEntries = entries.filter(franchiseInYearRange);
  const total = visibleEntries.length;
  const upcoming = visibleEntries.find(franchiseReleaseUpcoming);
  const watched = state.libraryLoaded && total
    ? visibleEntries.filter(entry => franchiseReleaseWatched(franchiseProgress(entry))).length : null;
  const posters = visibleEntries.filter(entry => entry.poster).map(entry => entry.poster);
  const artwork = [...new Set([...covers.filter(cover => posters.includes(cover)), ...posters])].slice(0, 3);
  return `<a class="franchise-card franchise-card-${esc(theme)}" href="/franchises/${esc(slug)}" data-open-franchise aria-label="Browse the ${esc(name)} release timeline" aria-describedby="${esc(slug)}-collection-total">
    <div class="franchise-card-art" aria-hidden="true">
      ${artwork.map(cover => `<img src="${esc(cover)}" width="120" height="180" alt="" loading="${index < 2 ? "eager" : "lazy"}" decoding="async">`).join("")}
    </div>
    <div class="franchise-card-copy">
      <h2>${esc(name)}</h2>
      <span class="franchise-card-total" id="${esc(slug)}-collection-total">${total} ${total === 1 ? "release" : "releases"}</span>
      ${upcoming ? `<span class="franchise-card-upcoming">Next: ${esc(upcoming.title)}</span>` : ""}
      ${watched === null ? "" : `<div class="franchise-card-tracking">
        <span>${watched} of ${total} watched</span>
        <progress max="${total}" value="${watched}" aria-label="${esc(name)} releases watched"></progress>
      </div>`}
      <span class="franchise-card-cta">Browse timeline <span aria-hidden="true">→</span></span>
    </div>
  </a>`;
}

function renderFranchises(container) {
  const timeline = franchiseFromPath();
  if (timeline) return renderFranchiseTimeline(container, timeline);
  const previousQuery = container.querySelector("#franchise-query")?.value || "";
  document.title = "Franchises | MovieList";
  container.className = "franchise-rows";
  container.innerHTML = `<header class="collection-heading"><h1>Franchises</h1></header>
    <div class="browse-toolbar compact-toolbar franchise-search">
      <div class="browse-search browse-primary">
        <label class="browse-field-name" for="franchise-query">Find a franchise</label>
        <input type="search" id="franchise-query" placeholder="Find franchise" autocomplete="off">
      </div>
      ${franchiseYearSelect()}
    </div>
    <div class="franchise-card-grid"></div>
    <p class="section-hint" id="franchise-empty" role="status" hidden>No franchises match your search.</p>`;
  const query = container.querySelector("#franchise-query");
  const grid = container.querySelector(".franchise-card-grid");
  const empty = container.querySelector("#franchise-empty");
  const filter = () => {
    const text = query.value.trim().toLocaleLowerCase();
    const cards = [...grid.querySelectorAll("[data-open-franchise]")];
    cards.forEach((card, index) => {
      const { name, slug } = FRANCHISES[index];
      card.hidden = !name.toLocaleLowerCase().includes(text) && !slug.includes(text.replace(/\s+/g, "-"));
    });
    empty.hidden = cards.some(card => !card.hidden);
  };
  const draw = () => {
    grid.innerHTML = FRANCHISES.map(franchiseCollectionCard).join("");
    filter();
  };
  query.value = previousQuery;
  query.addEventListener("input", filter);
  bindFranchiseYearSelect(container, draw);
  draw();
}
