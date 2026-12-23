(() => {
  const showLoadError = () => {
    document.body.classList.remove("page-loading");
    document.body.innerHTML = '<main class="page-load-status"><h1>MovieList could not load</h1><p>Check that the app server is running, then refresh this page.</p><button type="button" onclick="location.reload()">Reload</button></main>';
  };

  const load = async () => {
    try {
      const response = await fetch("/shared/app-shell.html", { cache: "no-store" });
      if (!response.ok) throw new Error(`Layout request failed (${response.status})`);
      const markup = await response.text();
      const shell = new DOMParser().parseFromString(markup, "text/html");
      if (!shell.querySelector(".app-shell") || !shell.querySelector("#library-view")) {
        throw new Error("The shared MovieList layout is incomplete");
      }
      document.title = shell.title || "MovieList";
      document.head.replaceChildren(...[...shell.head.childNodes].map((node) => document.importNode(node, true)));
      document.body.replaceChildren(...[...shell.body.childNodes].map((node) => document.importNode(node, true)));
      document.body.classList.remove("page-loading");

      const app = document.createElement("script");
      app.src = "/shared/app.js?v=82";
      app.async = false;
      app.onerror = showLoadError;
      document.body.append(app);
    } catch (error) {
      showLoadError();
    }
  };

  load();
})();
