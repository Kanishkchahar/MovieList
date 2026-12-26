async function renderPersonPage(personId) {
  const container = $("#person-page-body");
  document.title = "Actor | MovieList";
  container.innerHTML = `
    <div class="detail-page-toolbar">
      <button type="button" class="detail-back" id="btn-person-back">← Back</button>
    </div>
    <div class="detail-not-found"><p>Loading actor profile…</p></div>
  `;
  $("#btn-person-back").onclick = closePersonPage;

  let person = state.personCache.get(personId);
  if (!person) {
    try {
      person = await api("/api/person/" + personId + "?page=1");
      if (!person || !person.id) throw new Error("The actor profile did not return any data.");
      state.personCache.set(personId, person);
    } catch (err) {
      if (state.page !== "person" || state.personId !== personId) return;
      container.innerHTML = `
        <div class="detail-page-toolbar">
          <button type="button" class="detail-back" id="btn-person-back">← Back</button>
        </div>
        <div class="detail-not-found"><h1>Could not load actor</h1><p>${esc(err.message)}. Check that your TMDB key is set in Settings, then try again.</p><button type="button" class="btn btn-primary" id="btn-retry-person">Try again</button></div>
      `;
      $("#btn-person-back").onclick = closePersonPage;
      $("#btn-retry-person").onclick = () => renderPersonPage(personId);
      return;
    }
  }
  if (state.page !== "person" || state.personId !== personId) return;

  if (person.originalCredits) {
    const original = person.originalCredits;
    Object.assign(person, {credits: original.credits, credits_page: original.page,
      credits_has_more: original.more, credits_total: original.total});
    delete person.originalCredits;
  }
  document.title = `${person.name} | MovieList`;
  const credits = Array.isArray(person.credits) ? person.credits : [];
  const creditsTotal = Number(person.credits_total) || credits.length;
  const metaParts = [person.known_for_department, person.birthday, person.place_of_birth].filter(Boolean);
  container.innerHTML = `
    <div class="detail-page-toolbar">
      <button type="button" class="detail-back" id="btn-person-back">← Back</button>
    </div>
    <div class="person-hero">
      ${person.profile_url
        ? `<img class="person-photo" src="${esc(person.profile_url)}" alt="${esc(person.name)}" />`
        : `<div class="person-photo person-photo-empty">${esc((person.name || "?").slice(0, 1))}</div>`}
      <div class="person-hero-copy">
        <span class="library-eyebrow">FILMOGRAPHY</span>
        <h1 class="detail-title">${esc(person.name)}</h1>
        ${metaParts.length ? `<div class="detail-meta">${metaParts.map((m) => `<span>${esc(m)}</span>`).join("")}</div>` : ""}
        ${person.biography ? `<p class="person-bio">${esc(person.biography)}</p>` : ""}
      </div>
    </div>
    <div class="section-header" style="margin-top:20px">
      <h2 class="section-title">Movies &amp; Shows</h2>
      <span id="person-credit-count" class="section-hint" role="status">${credits.length}${creditsTotal > credits.length ? " of " + creditsTotal : ""} titles</span>
    </div>
    <div class="browse-toolbar compact-toolbar" role="group" aria-label="Filmography search and filters">
      <div class="browse-field browse-search browse-primary">
        <label class="browse-field-name" for="person-credit-query">Search filmography</label>
        <input type="search" id="person-credit-query" placeholder="Find a title">
      </div>
      <div class="browse-field browse-sort browse-primary">
        <label class="browse-field-name" for="person-credit-sort">Sort by</label>
        <span class="select-shell"><select id="person-credit-sort">
          <option value="popular">Popularity</option><option value="newest">Newest</option><option value="title">Title A–Z</option>
        </select><span class="select-chevron" aria-hidden="true"></span></span>
      </div>
      <button type="button" id="btn-person-filters" class="btn browse-filter-toggle" data-browse-filters aria-expanded="false" aria-controls="person-credit-filters">Filters</button>
      <div class="browse-filter-panel" id="person-credit-filters" role="group" aria-label="Filmography filters" popover="manual" hidden>
        <div class="browse-fields">
          <div class="browse-field">
            <label class="browse-field-name" for="person-credit-type">Type</label>
            <span class="select-shell"><select id="person-credit-type">
              <option value="all">All types</option><option value="movie">Movies</option><option value="show">Shows</option>
            </select><span class="select-chevron" aria-hidden="true"></span></span>
          </div>
        </div>
        <div class="browse-filter-actions">
          <button type="button" class="browse-reset" id="btn-reset-person-filters" disabled>Clear filters</button>
          <button type="button" class="browse-filter-done" data-close-browse-filters>Done</button>
        </div>
      </div>
    </div>
    <div class="poster-row" id="person-credits-grid">
      ${credits.length ? credits.map((c, idx) => externalPosterCardHtml(c, idx, "data-add-credit")).join("") : '<div class="search-empty-state"><strong>No filmography titles were returned.</strong><span>The profile may not have public movie or show credits.</span></div>'}
    </div>
    <div class="person-credit-load-more"><button type="button" class="btn" id="btn-load-more-person"${person.credits_has_more ? "" : " hidden"}>Load more titles</button><span class="section-hint" id="person-credit-load-status" role="status"></span></div>
  `;
  $("#btn-person-back").onclick = closePersonPage;
  bindPersonCreditActions(personId);
  $("#btn-load-more-person").onclick = () => loadPersonCredits(personId);
  let timer;
  const change = () => {
    clearTimeout(timer);
    personCreditRequest?.abort();
    $("#btn-load-more-person").hidden = true;
    timer = setTimeout(() => loadPersonCredits(personId, true), 200);
  };
  $("#person-credit-query").addEventListener("input", change);
  const type = $("#person-credit-type");
  const clearFilters = $("#btn-reset-person-filters");
  type.onchange = () => {
    const filtered = type.value !== "all";
    $("#btn-person-filters").textContent = filtered ? "Filters (1)" : "Filters";
    clearFilters.disabled = !filtered;
    change();
  };
  clearFilters.onclick = () => {
    setCompactSelectValue(type, "all");
    type.dispatchEvent(new Event("change"));
    focusCompactSelect(type);
  };
  $("#person-credit-sort").onchange = change;
}

