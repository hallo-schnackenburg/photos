# photos

The photos of Schnackenburg as a small static site: albums (folders of objects), each picture on a page of its own with maker, date and license. Generated from the contents data repo. Only a picture with a **license** is shown: somebody has chosen what others may do with it.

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

What is shown: objects of the type `object:image` with a `license`. An album is a folder of objects (`of: object`); pictures without one are in "Weitere Fotos". The maker is `origin.by` of the object; the line under a picture is its `credit` if it has one.

Build and deployment (`.github/workflows/build.yml`): a client of the data repository, like `website`; it needs the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable `FILES_BASE_URL` in this repository. Cloudflare Pages project `schnackenburg-photos`.

Layout:

- `lib/photos.rb` – loading, albums, URLs, build
- `templates/` – ERB templates; `layout.html.erb` wraps every page, `_*.html.erb` are partials
- `assets/style.css` – all styling; variables at the top
