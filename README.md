# photos

The photos of Schnackenburg as a small static site: albums (folders of objects), each picture on a page of its own with maker, date and license. Generated from the contents data repo. Only what lies in an **album** is shown.

```sh
bundle install
bin/serve   # builds into _site/, serves http://localhost:4001/, rebuilds on changes; pulls the data repository every 30 s (`PULL_INTERVAL`, 0 = off)
bin/build   # build only
ruby -Ilib test/photos_test.rb
```

Settings (environment variables):

| Variable         | Default                         | Purpose |
|------------------|---------------------------------|---------|
| `CONTENTS_DIR`   | `../database/dev`                | data repo to read |
| `FILES_BASE_URL` | – (required)                    | public base URL of the object storage, `https://<bucket>.<endpoint host>`; all images come from there |
| `BASE_URL`       | `https://fotos.schnackenburg.de` | canonical URLs, sitemap |
| `ME_BASE_URL`   | `https://ich.schnackenburg.de`   | where the profiles of the photographers live (a service of its own); a maker links there only if the person has `profile: true` and a `handle` |
| `SITE_NAME`      | `Schnackenburg Fotos`            | title |
| `NOINDEX`        | –                               | `1`: not for search engines; the build workflow sets it for everything but the production data |

What is shown: objects of the type `object:image` whose parent is an album, a folder of objects of the subtype album (`folder:album`). An album may lie anywhere: free-standing (an event with pictures of several people). Everything in an album is public; pictures outside albums (the archive) are not shown. Each picture lies in exactly one album.

The maker of a picture is its `origin.by`, else the `owner` of the picture if it came in through an upload link (and no `credit` is set); a maker links to the profile only if the person has `profile: true` and a `handle`. The license is optional: without one the page says all rights reserved. The line under a picture without a maker is its `credit`.

Build and deployment (`.github/workflows/build.yml`): a client of the data repository, like `website`; it needs the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable `FILES_BASE_URL` in this repository. Cloudflare Pages project `schnackenburg-photos`.

Layout:

- `lib/photos.rb` – loading, albums, URLs, build
- `templates/` – ERB templates; `layout.html.erb` wraps every page, `_*.html.erb` are partials
- `assets/style.css` – what belongs to this site; the shared look (`assets/shared/`) is copied from the `style` folder by `../style/bin/sync assets/shared`

## Adressen

Ein Foto liegt unter `/<album>/<titel>-<id-ende>/`; die letzten sechs Zeichen der ID bleiben im Slug, auch wenn der Titel sich ändert. Die alte Adresse eines umbenannten Fotos
ergibt 404; die Seite `404.html` (`assets/moved.js`) sucht dann in `photos.json` die ID mit diesem Ende und leitet auf die neue Adresse weiter. Albumadressen haben kein ID-Ende.

## Hochladen, Anmeldung und „Meine Fotos“

`/hochladen/#<Schlüssel>` (`assets/upload.js`) ist die Seite zum Upload-Link eines Albums: Wer den Link hat, lädt Fotos in dieses Album, ohne Konto (Prüfsumme und Vorschaubilder im Browser, Dateien
direkt in den Speicher, danach `/api/photos/album/*`). Der Browser merkt sich ein Geheimnis für seine Uploads; mit „Als Meine Fotos speichern“ meldet man sich an, und `/mein/` (`assets/mine.js`)
übernimmt die Bilder des Browsers. Dort ändert und löscht man seine eigenen Fotos. Der Kopf jeder Seite fragt per Script (`assets/account.js`) den Dienst `id` (`ID_BASE_URL`), wer angemeldet ist.
Die Funktion `functions/api` leitet `/api` an den Worker des Editors weiter (`wrangler.<umgebung>.toml`, wird vom Workflow nach `wrangler.toml` kopiert). Einrichtung und Links der Alben:
`editor/doc/einrichtung.md`, Abschnitt „Fotos hochladen“.
Auf der Upload-Seite öffnet ein Klick auf ein Foto die Großansicht; das (x) nimmt ein Foto wieder heraus (`POST /api/photos/album/remove`), aber nur, wenn es dieser Browser oder diese angemeldete Person hochgeladen hat.

`bin/serve` listens on all addresses, so a phone in the same network can open `http://<ip of the machine>:4001`: the pages the server hands out then name that machine instead of `localhost` for the sign-in service, and `/api` calls are passed on to the Worker as if they came from `localhost`. Start the sign-in service with `npm run local` in `id` (it listens on all addresses too).
