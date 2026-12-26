(() => {
  const dialog = document.getElementById("poster-viewer");
  const image = dialog.querySelector(".poster-viewer-stage img");
  const stage = dialog.querySelector(".poster-viewer-stage");
  const picker = dialog.querySelector(".poster-picker");
  const status = dialog.querySelector(".poster-picker-status");
  const grid = dialog.querySelector(".poster-picker-grid");
  const upload = document.getElementById("poster-upload");
  let trigger, item, originalUrl, request = 0, zoom = 1, x = 0, y = 0, drag, saving = false;
  const cache = new Map();
  function transform() {
    image.style.transform = `translate(${x}px,${y}px) scale(${zoom})`;
    stage.style.cursor = zoom > 1 ? "grab" : "default";
  }
  function fit() { zoom = 1; x = y = 0; transform(); }
  function changeZoom(delta) { zoom = Math.max(1, Math.min(4, zoom + delta)); if (zoom === 1) x = y = 0; transform(); }
  function openPoster(poster) {
    if (dialog.open) return;
    item = state.page === "detail" ? state.items.find(entry => entry.id === state.detailId) : state.previewItem;
    if (!item) return;
    trigger = poster;
    originalUrl = item.poster_url || poster.currentSrc || "";
    image.alt = item.title + " poster";
    if (originalUrl) image.src = posterUrlForSize(originalUrl, "original");
    else image.removeAttribute("src");
    picker.hidden = true;
    stage.hidden = false;
    fit();
    dialog.showModal();
    lockPageScroll();
    dialog.querySelector(".poster-viewer-close").focus();
    if (!originalUrl || poster.classList.contains("poster-fallback")) showPicker();
  }
  image.addEventListener("error", () => {
    if (!dialog.open) return;
    if (originalUrl && image.src !== new URL(originalUrl, location.href).href) image.src = originalUrl;
  });
  async function choosePoster(url) {
    if (saving) return;
    saving = true;
    status.textContent = "Saving artwork…";
    const current = item;
    try {
      if (!current.id) {
        current.poster_url = url;
        if (state.previewItem?.external_source === current.external_source &&
            String(state.previewItem?.external_id) === String(current.external_id)) {
          state.previewItem.poster_url = url;
        }
        if (dialog.open && item === current) {
          originalUrl = url;
          image.src = posterUrlForSize(url, "original");
          picker.hidden = true;
          stage.hidden = false;
          fit();
          const poster = document.querySelector("#detail-page .detail-poster");
          if (poster?.tagName === "IMG") poster.src = url;
          else if (poster) {
            const preview = new Image();
            preview.src = url;
            preview.alt = "";
            poster.replaceChildren(preview);
          }
          showToast("Poster selected for this preview");
        }
        return;
      }
      const updated = await api("/api/items/" + current.id, {method:"PATCH", body:JSON.stringify({poster_url:url})});
      const previousUrl = current.poster_url;
      current.poster_url = url;
      const index = state.items.findIndex(entry => entry.id === updated.id);
      if (index >= 0) state.items[index] = updated;
      // Update cached discovery cards so returning to a list uses the same artwork.
      for (const entry of state.onlineResults || []) {
        if (entry.external_source === current.external_source && String(entry.external_id) === String(current.external_id)) entry.poster_url = url;
      }
      for (const data of state.trendingCache.values()) {
        for (const entry of data.results || []) {
          if (entry.external_source === current.external_source && String(entry.external_id) === String(current.external_id)) entry.poster_url = url;
        }
      }
      for (const img of document.querySelectorAll("img[data-poster-title]")) {
        if (img.dataset.posterTitle === current.title && (img.getAttribute("src") === previousUrl || img.classList.contains("detail-poster"))) img.src = url;
      }
      if (item !== current || !dialog.open) return;
      originalUrl = url;
      image.src = posterUrlForSize(url, "original");
      picker.hidden = true;
      stage.hidden = false;
      fit();
      showToast("Poster updated");
    } catch (error) { status.textContent = error.message; }
    finally { saving = false; }
  }
  async function showPicker() {
    picker.hidden = false;
    stage.hidden = true;
    grid.replaceChildren();
    status.textContent = "Loading poster choices…";
    const token = ++request;
    const current = item;
    const key = current.external_source + ":" + current.external_id;
    try {
      let choices = cache.get(key);
      if (!choices) {
        const result = await api("/api/posters?" + new URLSearchParams({source:current.external_source || "",id:current.external_id || ""}));
        choices = result.posters;
        cache.set(key, choices);
      }
      if (token !== request || !dialog.open) return;
      status.textContent = (choices.length ? "Choose artwork or upload a JPEG, PNG or WebP under 5 MB." : "No alternative artwork available. Upload a JPEG, PNG or WebP under 5 MB.") + (current.id ? "" : " This artwork will be used if you save the title.");
      for (const choice of choices) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "poster-picker-option";
        button.setAttribute("aria-label", "Use poster" + (choice.language ? " · " + choice.language : ""));
        const thumb = document.createElement("img");
        thumb.src = choice.thumbnail;
        thumb.alt = "";
        thumb.loading = "lazy";
        button.append(thumb);
        button.onclick = () => choosePoster(choice.url);
        grid.append(button);
      }
    } catch (error) { if (token === request) status.textContent = error.message + " You can still upload an image." + (current.id ? "" : " This artwork will be used if you save the title."); }
  }
  upload.onchange = async () => {
    const file = upload.files[0];
    upload.value = "";
    if (!file || saving) return;
    if (file.size > 5 * 1024 * 1024 || !["image/jpeg","image/png","image/webp"].includes(file.type)) {
      status.textContent = "Choose a JPEG, PNG or WebP under 5 MB."; return;
    }
    const uploadItem = item;
    try {
      status.textContent = "Uploading…";
      const data = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const result = await api("/api/posters/upload", {method:"POST",body:JSON.stringify({data})});
      if (item === uploadItem && dialog.open) await choosePoster(result.poster_url);
    } catch { status.textContent = "Upload failed. Please try again."; }
  };
  dialog.addEventListener("click", event => {
    if (event.target.closest(".poster-viewer-close")) { dialog.close(); return; }
    const tool = event.target.closest("[data-poster-tool]")?.dataset.posterTool;
    if (tool === "in") changeZoom(.5);
    if (tool === "out") changeZoom(-.5);
    if (tool === "reset") { picker.hidden = true; stage.hidden = false; fit(); }
    if (tool === "change") showPicker();
    if (tool === "upload") upload.click();
    if (event.target === stage && zoom === 1) dialog.close();
  });
  stage.addEventListener("pointerdown", event => {
    if (zoom <= 1) return;
    drag = {px:event.clientX,py:event.clientY,x,y};
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointermove", event => {
    if (!drag) return;
    x = drag.x + event.clientX - drag.px; y = drag.y + event.clientY - drag.py; transform();
  });
  stage.addEventListener("pointerup", () => drag = null);
  stage.addEventListener("pointercancel", () => drag = null);
  image.addEventListener("dblclick", () => zoom > 1 ? fit() : changeZoom(1));
  dialog.addEventListener("close", () => {
    request++;
    unlockPageScroll();
    image.removeAttribute("src");
    if (trigger?.isConnected) trigger.focus({preventScroll:true});
    trigger = null;
  });
  document.addEventListener("click", event => {
    const poster = event.target.closest("#detail-page :is(button.detail-poster, .detail-poster[role='button'])");
    if (poster) openPoster(poster);
  });
  document.addEventListener("keydown", event => {
    if (dialog.open) {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); dialog.close(); }
      if (!picker.hidden) return;
      if (event.key === "+" || event.key === "=") changeZoom(.5);
      if (event.key === "-") changeZoom(-.5);
      if (event.key === "0") fit();
      return;
    }
    const poster = event.target.closest("#detail-page :is(button.detail-poster, .detail-poster[role='button'])");
    if (poster && poster.tagName !== "BUTTON" && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openPoster(poster); }
  }, true);
})();
