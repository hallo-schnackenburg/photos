require "cgi"
require "date"
require "erb"
require "fileutils"
require "json"
require "set"
require "shellwords"

# The photos of Schnackenburg: albums and their pictures, from the database of the data repository (entries.sqlite, made by the editor:
# core/src/sqlite-rows.ts), like the other clients. An album is a folder of objects of the subtype album
# (`folder:album`) and lies anywhere; what lies in an album is public. People add pictures through the upload link of an album (/hochladen/).
# A picture is made by its `made_by`, else by its `owner` if that is an account (who uploaded it). A license is optional:
# without one all rights are reserved.
module Photos
  ROOT = File.expand_path("..", __dir__)

  # Reads NAME=value lines of `.env` in the project folder into ENV (for bin/build and bin/serve). What is set in the environment already stays.
  def self.load_env_file(path = File.join(ROOT, ".env"))
    return unless File.file?(path)
    File.readlines(path, chomp: true).each do |line|
      name, value = line.strip.sub(/\Aexport\s+/, "").split("=", 2)
      next if name.nil? || name.start_with?("#") || value.nil?
      ENV[name] ||= value.strip.sub(/\A(["'])(.*)\1\z/, '\2')
    end
  end

  MONTHS = %w[Januar Februar März April Mai Juni Juli August September Oktober November Dezember].freeze

  # A picture without a license: all rights reserved.
  ALL_RIGHTS = "all_rights".freeze

  class Config
    attr_reader :data_dir, :database_file, :out_dir, :base_url, :files_base_url, :id_base_url, :site_name, :noindex, :icon, :analytics_token

    def initialize(env = ENV)
      # The data repository bin/data makes the database of (for bin/serve), and the database the site is built from.
      @data_dir = File.expand_path(env.fetch("CONTENTS_DIR", "../database/dev"), ROOT)
      @database_file = File.expand_path(env.fetch("DATABASE_FILE", File.join("tmp", "entries.sqlite")), ROOT)
      @out_dir  = File.join(ROOT, "_site")
      @base_url = env.fetch("BASE_URL", "https://fotos.schnackenburg.de").chomp("/")
      files = env["FILES_BASE_URL"].to_s.strip
      abort "FILES_BASE_URL is not set: the public base URL of the object storage (https://<bucket>.<endpoint host>). Images are only taken from there." if files.empty?
      @files_base_url = files.chomp("/")
      # The profiles of the photographers are a service of their own.
      # The sign-in service: its address is where the header sends people to sign in, and where the pages ask who is signed in.
      @id_base_url = env.fetch("ID_BASE_URL", "https://id.schnackenburg.de").chomp("/")
      @site_name    = env.fetch("SITE_NAME", "Schnackenburg Fotos")
      @noindex      = env["NOINDEX"] == "1" # test deployments: not for search engines
      # Where the site runs: production, dev or test (the build workflow says it); nothing said is the own machine. It has its own colour of icon.
      environment = env.fetch("ENVIRONMENT", "local")
      abort "ENVIRONMENT is #{environment}, but must be local, dev, staging, test or production." unless %w[local dev staging test production].include?(environment)
      @icon = environment == "production" ? "photos" : "photos-#{environment}"
      @analytics_token = env["WEB_ANALYTICS_TOKEN"].to_s[/\A\h{32}\z/] # Cloudflare Web Analytics (no cookies); none: nothing is counted
    end
  end

  module Slug
    TRANSLIT = { "ä" => "ae", "ö" => "oe", "ü" => "ue", "Ä" => "ae", "Ö" => "oe", "Ü" => "ue", "ß" => "ss" }.freeze

    def self.call(text)
      s = text.to_s.gsub(/[äöüÄÖÜß]/, TRANSLIT).gsub("&", " und ")
      s = s.unicode_normalize(:nfkd).gsub(/\p{Mn}/, "")
      s.downcase.gsub(/[^a-z0-9]+/, "-").gsub(/\A-+|-+\z/, "")
    end
  end

  Album = Struct.new(:id, :name, :slug, :photos, :folder, keyword_init: true) do
    def url = "/album/#{slug}/"
    def cover = photos.first
    def date = photos.map { |p| p["date"].to_s }.max.to_s
  end

  # Somebody with an account (its handle) has the page /~/<handle>/, with or without pictures: a page that a build leaves out stays in the
  # cache of Cloudflare Pages with its old content for up to a week.
  Person = Struct.new(:id, :handle, :name, :photos, keyword_init: true) do
    def url = "/~/#{handle}/"
  end

  # The pictures a person put into their own stream (their album in Personen): their pages lie under the page of the person and lead back to it.
  Stream = Struct.new(:name, :url, :photos, keyword_init: true)

  # What the site reads of entries.sqlite: the entries (each as in its file, with `type`, `kind` and `subtype` apart), the German names of the model
  # (labels) and what the data knows beside the entries (meta). A database without entries gives a site without pictures.
  class Database
    # The form of entries.sqlite this reads (editor: core/scripts/sqlite-write.ts, SQLITE_VERSION): another one is an error, not a guess.
    VERSION = 4

    attr_reader :records, :labels, :meta

    def initialize(path)
      raise "#{path} does not exist: make it with bin/data (or set DATABASE_FILE)" unless File.exist?(path)
      require "sqlite3"
      db = SQLite3::Database.new(path, readonly: true)
      version = db.get_first_value("PRAGMA user_version")
      raise "#{path} has version #{version}, this reads version #{VERSION}: make it again with the editor of the same state (gh workflow run validate.yml in the data repository)" unless version == VERSION
      @records = db.execute("SELECT type, kind, subtype, data FROM entries ORDER BY id").map do |type, kind, subtype, json|
        JSON.parse(json).merge({ "type" => type, "kind" => kind, "subtype" => subtype }.compact)
      end
      @labels = db.execute('SELECT "set", key, label, url FROM labels').each_with_object({}) { |(set, key, label, url), all| (all[set] ||= {})[key] = [label, url] }
      @meta = db.execute("SELECT key, value FROM meta").to_h
    ensure
      db&.close
    end
  end

  # Reads the database and derives what the pages need. Nothing here is stored back.
  class Data
    attr_reader :config, :albums, :photos, :people, :labels, :meta

    def initialize(config)
      @config = config
      database = Database.new(config.database_file)
      @by_id = database.records.to_h { |r| [r["id"], r] }
      @labels = database.labels
      @meta = database.meta
      # The folder that holds an album per person (their own stream): those are no albums of this site.
      @people_folder = @meta["people_folder"]
      build_albums
      build_streams
      build_people
    end

    def [](id) = @by_id[id]

    # A folder of objects with the subtype album; not the album of a person.
    def album?(record) = record["type"] == "folder" && record["of"] == "object" && record["subtype"] == "album" && record["parent"] != @people_folder

    # The German name of a value of a field with a choice ("object.license"), with its address if it has one.
    def label_of(set, key) = labels.dig(set, key) || [key, nil]

    def image_url(photo, preview: false)
      files = Array(photo["files"])
      file  = files.find { |f| f["role"] == "main" } || files.first
      return unless file && file["path"]
      path = (Array(file["variants"]).find { |v| v["kind"] == "preview" } || {})["path"] if preview
      "#{config.files_base_url}/#{path || file["path"]}"
    end

    # Who made the picture: the people and organizations of `made_by`, else the person who uploaded it.
    def makers(photo)
      by = Array(photo["made_by"]).filter_map { |id| self[id] }
      return by if by.any?
      # The account that uploaded a picture is only named when nobody wrote a credit line (the credit says who really took the picture); an owner
      # that is a person or an organization is a lender, and no maker.
      holder = self[photo["owner"]] if photo["credit"].to_s.empty?
      holder && holder["type"] == "account" ? [holder] : []
    end

    # The handle of an account if it can stand in an address.
    def self.handle(record)
      handle = record["handle"].to_s
      record["type"] == "account" && handle.match?(/\A[a-z0-9][a-z0-9-]*\z/) ? handle : nil
    end

    # The account a maker has: the maker is one (whoever uploaded the picture), or a person the team connected with one (the oldest, if several).
    def account_of(record)
      return record if record["type"] == "account"
      (@accounts ||= @by_id.values.select { |r| Data.handle(r) && r["person"] }.sort_by { |r| r["id"] }.group_by { |r| r["person"] }.transform_values(&:first))[record["id"]]
    end

    # The page of a maker, if there is one.
    def person_url(record) = (account = account_of(record)) && (handle = Data.handle(account)) && "/~/#{handle}/"

    def label(record) = record["title"] || record["name"] || record["id"]

    # Width over height of the picture, for the rows of the grids (3:2 where the size is not known).
    def ratio(photo)
      files = Array(photo["files"])
      file = files.find { |f| f["role"] == "main" } || files.first || {}
      width, height = file["width"].to_f, file["height"].to_f
      width.positive? && height.positive? ? (width / height).round(4) : 1.5
    end

    # The tags of a picture (the database has only the public ones).
    def tags(photo) = Array(photo["tags"])

    def neighbours(photo)
      list = photo["album"].photos
      i = list.index(photo)
      [i && i > 0 ? list[i - 1] : nil, i ? list[i + 1] : nil]
    end

    private

    def image?(r) = r["type"] == "object" && r["kind"] == "image" && image_url(r)

    def build_albums
      @photos = @by_id.values.select { |r| image?(r) && album_of(r) }
      used = Set.new
      grouped = @photos.group_by { |p| album_of(p) }
      @albums = grouped.map do |folder, photos|
        name = folder["name"].to_s
        slug = Slug.call(name)
        slug = folder["id"] if slug.empty?
        slug = "#{slug}-#{folder["id"][-6..]}" if used.include?(slug)
        used << slug
        photos = photos.sort_by { |p| [p["date"].to_s, p["title"].to_s] }.reverse
        Album.new(id: folder["id"], name: name, slug: slug, photos: photos, folder: folder)
      end.sort_by { |a| [a.date, a.name] }.reverse
      @albums.each do |album|
        taken = Set.new
        album.photos.each do |photo|
          # The end of the id stays in the address, so that the old address of a renamed picture can be found again (assets/moved.js).
          slug = Slug.call(photo["title"])
          slug = slug.empty? ? photo["id"] : "#{slug}-#{photo["id"][-6..]}"
          slug = "#{slug}-#{taken.size}" if taken.include?(slug)
          taken << slug
          photo["album"] = album
          photo["url"]   = "#{album.url}#{slug}/"
        end
      end
    end

    # The pictures in the album of a person (in Personen) whose owner has a handle; one stream per person, its pages under the page of the person.
    def build_streams
      streams = {}
      @by_id.each_value do |r|
        next unless image?(r) && (folder = self[r["parent"]]) && folder["parent"] == @people_folder
        owner = self[r["owner"]] or next
        handle = Data.handle(owner) or next
        (streams[handle] ||= Stream.new(name: label(owner), url: "/~/#{handle}/", photos: [])).photos << r
      end
      streams.each_value do |stream|
        stream.photos.sort_by! { |p| [p["date"].to_s, p["title"].to_s] }.reverse!
        taken = Set.new
        stream.photos.each do |photo|
          slug = Slug.call(photo["title"])
          slug = slug.empty? ? photo["id"] : "#{slug}-#{photo["id"][-6..]}"
          slug = "#{slug}-#{taken.size}" if taken.include?(slug)
          taken << slug
          photo["album"] = stream
          photo["url"] = "#{stream.url}#{slug}/"
          @photos << photo
        end
      end
    end

    def build_people
      found = {}
      @by_id.each_value do |r|
        handle = Data.handle(r) or next
        found[handle] = Person.new(id: r["id"], handle: handle, name: label(r), photos: [])
      end
      @photos.each do |photo|
        makers(photo).each do |maker|
          person = found[(account = account_of(maker)) && Data.handle(account)] or next
          person.photos << photo unless person.photos.include?(photo)
        end
      end
      found.each_value { |person| person.photos = person.photos.sort_by { |p| [p["date"].to_s, p["title"].to_s] }.reverse }
      @people = found.values.sort_by(&:handle)
    end


    # The album a picture lies in (its parent), if the parent is an album.
    def album_of(photo)
      folder = self[photo["parent"]]
      folder if folder && album?(folder)
    end
  end

  class View
    attr_reader :data, :config, :page

    def initialize(data, page)
      @data   = data
      @config = data.config
      @page   = page
    end

    def render(name, locals = {})
      template = ERB.new(File.read(File.join(ROOT, "templates", "#{name}.html.erb"), encoding: "UTF-8"), trim_mode: "-")
      b = binding
      locals.each { |k, v| b.local_variable_set(k, v) }
      template.result(b)
    end

    def h(text) = CGI.escapeHTML(text.to_s)

    # "2020", "2026-12", "2026-12-06" (the dates of the data are EDTF) as "2020", "Dezember 2026", "6. Dezember 2026".
    def date_de(text)
      y, m, d = text.to_s.split("-")
      return "" unless y&.match?(/\A\d{4}\z/)
      return y unless m&.match?(/\A\d{2}\z/)
      month = MONTHS[m.to_i - 1]
      return y unless month
      d&.match?(/\A\d{2}\z/) ? "#{d.to_i}. #{month} #{y}" : "#{month} #{y}"
    end

    CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

    # The month of a picture as "2026-12": its date, else the creation time in its id (a ULID).
    def month_of(photo)
      date = photo["date"].to_s
      return date[0, 7] if date.match?(/\A\d{4}-\d{2}/)
      ms = photo["id"].to_s[0, 10].upcase.each_char.reduce(0) { |sum, c| (i = CROCKFORD.index(c)) ? sum * 32 + i : (return nil) }
      ms.positive? ? Time.at(ms / 1000).strftime("%Y-%m") : nil
    end

    # "Dezember 2026", "November, Dezember 2026", "Dezember 2025, Januar 2026".
    def months_de(photos)
      keys = photos.filter_map { |p| month_of(p) }.uniq.sort
      keys.each_with_index.map do |key, i|
        year, month = key.split("-")
        keys[i + 1]&.start_with?("#{year}-") ? MONTHS[month.to_i - 1] : "#{MONTHS[month.to_i - 1]} #{year}"
      end.join(", ")
    end

    # The note under every page: when it was built, from which code and which data commit (as far as git knows them).
    def build_stamp
      @@build_stamp ||= begin
        commit = ->(dir) { (`git -C #{dir.to_s.shellescape} rev-parse --short=7 HEAD 2>/dev/null`.strip.then { |c| c.empty? ? nil : c }) }
        ENV["TZ"] ||= "Europe/Berlin"
        time = Time.now
        stamp = ["Gebaut am #{time.strftime("%d.%m.%Y, %H:%M")}", "Code #{commit.(ROOT) || "unbekannt"}", "Daten #{data.meta["commit"].to_s[0, 7].then { |c| c.empty? ? "unbekannt" : c }}"]
        stamp.join(" · ")
      end
    end

    def photos_count(n) = n == 1 ? "1 Foto" : "#{n} Fotos"

    def absolute(url) = "#{config.base_url}#{url}"

    def asset(name)
      path = File.join(ROOT, "assets", name)
      # style.css imports the shared files: the newest of them counts, so a change there is not served from the cache
      time = name == "style.css" ? Dir.glob(File.join(ROOT, "assets", "**", "*.css")).map { |f| File.mtime(f).to_i }.max : File.mtime(path).to_i
      "/assets/#{name}?v=#{time}"
    end

    # The line under a picture: the credit as it was written, else the makers.
    def credit(photo)
      photo["credit"] || data.makers(photo).map { |m| data.label(m) }.join(", ").then { |t| t.empty? ? nil : "Foto: #{t}" }
    end

    # A picture without a license is all rights reserved.
    def license_label(photo) = data.label_of("object.license", photo["license"] || ALL_RIGHTS)[0]

    def license_url(photo) = data.label_of("object.license", photo["license"] || ALL_RIGHTS)[1]

    # The licenses as the page script needs them: [key, label, url].
    def licenses_json = JSON.generate(data.labels.fetch("object.license", {}).map { |key, (label, url)| [key, label, url] })
  end

  class Builder
    def initialize(config = Config.new)
      @config = config
    end

    def call
      started = Time.now
      @data = Data.new(@config)
      @tmp = "#{@config.out_dir}.tmp"
      FileUtils.rm_rf(@tmp)
      FileUtils.mkdir_p(@tmp)
      @pages = []

      page("/", "index", title: nil, description: "Fotos aus Schnackenburg an der Elbe: Alben, Veranstaltungen, Orte.", image: cover_image)
      @data.albums.each do |album|
        page(album.url, "album", title: album.name, back: ["/", "Alben"], album: album, description: "#{album.name}: #{album.photos.size == 1 ? "1 Foto" : "#{album.photos.size} Fotos"}.", image: @data.image_url(album.cover))
      end
      @data.photos.each do |photo|
        page(photo["url"], "photo", title: @data.label(photo), back: [photo["album"].url, photo["album"].name], photo: photo, description: photo["caption"] || "#{@data.label(photo)}, Foto aus Schnackenburg.", image: @data.image_url(photo))
      end
      @data.people.each do |person|
        count = person.photos.size == 1 ? "1 Foto" : "#{person.photos.size} Fotos"
        page(person.url, "person", title: person.name, back: ["/", "Alben"], person: person, description: "#{person.name}: #{count}.", image: person.photos.first && @data.image_url(person.photos.first))
      end
      # For the 404 page: where the albums are (the old addresses lead there).
        write("albums.json", JSON.generate(@data.albums.map(&:slug)))
      # For the page of a person: where the page of each picture is (the pictures that are not built yet have none).
      write("photos.json", JSON.generate(@data.photos.to_h { |p| [p["id"], p["url"]] }))
      # The page of a picture that is not built yet: the browser fills it from its own store (pending-early.js); once the picture is built it leads on.
      page("/foto/", "pending", title: "Foto", noindex: true, sitemap: false, back: ["/", "Alben"])
      page("/hochladen/", "upload", title: "Fotos hochladen", noindex: true, sitemap: false)
      page("/404.html", "not_found", title: "Seite nicht gefunden", back: ["/", "Alben"], file: "404.html", sitemap: false)

      write("sitemap.xml", sitemap)
      write("robots.txt", @config.noindex ? "User-agent: *\nDisallow: /\n" : "User-agent: *\nAllow: /\nSitemap: #{@config.base_url}/sitemap.xml\n")
      write("_headers", "/*\n  X-Robots-Tag: noindex, nofollow\n") if @config.noindex
      FileUtils.cp_r(File.join(ROOT, "assets"), File.join(@tmp, "assets"))

      FileUtils.rm_rf(@config.out_dir)
      FileUtils.mv(@tmp, @config.out_dir)
      puts format("Built %d pages (%d albums, %d photos) from %s in %.2fs", @pages.size, @data.albums.size, @data.photos.size, @config.database_file, Time.now - started)
    end

    private

    def cover_image
      first = @data.albums.first&.cover
      first && @data.image_url(first)
    end

    def page(url, template, title:, description: nil, image: nil, file: nil, sitemap: true, noindex: false, back: nil, **locals)
      meta = { url: url, title: title, description: description, image: image, template: template, noindex: noindex, back: back }
      view = View.new(@data, meta)
      body = view.render(template, locals)
      html = view.render("layout", body: body)
      write(file || File.join(url.delete_prefix("/"), "index.html"), html)
      @pages << url if sitemap
    end

    def write(rel, content)
      path = File.join(@tmp, rel)
      FileUtils.mkdir_p(File.dirname(path))
      File.write(path, content)
    end

    def sitemap
      urls = @pages.map { |u| "  <url><loc>#{CGI.escapeHTML(@config.base_url + u)}</loc></url>" }
      %(<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n#{urls.join("\n")}\n</urlset>\n)
    end
  end
end
