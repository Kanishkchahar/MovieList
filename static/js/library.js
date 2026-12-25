function tabCategoryList(tab) {
  if (tab === "anime_show") return ["anime_show", "anime_movie"];
  if (tab === "movie" || tab === "show") return [tab];
  return [];
}

function getHomeBaseItems(tab) {
  if (tab === "watching") return state.items.filter((i) => i.status === "watching");
  if (tab === "watchlist") return state.items.filter((i) => i.status === "plan_to_watch");
  const cats = tabCategoryList(tab);
  return state.items.filter((i) => cats.includes(i.category) && i.status === "completed");
}

function getTabPoolItems(tab) {
  if (tab === "watching") return state.items.filter((i) => i.status === "watching");
  if (tab === "watchlist") return state.items.filter((i) => i.status === "plan_to_watch");
  const cats = tabCategoryList(tab);
  return state.items.filter((i) => cats.includes(i.category) && i.status === "completed");
}

function getFilteredLibraryItems() {
  const cats = tabCategoryList(state.tab);
  let list = state.items.filter((item) => {
    if (state.tab === "watching") {
      if (item.status !== "watching") return false;
    } else if (state.tab === "watchlist") {
      if (item.status !== "plan_to_watch") return false;
    } else {
      if (!cats.includes(item.category)) return false;
      if (item.status !== "completed" && state.rowFilter?.type !== "watchlist") return false;
    }
    if (state.rowFilter) {
      if (state.rowFilter.type === "watching" && item.status !== "watching") return false;
      if (state.rowFilter.type === "watchlist" && item.status !== "plan_to_watch") return false;
      if (state.rowFilter.type === "genre" && !(item.genres || []).some((g) => g.toLowerCase() === state.rowFilter.value.toLowerCase())) return false;
      if (state.rowFilter.type === "provider") {
        const p = state.providerMap.get(item.id);
        if (!p || !(p.providers || []).some((n) => n.toLowerCase() === state.rowFilter.value.toLowerCase())) return false;
      }
    }
    if (state.statusFilter !== "not_watchlist" && item.status !== state.statusFilter) return false;
    if (state.verdictFilter !== "all") {
      if (state.verdictFilter === "unrated" && item.verdict) return false;
      if (state.verdictFilter !== "unrated" && item.verdict !== state.verdictFilter) return false;
    }
    const tabQ = (state.tabQueries[state.tab] || "").trim().toLowerCase();
    if (tabQ) {
      const matchesTitle = item.title.toLowerCase().includes(tabQ);
      const matchesGenre = item.genres.some((g) => g.toLowerCase().includes(tabQ));
      if (!matchesTitle && !matchesGenre) return false;
    }
    if (state.genreFilter !== "all") {
      if (!item.genres.some((g) => g.toLowerCase() === state.genreFilter.toLowerCase())) return false;
    }
    return true;
  });

  const verdictOrder = { perfection: 1, go_for_it: 2, timepass: 3, skip_it: 4 };
  list.sort((a, b) => {
    if (state.sort === "title") return a.title.localeCompare(b.title);
    if (state.sort === "year") return (b.year || 0) - (a.year || 0);
    if (state.sort === "verdict") {
      const va = verdictOrder[a.verdict] || 9;
      const vb = verdictOrder[b.verdict] || 9;
      if (va !== vb) return va - vb;
      return b.updated_at.localeCompare(a.updated_at) || b.id - a.id;
    }
    return b.updated_at.localeCompare(a.updated_at) || b.id - a.id;
  });

  return list;
}

function updateGenreOptions() {
  const baseItems = state.items.filter((item) => {
    if (state.tab === "watching") return item.status === "watching";
    if (state.tab === "watchlist") return item.status === "plan_to_watch";
    return tabCategoryList(state.tab).includes(item.category) && item.status === "completed";
  });
  const genres = new Set();
  for (const item of baseItems) {
    for (const g of item.genres || []) genres.add(g);
  }
  const select = $("#genre-filter");
  const current = state.genreFilter;
  select.innerHTML = `<option value="all">All Genres</option>` +
    [...genres].sort().map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join("");
  select.value = genres.has(current) ? current : "all";
}

