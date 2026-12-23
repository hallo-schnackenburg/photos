require "json"
require "minitest/autorun"
require "tmpdir"
require "sqlite3"
require_relative "../lib/photos"

class PhotosTest < Minitest::Test
  FOLDER = "01aaaaaaaaaaaaaaaaaaaaaaaa"
  ANNA   = "01bbbbbbbbbbbbbbbbbbbbbbbb"
  BERT   = "01cccccccccccccccccccccc"
  CARL   = "01gggggggggggggggggggggggg"
  COLLECTION = "01ffffffffffffffffffffffff"
  PERSONAL   = "01hhhhhhhhhhhhhhhhhhhhhhhh"

  def setup
    @dir = Dir.mktmpdir
    @out = Dir.mktmpdir
    write("folders", FOLDER, "type" => "folder:album", "of" => "object", "name" => "Lichterfest 2026")
    write("accounts", ANNA, "type" => "account", "name" => "Anna Beispiel", "handle" => "anna")
    write("accounts", BERT, "type" => "account", "name" => "Bert Ohne", "handle" => "bert")
  end

  def teardown
    FileUtils.rm_rf([@dir, @out])
  end

  PEOPLE_FOLDER_ID = "0000000000000000000000pers"
  LICENSES = [%w[all_rights Alle\ Rechte\ vorbehalten], ["cc_by", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/deed.de"], ["cc0", "Gemeinfrei (CC0)", "https://creativecommons.org/publicdomain/zero/1.0/deed.de"]].freeze

  # An entry of the data, as the database has it (the editor's core/src/sqlite-rows.ts): the type path apart in type, kind and subtype.
  def write(_dir, id, record)
    (@records ||= {})[id] = { "id" => id }.merge(record)
  end

  def database(version: Photos::Database::VERSION)
    path = File.join(@dir, "entries.sqlite")
    FileUtils.rm_f(path)
    db = SQLite3::Database.new(path)
    db.execute_batch('CREATE TABLE entries (id TEXT, type TEXT, kind TEXT, subtype TEXT, data TEXT); CREATE TABLE labels ("set" TEXT, key TEXT, label TEXT, url TEXT); CREATE TABLE meta (key TEXT, value TEXT);')
    db.execute("PRAGMA user_version = #{version}")
    (@records || {}).each_value do |r|
      type, second, third = r["type"].split(":")
      kind, subtype = type == "folder" ? [nil, second] : [second, third]
      db.execute("INSERT INTO entries VALUES (?, ?, ?, ?, ?)", [r["id"], type, kind || r["kind"], subtype || r["subtype"], JSON.generate(r)])
    end
    LICENSES.each { |key, label, url| db.execute("INSERT INTO labels VALUES ('object.license', ?, ?, ?)", [key, label, url]) }
    { "people_folder" => PEOPLE_FOLDER_ID, "commit" => "abcdef0123" }.each { |k, v| db.execute("INSERT INTO meta VALUES (?, ?)", [k, v]) }
    db.close
    path
  end

  def photo(id, license: "cc_by", **fields)
    write("objects", id, { "type" => "object:image", "title" => "Bild #{id[-2..]}", "parent" => FOLDER,
                           "files" => [{ "role" => "main", "path" => "files/#{id[-2..]}/original.jpg" }] }.merge(license ? { "license" => license } : {}).merge(fields.transform_keys(&:to_s)))
  end

  def build(extra = {})
    env = { "DATABASE_FILE" => database, "FILES_BASE_URL" => "https://files.example.de", "BASE_URL" => "https://f.example.de", "NOINDEX" => nil }.merge(extra)
    config = Photos::Config.new(env)
    config.instance_variable_set(:@out_dir, @out)
    capture_io { Photos::Builder.new(config).call }
    Dir[File.join(@out, "**", "*")].select { |f| File.file?(f) }.to_h { |f| [f.delete_prefix("#{@out}/"), File.read(f)] }
  end

  def test_a_database_of_another_form_is_an_error_and_one_without_entries_a_site_without_pictures
    error = assert_raises(RuntimeError) { Photos::Database.new(database(version: 2)) }
    assert_match(/version 2, this reads version 4/, error.message)
    files = build
    assert_includes files.keys, "index.html"
    assert_equal [], JSON.parse(files["photos.json"]).keys
  end

  def test_only_pictures_in_albums_are_shown_with_or_without_a_license
    photo("01dddddddddddddddddddddd01")
    photo("01dddddddddddddddddddddd02", license: nil)
    write("folders", COLLECTION, "type" => "folder:collection", "of" => "object", "name" => "Archiv")
    photo("01dddddddddddddddddddddd03", "parent" => COLLECTION)
    files = build
    assert_includes files["index.html"], "2 Fotos"
    refute_includes files.keys.join, "archiv"
    refute files.values.join.include?("files/03/original.jpg")
    assert files.values.join.include?("files/02/original.jpg")
  end

  def test_a_picture_without_a_license_is_all_rights_reserved
    photo("01dddddddddddddddddddddd01", license: nil)
    assert(build.values.any? { |t| t.include?("Alle Rechte vorbehalten") })
  end

  def test_a_folder_with_the_subtype_album_counts
    write("folders", COLLECTION, "type" => "folder", "subtype" => "album", "of" => "object", "name" => "Zweiter")
    photo("01dddddddddddddddddddddd01", "parent" => COLLECTION)
    assert build.key?("album/zweiter/index.html")
  end

  def test_album_and_photo_pages
    photo("01dddddddddddddddddddddd01", "caption" => "Die Lichter", "date" => "2026-11-28", "tags" => %w[fest])
    files = build
    assert_includes files["index.html"], 'href="/album/lichterfest-2026/"'
    assert_includes files["album/lichterfest-2026/index.html"], "Lichterfest 2026"
    page = files.find { |k, _| k.start_with?("album/lichterfest-2026/bild-01") }&.last
    assert page, "no page for the photo"
    assert_includes page, "Die Lichter"
    assert_includes page, "28. November 2026"
    assert_includes page, "CC BY 4.0"
    assert_includes page, "https://files.example.de/files/01/original.jpg"
    assert_includes page, "fest"
  end

  def test_the_maker_links_to_the_page_of_the_person_only_when_the_person_has_a_handle
    write("entities", CARL, "type" => "person", "name" => "Carl Ohne Handle")
    photo("01dddddddddddddddddddddd01", "made_by" => [ANNA])
    photo("01dddddddddddddddddddddd02", "made_by" => [CARL])
    files = build
    pages = files.select { |k, _| k.start_with?("album/lichterfest-2026/bild-") }.values
    assert_equal 1, pages.count { |p| p.include?('href="/~/anna/"') }
    assert pages.any? { |p| p.include?("Carl Ohne Handle") && !p.include?("/~/") }
    refute files.key?("~/carl/index.html")
  end

  def test_every_page_but_those_of_production_say_when_it_was_built_and_from_which_code_and_data
    page = build("NOINDEX" => "1")["foto/index.html"]
    assert_includes page, "build-toggle"
    assert_match(/Gebaut am \d\d\.\d\d\.\d{4}, \d\d:\d\d · Code \w+ · Daten \w+/, page)
    refute_includes build["foto/index.html"], "build-toggle"
  end

  def test_there_is_a_page_for_pictures_that_are_not_built_yet
    page = build["foto/index.html"]
    assert_includes page, "pending-early.js"
    assert_includes page, 'data-files="https://files.example.de"'
    assert_includes page, "noindex"
  end

  def test_every_person_with_a_handle_has_a_page_with_their_pictures_newest_first
    photo("01dddddddddddddddddddddd01", "made_by" => [ANNA], "date" => "2026-11-01")
    photo("01dddddddddddddddddddddd02", "made_by" => [ANNA], "date" => "2026-11-28")
    photo("01dddddddddddddddddddddd03", "made_by" => [BERT])
    files = build
    page = files["~/anna/index.html"]
    assert_includes page, "Anna Beispiel"
    assert_includes page, 'class="title-actions"'
    assert_includes page, '<p class="subtitle" data-count="2">2 Fotos</p>'
    assert_includes page, '<div id="person" data-handle="anna" data-name="Anna Beispiel"'
    assert_equal %w[01dddddddddddddddddddddd02 01dddddddddddddddddddddd01], page.scan(/<li data-id="(\w+)"/).flatten
    assert_includes files["~/bert/index.html"], '<p class="subtitle" data-count="1">1 Foto</p>'
    assert_includes files["sitemap.xml"], "/~/anna/"
  end

  def test_a_maker_without_an_entry_is_shown_with_the_name
    photo("01dddddddddddddddddddddd01", "made_by" => ["Otto Kiehn", "01zzzzzzzzzzzzzzzzzzzzzzzz"])
    pages = build.values
    assert(pages.any? { |t| t.include?(%q(<span class="chip">Otto Kiehn</span>)) })
    refute(pages.any? { |t| t.include?("01zzzzzzzzzzzzzzzzzzzzzzzz") })
  end

  def test_pictures_outside_of_albums_are_not_shown
    write("objects", "01dddddddddddddddddddddd03", "type" => "object:image", "title" => "Ohne Ordner", "license" => "cc0",
                                                  "files" => [{ "role" => "main", "path" => "files/03/original.jpg" }])
    refute_includes build["index.html"], "Ohne Ordner"
    assert_includes build["index.html"], "Noch keine Fotos"
  end

  def test_the_albums_of_people_are_no_albums_and_their_pictures_are_on_the_page_of_the_person
    write("folders", PEOPLE_FOLDER_ID, "type" => "folder", "of" => "object", "name" => "Personen")
    write("folders", PERSONAL, "type" => "folder:album", "parent" => PEOPLE_FOLDER_ID, "of" => "object", "name" => "Anna Beispiel")
    photo("01dddddddddddddddddddddd04", "parent" => PERSONAL, "title" => "Im Stream", "owner" => ANNA, "date" => "2026-12-01")
    photo("01dddddddddddddddddddddd03", "parent" => PERSONAL, "title" => "Älter", "owner" => ANNA, "date" => "2026-01-01")
    files = build
    refute_includes files.keys.join, "anna-beispiel"
    refute_includes files.keys.join, "album/"
    assert_includes files["index.html"], "Noch keine Fotos"
    # the pictures of the stream are on the page of the person, newest first, with pages of their own under it
    person = files["~/anna/index.html"]
    assert_equal %w[01dddddddddddddddddddddd04 01dddddddddddddddddddddd03], person.scan(/<li data-id="(\w+)"/).flatten
    assert_includes person, 'href="/~/anna/im-stream-dddd04/"'
    page = files["~/anna/im-stream-dddd04/index.html"]
    assert_includes page, 'data-album="/~/anna/"'
    assert_includes page, 'rel="next" href="/~/anna/aelter-dddd03/"'
    refute_includes page, "<dt>Album</dt>"
    assert_includes page, 'href="/~/anna/">Anna Beispiel</a>'
    assert_equal "/~/anna/im-stream-dddd04/", JSON.parse(files["photos.json"])["01dddddddddddddddddddddd04"]
    assert_includes files["sitemap.xml"], "/~/anna/im-stream-dddd04/"
  end

  def test_a_stream_picture_of_somebody_without_a_handle_is_not_shown
    write("accounts", CARL, "type" => "account", "name" => "Carl Ohne Handle", "handle" => "Carl Ohne")
    write("folders", PEOPLE_FOLDER_ID, "type" => "folder", "of" => "object", "name" => "Personen")
    write("folders", PERSONAL, "type" => "folder:album", "parent" => PEOPLE_FOLDER_ID, "of" => "object", "name" => "Carl")
    photo("01dddddddddddddddddddddd04", "parent" => PERSONAL, "title" => "Im Stream", "owner" => CARL)
    refute build.values.join.include?("Im Stream")
  end

  def test_a_person_the_team_connected_with_an_account_leads_to_its_page_and_their_pictures_are_there
    write("entities", CARL, "type" => "person", "name" => "Carl der Fotograf")
    write("objects", "01dddddddddddddddddddddd09", "type" => "object", "kind" => "image", "title" => "Von Carl", "parent" => FOLDER, "made_by" => [CARL], "files" => [{ "role" => "main", "path" => "files/x.jpg" }])
    page = build.find { |path, _| path.start_with?("album/") && path.include?("von-carl") }.last
    assert_includes page, '<span class="chip">Carl der Fotograf</span>'

    write("accounts", ANNA, "type" => "account", "name" => "Anna Beispiel", "handle" => "anna", "person" => CARL)
    files = build
    page = files.find { |path, _| path.start_with?("album/") && path.include?("von-carl") }.last
    assert_includes page, '<a class="chip" href="/~/anna/">Carl der Fotograf</a>'
    assert_includes files["~/anna/index.html"], "01dddddddddddddddddddddd09"
    assert_includes files["~/anna/index.html"], "<h1>Anna Beispiel</h1>", "the page has the name of the account"
  end

  def test_a_person_with_a_handle_and_without_pictures_has_a_page_too
    page = build["~/anna/index.html"]
    assert_includes page, '<p class="subtitle" data-count="0">0 Fotos</p>'
    assert_includes page, '<div id="person" data-handle="anna"'
  end

  def test_test_deployments_are_not_for_search_engines
    photo("01dddddddddddddddddddddd01")
    env = { "DATABASE_FILE" => database, "FILES_BASE_URL" => "https://f.example.de", "NOINDEX" => "1" }
    config = Photos::Config.new(env)
    config.instance_variable_set(:@out_dir, @out)
    capture_io { Photos::Builder.new(config).call }
    assert_includes File.read(File.join(@out, "robots.txt")), "Disallow: /"
    assert_includes File.read(File.join(@out, "_headers")), "noindex"
  end

  def test_every_page_has_the_sign_in_link_and_the_script_that_replaces_it
    photo("01dddddddddddddddddddddd01")
    files = build
    index = files["index.html"]
    assert_includes index, '<nav class="account" data-id="https://id.schnackenburg.de">'
    assert_includes index, 'href="https://id.schnackenburg.de/?return=https%3A%2F%2Ff.example.de%2F"'
    assert_match(%r{<script type="module" src="/assets/account\.js\?v=\d+"></script>}, index)
  end

  def test_the_address_of_the_sign_in_service_can_be_set
    config = Photos::Config.new({ "DATABASE_FILE" => database, "FILES_BASE_URL" => "https://f.example.de", "ID_BASE_URL" => "https://id.dev.example.de/" })
    assert_equal "https://id.dev.example.de", config.id_base_url
  end

  def test_the_addresses_of_the_albums_are_listed_for_the_old_addresses
    photo("01dddddddddddddddddddddd01")
    assert_equal ["lichterfest-2026"], JSON.parse(build["albums.json"])
  end

  def test_upload_page_is_there_for_the_link_and_not_for_search_engines
    files = build
    page = files["hochladen/index.html"]
    assert_includes page, '<div id="upload" data-id="https://id.schnackenburg.de" data-files="https://files.example.de" data-api="/api">'
    # its shape stands until upload.js knows the album (STYLE.md, "Warten")
    assert_includes page, '<span class="button button--xl button--block skeleton" aria-hidden="true"></span>'
    assert_includes page, 'name="robots" content="noindex, nofollow"'
    refute_includes files["sitemap.xml"], "/hochladen/"
  end

  def test_the_pictures_of_an_album_lie_in_rows_by_their_proportions
    photo("01dddddddddddddddddddddd01", "files" => [{ "role" => "main", "path" => "files/01/original.jpg", "width" => 3000, "height" => 2000 }])
    photo("01dddddddddddddddddddddd02")
    page = build["album/lichterfest-2026/index.html"]
    assert_includes page, '<li data-id="01dddddddddddddddddddddd01" style="--r: 1.5">'
    assert_equal 2, page.scan(%q(style="--r:)).size
  end

  def test_a_picture_without_a_description_has_a_hidden_one_for_the_owner_view
    photo("01dddddddddddddddddddddd01")
    page = build.values.find { |text| text.include?('data-photo="01dddddddddddddddddddddd01"') }
    assert_includes page, '<p class="caption" data-field="caption" hidden></p>'
  end

  def test_a_picture_page_has_the_viewer_with_the_details_in_the_sidebar
    photo("01dddddddddddddddddddddd01", "caption" => "Am Hafen")
    photo("01dddddddddddddddddddddd02")
    files = build
    page = files.values.find { |text| text.include?('data-photo="01dddddddddddddddddddddd01"') }
    refute_nil page
    assert_includes page, '<p class="caption" data-field="caption">Am Hafen</p>'
    assert_includes page, 'class="side"'
    assert_includes page, 'class="owner" hidden'
    assert_includes page, 'data-act="edit"'
    assert_includes page, 'data-field="license"'
    assert_includes page, 'photo-early.js'
    assert_includes page, '&quot;cc_by&quot;,&quot;CC BY 4.0&quot;'
  end

  def test_the_address_of_a_picture_ends_with_the_end_of_its_id_so_that_it_can_be_found_after_a_rename
    photo("01dddddddddddddddddddddd01", "title" => "Bierstand mit Otto")
    files = build
    index = JSON.parse(files["photos.json"])
    assert_equal "/album/lichterfest-2026/bierstand-mit-otto-dddd01/", index["01dddddddddddddddddddddd01"]
    assert files.key?("album/lichterfest-2026/bierstand-mit-otto-dddd01/index.html")
  end

  def test_a_picture_with_equal_title_and_equal_id_end_still_gets_its_own_address
    photo("01dddddddddddddddddddddd01", "title" => "Bier")
    photo("01eeeeeeeeeeeeeeeeeeeeee01", "title" => "Bier")
    index = JSON.parse(build["photos.json"])
    assert_equal 2, index.values.uniq.size
  end

  def test_the_own_page_before_it_is_built_is_the_same_as_a_built_one
    photo("01dddddddddddddddddddddd01", "made_by" => [ANNA])
    files = build
    own = files["404.html"][%r{<template data-own-page>(.*)</template>}m, 1]
    built = files["~/anna/index.html"]
    assert own, "the 404 page carries the own page"
    %w[title-actions title-row subtitle].each { |c| assert_includes own, %(class="#{c}") }
    assert_includes own, 'id="person"'
    assert_includes own, '<ul class="rows">'
    assert_equal built[%r{<div class="page-title">.*?<div id="person"[^>]*>}m].gsub(/>[^<]*</, "><").gsub(/data-(handle|name|count)="[^"]*"/, ""),
                 own[%r{<div class="page-title">.*?<div id="person"[^>]*>}m].gsub(/>[^<]*</, "><").gsub(/data-(handle|name|count)="[^"]*"/, ""), "same markup apart from the person"
  end

  def test_the_page_for_missing_addresses_looks_for_a_renamed_picture
    files = build
    assert_includes files["404.html"], 'data-files="https://files.example.de" data-api="/api"'
    refute files.key?("~/index.html")
    refute files.key?("mein/index.html")
    assert_includes files["404.html"], "data-missing"
    assert_match(%r{<script type="module" src="/assets/moved\.js\?v=\d+"></script>}, files["404.html"])
  end

  def test_the_site_lists_where_each_picture_page_is_for_the_page_of_a_person
    photo("01dddddddddddddddddddddd01")
    index = JSON.parse(build["photos.json"])
    assert_match %r{\A/album/lichterfest-2026/bild-01[^/]*/\z}, index["01dddddddddddddddddddddd01"]
  end

  def test_a_picture_is_credited_to_its_owner_when_uploaded_and_nobody_else_is_named
    photo("01dddddddddddddddddddddd01", "owner" => ANNA)
    pages = build.select { |k, _| k.start_with?("album/lichterfest-2026/bild-") }.values
    assert(pages.any? { |p| p.include?(%q(href="/~/anna/")) })
  end

  def test_an_owner_that_is_a_person_lent_the_original_and_is_no_maker
    write("entities", CARL, "type" => "person", "name" => "Carl Leihgeber")
    write("accounts", BERT, "type" => "account", "name" => "Bert Ohne", "handle" => "bert", "person" => CARL)
    photo("01dddddddddddddddddddddd01", "owner" => CARL)
    pages = build.select { |k, _| k.start_with?("album/lichterfest-2026/bild-") }.values
    refute(pages.any? { |p| p.include?("Carl Leihgeber") || p.include?("/~/bert/") })
  end

  def test_the_maker_of_a_picture_comes_before_its_owner
    photo("01dddddddddddddddddddddd01", "owner" => ANNA, "made_by" => ["Otto Kiehn"])
    pages = build.select { |k, _| k.start_with?("album/lichterfest-2026/bild-") }.values
    assert(pages.any? { |p| p.include?("Otto Kiehn") })
    refute(pages.any? { |p| p.include?("/anna/") })
  end
  def test_favicon_has_the_colour_of_the_environment
    photo("01dddddddddddddddddddddd01")
    { nil => "photos-local.svg", "dev" => "photos-dev.svg", "production" => "photos.svg" }.each do |environment, icon|
      config = Photos::Config.new("DATABASE_FILE" => database, "FILES_BASE_URL" => "https://f.example.de", **{ "ENVIRONMENT" => environment }.compact)
      config.instance_variable_set(:@out_dir, @out)
      capture_io { Photos::Builder.new(config).call }
      assert_match %r{<link rel="icon" type="image/svg\+xml" href="/assets/shared/icons/#{Regexp.escape(icon)}\?v=\d+">}, File.read(File.join(@out, "index.html"))
    end
    %w[photos photos-local photos-dev photos-test].flat_map { |i| ["#{i}.svg", "#{i}.png"] }.each { |f| assert File.exist?(File.join(Photos::ROOT, "assets", "shared", "icons", f)), f }
  end

  def test_every_page_hides_the_pictures_this_browser_took_out
    photo("01dddddddddddddddddddddd01")
    config = Photos::Config.new("DATABASE_FILE" => database, "FILES_BASE_URL" => "https://f.example.de")
    config.instance_variable_set(:@out_dir, @out)
    capture_io { Photos::Builder.new(config).call }
    pages = Dir.glob(File.join(@out, "**", "*.html"))
    refute_empty pages
    pages.each do |page|
      html = File.read(page)
      assert_match %r{<script src="/assets/gone\.js\?v=\d+"></script>\n</body>}, html, page
      assert_match %r{<script type="module" src="/assets/removals\.js\?v=\d+"></script>}, html, page
    end
    %w[gone.js removals.js].each { |f| assert File.exist?(File.join(Photos::ROOT, "assets", f)), f }
  end
  def test_page_views_are_counted_except_on_the_pages_behind_a_link
    photo("01dddddddddddddddddddddd01")
    files = build("WEB_ANALYTICS_TOKEN" => "0123456789abcdef0123456789abcdef")
    assert_includes files["index.html"], %(data-cf-beacon='{"token": "0123456789abcdef0123456789abcdef"}')
    refute_includes files["hochladen/index.html"], "cloudflareinsights", "the upload page has its secret in the address"
    refute_includes files["foto/index.html"], "cloudflareinsights"
    refute_includes build["index.html"], "cloudflareinsights"
  end
end
