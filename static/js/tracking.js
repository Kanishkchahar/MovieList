async function addOnlineResult(idx, status) {
  const r = state.onlineResults[idx];
  if (!r) return;
  const resultKey = onlineResultKey(r);
  if (state.addingResults.has(resultKey)) return;
  state.addingResults.add(resultKey);
  renderOnlineResults();
  try {
    const created = await api("/api/items", {
      method: "POST",
      body: JSON.stringify({
        title: r.title,
        category: r.category,
        status,
        poster_url: r.poster_url,
        year: r.year,
        genres: r.genres,
        overview: r.overview,
        total_seasons: r.total_seasons,
        total_episodes: r.total_episodes,
        runtime_minutes: r.runtime_minutes,
        external_source: r.external_source,
        external_id: r.external_id,
      }),
    });
    r.already_in_library = { id: created.id, category: created.category, status: created.status };
    renderOnlineResults();
    await loadAll();
    showToast(`Added "${created.title}" to ${status === "plan_to_watch" ? "Watchlist" : CATEGORY_LABELS[created.category]}`);
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    state.addingResults.delete(resultKey);
    renderOnlineResults();
  }
}

async function stepEpisode(id, delta) {
  const prev = state.items.find((i) => i.id === id);
  try {
    const updated = await api(`/api/items/${id}/episode`, {
      method: "POST",
      body: JSON.stringify({ delta }),
    });
    await loadAll();
    if (updated.status === "completed" && prev?.status !== "completed") {
      showToast(`Completed "${updated.title}"!`, async () => {
        await api(`/api/items/${id}`, { method: "PATCH", body: JSON.stringify({
          status: prev.status, seasons_data: prev.seasons_data, watched_date: prev.watched_date,
          current_season: prev.current_season, current_episode: prev.current_episode,
        }) });
        await loadAll();
      });
    } else {
      showToast(`${updated.title}: S${updated.current_season} Ep ${updated.current_episode}`);
    }
  } catch (err) {
    showToast(`Failed: ${err.message}`);
  }
}

async function markWatched(id) {
  const prev = state.items.find((i) => i.id === id);
  const nextStatus = prev?.status === "completed" ? "none" : "completed";
  try {
    const updated = await api(`/api/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadAll();
    const message = nextStatus === "completed"
      ? `Marked "${updated.title}" as watched`
      : `Cleared watched mark for "${updated.title}"`;
    showToast(message, async () => {
      if (prev) {
        await api(`/api/items/${id}`, { method: "PATCH", body: JSON.stringify({
          status: prev.status, seasons_data: prev.seasons_data, watched_date: prev.watched_date,
          current_season: prev.current_season, current_episode: prev.current_episode,
        }) });
        await loadAll();
      }
    });
  } catch (err) {
    showToast(`Failed: ${err.message}`);
  }
}
