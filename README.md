# photos

The photos of Schnackenburg as a small static site: albums (folders of objects), each picture on a page of its own with maker, date and license. Generated from the contents data repo. Only what lies in an **album** is shown.

```sh
bundle install
bin/serve   # builds into _site/, serves http://localhost:4001/, rebuilds on changes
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
| `SITE_NAME`      | `Fotos aus Schnackenburg`       | title |
| `NOINDEX`        | –                               | `1`: not for search engines; the build workflow sets it for everything but the production data |

What is shown: objects of the type `object:image` whose parent is an album, a folder of objects of the subtype album (`folder:album`). An album may lie anywhere: free-standing (an event with pictures of several people) or in the personal folder of a person (`folder:personal`, with `owner`). Everything in an album is public; pictures outside albums (the archive) are not shown. Each picture lies in exactly one album.

The maker of a picture is its `origin.by`, else the `owner` of its album or of the nearest folder above it; a maker links to the profile only if the person has `profile: true` and a `handle`. The license is optional: without one the page says all rights reserved. The line under a picture without a maker is its `credit`.

Build and deployment (`.github/workflows/build.yml`): a client of the data repository, like `website`; it needs the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable `FILES_BASE_URL` in this repository. Cloudflare Pages project `schnackenburg-photos`.

Layout:

- `lib/photos.rb` – loading, albums, URLs, build
- `templates/` – ERB templates; `layout.html.erb` wraps every page, `_*.html.erb` are partials
- `assets/style.css` – all styling; variables at the top

## Anmeldung und „Meine Fotos“

Der Kopf jeder Seite fragt per Script (`assets/account.js`) den Dienst `id` (`ID_BASE_URL`), wer angemeldet ist. `/mein/` (`assets/mine.js`) lädt Fotos hoch
(Prüfsumme und Vorschaubilder im Browser, Dateien direkt in den Speicher) und ruft dafür `/api/photos/*` auf. Die Funktion `functions/api` leitet das an den Worker des Editors weiter
(`wrangler.<umgebung>.toml`, wird vom Workflow nach `wrangler.toml` kopiert). Einrichtung: `editor/doc/einrichtung.md`, Abschnitt „Fotos hochladen“.

