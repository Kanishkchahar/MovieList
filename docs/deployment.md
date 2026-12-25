# Deployment

MovieList needs a long-running Python process and persistent disk storage. The
Dockerfile binds to `0.0.0.0` and honors the host's `PORT` environment variable.
Mount a persistent disk at `/data`: it holds both `movielist.db` and uploaded
posters. Run only one instance with this disk.

The app currently has no authentication. Put it behind an authenticated HTTPS
proxy or private network before exposing it remotely. Anyone who can reach it
can change your library and read the TMDB key through the settings API.

## Container

```sh
docker build -t movielist .
docker run -d --name movielist --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v movielist-data:/data movielist
```

Configure your HTTPS proxy to forward to `127.0.0.1:3000`. The loopback binding
keeps direct access local to the server.

For a managed Docker host, use this repository's Dockerfile, mount a persistent
disk at `/data`, and configure access protection before publishing the URL.
Do not use an ephemeral disk for the database.

## Existing library

The image deliberately excludes `.env`, your database, and uploaded posters.
A fresh deployment therefore starts with an empty library. Settings → Export
JSON Backup / Import JSON can transfer library entries. To retain all settings
and playback progress, stop the local app and copy `movielist.db` to the mounted
disk as `/data/movielist.db` before starting the remote app. Copy the contents of
`static/assets/uploads/`, if present, to `/data/uploads/` as well. Keep backups
of the disk separately.

Set `TMDB_API_KEY` as a runtime secret on your host, or save it in the app after
access protection is configured. Never bake secrets into the image.

## Without Docker

Set `HOST=0.0.0.0`, `PORT` to the required port, and `MOVIELIST_DB_PATH` to a
writable path on persistent storage whose parent directory already exists.
Run `python3 server.py`. Uploaded posters live in `static/assets/uploads`, which
also needs persistent storage. Use an HTTPS proxy with authentication.