function bindPersonCreditActions(personId) {
  const person = state.personCache.get(personId);
  const grid = $("#person-credits-grid");
  if (!person || !grid) return;
  grid.querySelectorAll("[data-add-credit]").forEach((button) => {
    button.onclick = () => addExternalTitle(person.credits[Number(button.dataset.addCredit)], button.dataset.addStatus, button);
  });
  grid.querySelectorAll("[data-preview-credit]").forEach((el) => {
    el.onclick = () => openExploreTitlePage(person.credits[Number(el.dataset.previewCredit)]);
  });
}

let personCreditRequest;

async function loadPersonCredits(personId, refresh = false) {
  const person = state.personCache.get(personId);
  const button = $("#btn-load-more-person");
  if (state.page !== "person" || state.personId !== personId || !person || !button) return;
  personCreditRequest?.abort();
  const controller = new AbortController();
  personCreditRequest = controller;
  const nextPage = refresh ? 1 : (Number(person.credits_page) || 1) + 1;
  const params = new URLSearchParams({
    page: nextPage, q: $("#person-credit-query").value,
    type: $("#person-credit-type").value, sort: $("#person-credit-sort").value,
  });
  button.disabled = true;
  const status = $("#person-credit-load-status");
  status.textContent = "Loading titles…";
  try {
    const data = await api("/api/person/" + personId + "?" + params, { signal: controller.signal });
    if (controller.signal.aborted || !button.isConnected) return;
    const additions = Array.isArray(data.credits) ? data.credits : [];
    const original = person.originalCredits || { credits: person.credits, page: person.credits_page,
      more: person.credits_has_more, total: person.credits_total };
    person.originalCredits = original;
    person.credits = refresh ? additions : person.credits.concat(additions);
    person.credits_page = data.credits_page || nextPage;
    person.credits_total = data.credits_total ?? person.credits.length;
    person.credits_has_more = Boolean(data.credits_has_more);
    const grid = $("#person-credits-grid");
    grid.innerHTML = person.credits.map((credit, index) => externalPosterCardHtml(credit, index, "data-add-credit")).join("")
      || '<p class="search-empty-state">No credits match these filters.</p>';
    bindPersonCreditActions(personId);
    $("#person-credit-count").textContent = person.credits.length +
      (person.credits_total > person.credits.length ? " of " + person.credits_total : "") + " titles";
    button.textContent = "Load more titles";
    button.hidden = !person.credits_has_more;
    button.onclick = () => loadPersonCredits(personId);
    status.textContent = "";
  } catch (error) {
    if (controller.signal.aborted || !button.isConnected) return;
    status.textContent = "Could not load credits: " + error.message;
    button.textContent = "Try again";
    button.hidden = false;
    button.onclick = () => loadPersonCredits(personId, refresh);
  } finally {
    if (button.isConnected && !controller.signal.aborted) button.disabled = false;
  }
}
