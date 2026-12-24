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

  document.title = `${person.name} | MovieList`;
  const credits = Array.isArray(person.credits) ? person.credits : [];
  const creditsTotal = Number(person.credits_total) || credits.length;
  const metaParts = [person.known_for_department, person.birthday, person.place_of_birth].filter(Boolean);
  container.innerHTML = `
    <div class="detail-page-toolbar">
      <button type="button" class="detail-back" id="btn-person-back">← Back</button>
      <span class="detail-save-state">${credits.length}${creditsTotal > credits.length ? ` of ${creditsTotal}` : ""} titles</span>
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
      <span class="section-hint">${creditsTotal} titles</span>
    </div>
    <div class="poster-row" id="person-credits-grid">
      ${credits.length ? credits.map((c, idx) => externalPosterCardHtml(c, idx, "data-add-credit")).join("") : '<div class="search-empty-state"><strong>No filmography titles were returned.</strong><span>The profile may not have public movie or show credits.</span></div>'}
    </div>
    ${person.credits_has_more ? '<div class="person-credit-load-more"><button type="button" class="btn" id="btn-load-more-person">Load more titles</button><span class="section-hint" id="person-credit-load-status" role="status" aria-live="polite"></span></div>' : ''}
  `;
  $("#btn-person-back").onclick = closePersonPage;
  bindPersonCreditActions(personId);
  const loadMoreButton = $("#btn-load-more-person");
  if (loadMoreButton) loadMoreButton.onclick = () => loadMorePersonCredits(personId);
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

async function loadMorePersonCredits(personId) {
  const person = state.personCache.get(personId);
  const button = $("#btn-load-more-person");
  if (!person || !button || button.disabled || !person.credits_has_more) return;
  const nextPage = (Number(person.credits_page) || 1) + 1;
  button.disabled = true;
  button.textContent = "Loading titles…";
  const status = $("#person-credit-load-status");
  if (status) status.textContent = "";
  try {
    const data = await api("/api/person/" + personId + "?page=" + nextPage);
    if (state.page !== "person" || state.personId !== personId) return;
    const startIndex = person.credits.length;
    const additions = Array.isArray(data.credits) ? data.credits : [];
    person.credits.push(...additions);
    person.credits_page = data.credits_page || nextPage;
    person.credits_total = data.credits_total || person.credits.length;
    person.credits_has_more = Boolean(data.credits_has_more);
    state.personCache.set(personId, person);
    const grid = $("#person-credits-grid");
    if (grid && additions.length) {
      grid.insertAdjacentHTML("beforeend", additions.map((credit, offset) => externalPosterCardHtml(credit, startIndex + offset, "data-add-credit")).join(""));
      bindPersonCreditActions(personId);
    }
    const count = $("#person-page-body .detail-save-state");
    if (count) count.textContent = person.credits.length + (person.credits_total > person.credits.length ? " of " + person.credits_total : "") + " titles";
    if (!person.credits_has_more) {
      button.remove();
      if (status) status.textContent = "All " + person.credits.length + " titles loaded";
    } else {
      button.disabled = false;
      button.textContent = "Load more titles";
    }
  } catch (error) {
    if (state.page !== "person" || state.personId !== personId) return;
    button.disabled = false;
    button.textContent = "Try again";
    if (status) status.textContent = "Could not load more titles: " + error.message;
  }
}
