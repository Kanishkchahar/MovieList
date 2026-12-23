# MovieList

MovieList is a local web app for keeping track of movies, shows, and anime. It includes search and title details, watch status and episode tracking, recommendations, and a media player when a title has a supported source.

## Requirements

- Python 3
- A modern web browser
- Internet access for online title search, artwork, and external player sources

The server uses Python's standard library; no packages need to be installed.

## Start the app

From the project folder, run:

```bash
./start.sh
```

This starts the server and opens MovieList in your default browser at <http://127.0.0.1:3000>.

To start it without opening a browser:

```bash
python3 server.py
```

Keep the terminal open while using the app. Press **Ctrl+C** in that terminal to stop the server.

If port 3000 is already in use, choose another port:

```bash
PORT=3001 ./start.sh
```

Then open <http://127.0.0.1:3001>.

## Optional TMDB key

Add a TMDB API key in **Settings → TMDB API Key → Save API Key** to enable movie and show search, trending titles, and more metadata. Anime search uses Tenrai and does not require a TMDB key.

To get a key, create or sign in to a [TMDB account](https://www.themoviedb.org/), open your account settings, and select **API** from the sidebar to apply for an API key. Accept TMDB's terms and complete the application. TMDB recommends doing this in a desktop browser. See the [TMDB getting started guide](https://developer.themoviedb.org/docs/getting-started) for details.

The key is saved in MovieList's local database. You can also set `TMDB_API_KEY` in a local `.env` file; keep that file private and do not commit it.

## Use MovieList

- **Movies**, **Shows**, and **Anime** show the matching items in your library. Use search, filters, and sorting to find titles.
- **Explore** searches online titles. Open a result to see its details, then add it to your library or watchlist.
- **+ Add** creates a library entry manually.
- Open a title to view its overview, cast and crew, recommendations, and available episode details. Use its tracking controls to update watch status and episode progress.
- Use the **Watch** control when a player source is available. Player availability depends on the external source and the title's metadata.
- Horizontal poster and cast rows scroll with the on-row arrow buttons. Hover over a row to reveal the arrows; touch screens can swipe.
- **Settings** includes local JSON backup export and import.

## Local data and backups

On first start, MovieList creates `movielist.db` in the project folder. Your library, settings, and playback progress are stored there and remain available after restarting the server. This database is ignored by Git, so it is not included when you commit or share the source code.

Export a JSON backup from **Settings → Export JSON Backup** and store it somewhere safe. To restore it, use **Import JSON** in the same panel.

## Project files

- `server.py` — Python HTTP server, API, and SQLite storage
- `static/<page>/index.html` — route entry pages for Movies, Shows, Anime, Watchlist, Explore, Franchises, titles, and people
- `static/shared/app-shell.html` — shared app layout and dialogs
- `static/shared/app.js` — shared interface behavior and route handling
- `static/shared/styles.css` — shared layout and visual styles
- `static/page-loader.js` — loads the shared app into each route page
- `start.sh` — starts the app and opens the browser
