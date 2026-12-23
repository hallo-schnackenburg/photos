# photos

The photos of Schnackenburg as a small static site: albums (folders of objects), each picture on a page of its own with maker, date and license. Generated from the database of the data repo (`entries.sqlite`, branch `artifacts`), like the other clients; locally `bin/data` makes it from the checkout of the data repo with the editor. Only what lies in an **album** is shown.

```sh
bundle install
bin/serve   # builds into _site/, serves http://localhost:4001/, rebuilds on changes; pulls the data repository every 30 s (`PULL_INTERVAL`, 0 = off)
bin/build   # build only
ruby -Ilib test/photos_test.rb
```

Settings (environment variables):

| Variable         | Default                         | Purpose |
|------------------|---------------------------------|---------|
| `CONTENTS_DIR`   | `../database/dev`                | data repo `bin/data` and `bin/serve` read |
| `DATABASE_FILE`  | `tmp/entries.sqlite`             | database the site is built from |
| `FILES_BASE_URL` | – (required)                    | public base URL of the object storage, `https://<bucket>.<endpoint host>`; all images come from there |
| `BASE_URL`       | `https://fotos.schnackenburg.de` | canonical URLs, sitemap |
| `SITE_NAME`      | `Schnackenburg Fotos`            | title |
| `NOINDEX`        | –                               | `1`: not for search engines; the build workflow sets it for everything but the production data |
| `ENVIRONMENT` | `local` | `production`, `staging`, `dev` or `test`: the colour of the icon in the tab; the build workflow sets it (the preview of a submission is `dev`) |
| `WEB_ANALYTICS_TOKEN` | –                          | the token of the site at Cloudflare Web Analytics: the pages count their views (no cookies) (not on the pages behind a link, such as the upload page); the build workflow takes it from the repository variable WEB_ANALYTICS_TOKEN (set by `bin/infra apply`), for the production site only |

What is shown: objects of the type `object:image` whose parent is an album, a folder of objects of the subtype album (`folder:album`). An album may lie anywhere: free-standing (an event with pictures of several people). Everything in an album is public; pictures outside albums (the archive) are not shown. Each picture lies in exactly one album.

The maker of a picture is its `made_by` (an entry or only a name), else the `owner` of the picture if that is an account (who uploaded it); a maker links to the profile only if the person has `profile: true` and a `handle`. The license is optional: without one the page says all rights reserved. The line under a picture without a maker is its `credit`.

Build and deployment (`.github/workflows/build.yml`): a client of the data repository, like `website`; it needs the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The bucket follows the environment. Cloudflare Pages project `schnackenburg-photos`.

Layout:

- `lib/photos.rb` – loading, albums, URLs, build
- `templates/` – ERB templates; `layout.html.erb` wraps every page, `_*.html.erb` are partials
- `assets/style.css` – what belongs to this site; the shared look (`assets/shared/`) is copied from the `style` folder by `../style/bin/sync assets/shared`

## Adressen

```
/                                      Startseite
/album/<album>/                        Album
/album/<album>/<titel>-<id-ende>/      Foto im Album
/~/<handle>/                           Seite eines Kontos: alle seine Fotos, auch die der verbundenen Person
/hochladen/#<Schlüssel>                Upload
```

Die letzten sechs Zeichen der ID bleiben im Foto-Slug, auch wenn der Titel sich ändert. Alte Adressen ergeben 404; die Seite `404.html` (`assets/moved.js`) leitet weiter: `/<album>/` (frühere Adresse) über `albums.json`, ein umbenanntes Foto über `photos.json` (ID mit diesem Ende). Die eigene Seite `/~/<handle>/` einer angemeldeten Person, die noch nicht gebaut ist, zeigt dieselbe 404-Seite als leere Personenseite (mit den noch nicht gebauten Fotos, siehe unten).

## Hochladen, Anmeldung und „Meine Fotos“

`/hochladen/#<Schlüssel>` (`assets/upload.js`) ist die Seite zum Upload-Link eines Albums: Wer den Link hat, lädt Fotos in dieses Album, ohne Konto (Prüfsumme und Vorschaubilder im Browser, Dateien
direkt in den Speicher, danach `/api/photos/album/*`). Der Browser merkt sich ein Geheimnis für seine Uploads; mit „Anmelden und diese Fotos als meine Fotos speichern“ meldet man sich an; danach übernimmt `assets/account.js` (auf jeder Seite, einmal) die Bilder des Browsers. Auf der eigenen Seite (`assets/person.js`) stehen neben den gebauten Fotos oben die noch nicht gebauten: sofort aus dem Speicher des Browsers (`assets/store.js`), danach mit dem Worker abgeglichen. Auf der Seite eines Fotos ändert und löscht man seine eigenen Fotos. Der Kopf jeder Seite fragt per Script (`assets/account.js`) den Dienst `id` (`ID_BASE_URL`), wer angemeldet ist.
Die Funktion `functions/api` leitet `/api` an den Worker des Editors weiter (`wrangler.<umgebung>.toml`, wird vom Workflow nach `wrangler.toml` kopiert). Einrichtung und Links der Alben:
`editor/doc/einrichtung.md`, Abschnitt „Fotos hochladen“.
Auf der Upload-Seite öffnet ein Klick auf ein Foto die Großansicht; das (x) nimmt ein Foto wieder heraus (`POST /api/photos/album/remove`), aber nur, wenn es dieser Browser oder diese angemeldete Person hochgeladen hat.

`bin/serve` listens on all addresses, so a phone in the same network can open `http://<ip of the machine>:4001`: the pages the server hands out then name that machine and the port of the sign-in service instead of the local names (`.schnackenburg.localhost`), and `/api` calls are passed on to the Worker as if they came from the photo site by its name. Start the sign-in service with `npm run local` in `id` (it listens on all addresses too).

Die Fotoreihen (`ul.rows`) legt `assets/layout.js` aus, nach Flickrs Verfahren (justified-layout): Eine Zeile nimmt Fotos, bis ihre Höhe innerhalb von ±25 % der Zielhöhe liegt (`--row-height` in `style/components.css`, 13rem, mobil 8rem); passt das nächste Foto nicht mehr, gilt das nähere von „mit“ und „ohne“. Die letzte, nicht füllbare Zeile hat die Höhe der Zeile darüber und steht links. `assets/rows.js` wendet das vor dem ersten Zeichnen und bei jeder Größenänderung auf die Listen an; ohne Script bleibt die reine CSS-Ansicht. Die Testmatrix (Breiten × Zielhöhen × Abstände × Fotomengen und -formen, rund 9000 Fälle) läuft mit `node --test test/layout.test.mjs`.