function posterHtml(item, index = 0) {
  const fallback = `
    <div class="poster-fallback" data-open="${item.id}">
      <span class="poster-fallback-cat">${esc(CATEGORY_LABELS[item.category] || item.category)}</span>
      <span class="poster-fallback-title">${esc(item.title)}</span>
      <span class="poster-fallback-year">${item.year || ""}</span>
    </div>
  `;
  if (!item.poster_url) return fallback;
  const loadAttr = index < 4 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  return `<img class="card-poster" src="${esc(posterUrlForSize(item.poster_url))}" alt="" data-open="${item.id}" data-poster-title="${esc(item.title)}" data-poster-category="${esc(CATEGORY_LABELS[item.category] || item.category)}" data-poster-year="${item.year || ""}" ${loadAttr} decoding="async" />`;
}

function cardHtml(item, index = 0) {
  const isShow = item.category === "show" || item.category === "anime_show";
  const watched = getWatchedEps(item);
  const total = getTotalEps(item);
  const pct = Math.min(100, Math.round((watched / total) * 100));

  let cornerBadge = "";
  if (item.verdict) {
    cornerBadge = `<span class="card-corner-badge verdict-${item.verdict}"><i class="verdict-badge-dot" aria-hidden="true"></i>${VERDICT_LABELS[item.verdict]}</span>`;
  } else if (isShow && item.status === "watching") {
    cornerBadge = `<span class="card-corner-badge">S${item.current_season} &bull; ${item.current_episode}</span>`;
  }

  const metaParts = [];
  if (item.year) metaParts.push(item.year);
  if (isShow) metaParts.push(`S${item.current_season} E${item.current_episode}/${total}`);
  else if (item.genres && item.genres.length) metaParts.push(item.genres[0]);

  let actions = `<button class="scrim-btn scrim-btn-play" data-watch="${item.id}" title="Watch ${esc(item.title)}">▶ Play</button>`;
  if (item.status === "plan_to_watch") {
    actions += `<button class="scrim-btn scrim-btn-accent" data-mark-watched="${item.id}">Watched</button>`;
  } else if (isShow) {
    actions += `<button class="scrim-btn scrim-btn-accent" data-ep-plus="${item.id}">+1 Ep</button>`;
    actions += `<button class="scrim-btn" data-ep-minus="${item.id}">-1</button>`;
  }
  return `
    <article class="media-card" data-open="${item.id}" style="--card-delay:${Math.min(index, 12) * 35}ms">
      <div class="media-card-art">
        ${cornerBadge}
        ${posterHtml(item, index)}
        ${actions ? `<div class="media-card-scrim"><div class="media-card-actions">${actions}</div></div>` : ""}
        ${isShow && item.status !== "plan_to_watch" ? `<div class="card-progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
      </div>
      <div class="media-card-details">
        <div class="media-card-title">${esc(item.title)}</div>
        <div class="media-card-meta">${esc(metaParts.join(" • ") || CATEGORY_LABELS[item.category])}</div>
      </div>
    </article>
  `;
}

function listRowHtml(item) {
  const isShow = item.category === "show" || item.category === "anime_show";
  const watched = getWatchedEps(item);
  const total = getTotalEps(item);
  return `
    <div class="list-row" data-open="${item.id}">
      ${
        item.poster_url
          ? `<img class="list-thumb" src="${esc(posterUrlForSize(item.poster_url, "w185"))}" alt="" loading="lazy" decoding="async" />`
          : `<div class="list-thumb"></div>`
      }
      <div>
        <div class="list-title">${esc(item.title)}</div>
        <div class="list-sub">${esc(CATEGORY_LABELS[item.category])} ${item.year ? "• " + item.year : ""} ${isShow ? `• S${item.current_season} Ep ${item.current_episode} (${watched}/${total})` : ""}</div>
      </div>
      <div>
        ${item.verdict ? `<span class="card-corner-badge verdict-${item.verdict}" style="position:static">${VERDICT_LABELS[item.verdict]}</span>` : ""}
      </div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-sm btn-play" data-watch="${item.id}" title="Play ${esc(item.title)}">▶ Play</button>
        ${item.status === "plan_to_watch" ? `<button class="btn btn-sm btn-primary" data-mark-watched="${item.id}">Watched</button>` : ""}
        ${isShow && item.status !== "plan_to_watch" ? `<button class="btn btn-sm btn-accent" data-ep-plus="${item.id}">+1 Ep</button>` : ""}
      </div>
    </div>
  `;
}

function sortByRecent(list) {
  return [...list].sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || "") || b.id - a.id);
}

function buildHomeRows(tab) {
  const pool = getHomeBaseItems(tab);
  const rows = [];
  const recent = [...pool].sort(
    (a, b) => (b.created_at || "").localeCompare(a.created_at || "") || b.id - a.id
  );
  if (recent.length) rows.push({ key: "recent", title: "All", items: recent });
  if (tab === "watchlist" || pool.length <= 3) return rows;
  for (const tier of [...METER_TIERS].reverse()) {
    const items = sortByRecent(pool.filter((i) => i.verdict === tier));
    if (items.length) rows.push({ key: `verdict:${tier}`, title: VERDICT_LABELS[tier], items });
  }
  const unrated = sortByRecent(pool.filter((i) => !i.verdict));
  if (unrated.length) rows.push({ key: "verdict:unrated", title: "Unrated", items: unrated });
  return rows;
}

function rowCardHtml(item, index = 0) {
  const isShow = item.category === "show" || item.category === "anime_show";
  const watching = isShow && item.status === "watching";
  const pct = Math.min(100, Math.round((getWatchedEps(item) / getTotalEps(item)) * 100));
  const label = CATEGORY_LABELS[item.category] || "Title";
  const meta = [label, item.year].filter(Boolean).join(" • ");
  const poster = item.poster_url
    ? `<img class="poster-card-img" src="${esc(posterUrlForSize(item.poster_url))}" alt="" data-poster-title="${esc(item.title)}" data-poster-category="${esc(label)}" data-poster-year="${esc(item.year || "")}" loading="${index < 4 ? "eager" : "lazy"}" decoding="async" />`
    : `<div class="poster-card-fallback"><span class="poster-fallback-cat">${esc(label)}</span><span class="poster-fallback-title">${esc(item.title)}</span><span class="poster-fallback-year">${esc(item.year || "")}</span></div>`;
  const quick = [
    `<button type="button" class="poster-menu-item" data-watch="${item.id}">▶ Watch</button>`,
  ];
  if (isShow && item.status !== "plan_to_watch") quick.push(`<button type="button" class="poster-menu-item" data-ep-plus="${item.id}">+1 Episode</button>`);
  if (item.status === "completed") quick.push(`<button type="button" class="poster-menu-item" data-mark-watched="${item.id}">↺ Unmark Watched</button>`);
  else quick.push(`<button type="button" class="poster-menu-item" data-mark-watched="${item.id}">✓ Mark Watched</button>`);
  return `
    <article class="poster-card" data-open="${item.id}">
      <div class="poster-card-art" tabindex="0" role="link" aria-label="Open ${esc(item.title)}">
        ${poster}
        ${watching ? `<div class="poster-card-progress"><span style="width:${pct}%"></span></div>` : ""}
      </div>
      <button type="button" class="poster-more" data-card-menu="${item.id}" aria-label="Quick actions for ${esc(item.title)}" aria-haspopup="true">⋯</button>
      <div class="poster-card-text">
        <div class="poster-card-title">${esc(item.title)}</div>
        <div class="poster-card-meta"><span>${esc(meta)}</span>${item.verdict ? `<i class="verdict-dot verdict-${item.verdict}" title="Your verdict: ${esc(VERDICT_LABELS[item.verdict])}"></i>` : ""}</div>
      </div>
      <div class="poster-menu hidden" role="menu">${quick.join("")}</div>
    </article>`;
}

const providerFetchQueue = [];
let providerFetchActive = 0;
let homeRefreshTimer = null;

function scheduleHomeRefresh() {
  clearTimeout(homeRefreshTimer);
  homeRefreshTimer = setTimeout(() => {
    if (state.page === "library" && state.homeView && state.tab !== "search" && state.libraryLoaded) renderLibrary();
  }, 140);
}

function pumpProviderQueue() {
  while (providerFetchActive < 3 && providerFetchQueue.length) {
    const item = providerFetchQueue.shift();
    providerFetchActive++;
    api(`/api/items/${item.id}/extras`)
      .then((extras) => {
        state.extrasCache.set(item.id, extras || {});
        state.providerMap.set(item.id, {
          providers: (extras?.providers || []).map((p) => p.name).filter(Boolean),
          region: extras?.provider_region || null,
        });
      })
      .catch(() => {
        state.providerMap.set(item.id, { providers: [], region: null });
      })
      .finally(() => {
        state.providerLoading.delete(item.id);
        providerFetchActive--;
        if (providerFetchQueue.length) pumpProviderQueue();
        else scheduleHomeRefresh();
      });
  }
}

function ensureProviderData(items) {
  for (const item of new Set(items)) {
    if (!item || state.providerMap.has(item.id) || state.providerLoading.has(item.id)) continue;
    const cached = state.extrasCache.get(item.id);
    if (cached) {
      state.providerMap.set(item.id, {
        providers: (cached.providers || []).map((p) => p.name).filter(Boolean),
        region: cached.provider_region || null,
      });
      continue;
    }
    state.providerLoading.add(item.id);
    providerFetchQueue.push(item);
  }
  pumpProviderQueue();
}

function watchlistSpotlight(items) {
  if (!items.length) return "";
  const pool = [...items].sort((a, b) => a.id - b.id);
  const today = new Date();
  const day = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000);
  const item = pool[day % pool.length];
  const genres = (item.genres || []).slice(0, 3);
  return `<section class="library-spotlight" aria-label="Today's watchlist pick">
    ${item.poster_url ? `<img src="${esc(posterUrlForSize(item.poster_url))}" alt="" decoding="async">` : ""}
    <div><small>Today's watchlist pick</small>
    <h2 class="spotlight-title">${esc(item.title)}</h2>
    <p>${esc(item.overview || "")}</p>
    <div class="spotlight-actions"><button class="btn btn-primary" data-open="${item.id}">View title</button>
    ${genres.map(genre => `<button class="btn" data-library-genre="${esc(genre)}" aria-label="Browse ${esc(genre)} titles">${esc(genre)}</button>`).join("")}
    </div></div></section>`;
}

function renderHome(container) {
  const tab = state.tab;
  const rows = buildHomeRows(tab);
  container.className = "home-rows";
  if (!rows.length) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Nothing here yet</h3>
        <p>Search TMDB or Tenrai to add titles, or add one manually.</p>
        <button class="btn btn-primary" data-go-explore>Explore titles</button>
      </div>
    `;
    return;
  }
  container.innerHTML = `<div class="home-rows-list">${rows.map((row) => `
    <section class="home-row" data-row="${esc(row.key)}">
      <div class="home-row-head">
        <h2 class="home-row-title">${esc(row.title)} <span class="row-count">${row.items.length}</span></h2>
        <button type="button" class="home-row-seeall" data-seeall="${esc(row.key)}">See all ›</button>
      </div>
      <div class="poster-row home-verdict-row" role="list" tabindex="0" aria-label="${esc(row.title)} titles; scroll horizontally for more">${row.items.map((item, idx) => rowCardHtml(item, idx)).join("")}</div>
    </section>
  `).join("")}</div>`;
}
