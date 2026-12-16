require "minitest/autorun"
require "tmpdir"
require "yaml"
require_relative "../lib/photos"

class PhotosTest < Minitest::Test
  FOLDER = "01aaaaaaaaaaaaaaaaaaaaaaaa"
  ANNA   = "01bbbbbbbbbbbbbbbbbbbbbbbb"
  BERT   = "01cccccccccccccccccccccc"
  COLLECTION = "01ffffffffffffffffffffffff"
  PERSONAL   = "01hhhhhhhhhhhhhhhhhhhhhhhh"

  def setup
    @dir = Dir.mktmpdir
    @out = Dir.mktmpdir
    write("folders", FOLDER, "type" => "folder:album", "of" => "object", "name" => "Lichterfest 2026")
    write("entities", ANNA, "type" => "person", "name" => "Anna Beispiel", "handle" => "anna", "profile" => true)
    write("entities", BERT, "type" => "person", "name" => "Bert Ohne", "handle" => "bert")
  end

  def teardown
    FileUtils.rm_rf([@dir, @out])
  end

  def write(dir, id, record)
    path = File.join(@dir, dir, id[-2], id[-1], "#{id}.yaml")
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, YAML.dump({ "id" => id }.merge(record)))
  end

  def photo(id, license: "cc_by", **fields)
    write("objects", id, { "type" => "object:image", "title" => "Bild #{id[-2..]}", "parent" => FOLDER,
                           "files" => [{ "role" => "main", "path" => "files/#{id[-2..]}/original.jpg" }] }.merge(license ? { "license" => license } : {}).merge(fields.transform_keys(&:to_s)))
  end

  def build
    env = { "CONTENTS_DIR" => @dir, "FILES_BASE_URL" => "https://files.example.de", "BASE_URL" => "https://f.example.de", "NOINDEX" => nil }
    config = Photos::Config.new(env)
    config.instance_variable_set(:@out_dir, @out)
    capture_io { Photos::Builder.new(config).call }
    Dir[File.join(@out, "**", "*")].select { |f| File.file?(f) }.to_h { |f| [f.delete_prefix("#{@out}/"), File.read(f)] }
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
    assert build.key?("zweiter/index.html")
  end

  def test_album_and_photo_pages
    photo("01dddddddddddddddddddddd01", "caption" => "Die Lichter", "date" => "2026-11-28", "tags" => %w[fest _intern])
    files = build
    assert_includes files["index.html"], 'href="/lichterfest-2026/"'
    assert_includes files["lichterfest-2026/index.html"], "Lichterfest 2026"
    page = files.find { |k, _| k.start_with?("lichterfest-2026/bild-01") }&.last
    assert page, "no page for the photo"
    assert_includes page, "Die Lichter"
    assert_includes page, "28. November 2026"
    assert_includes page, "CC BY 4.0"
    assert_includes page, "https://files.example.de/files/01/original.jpg"
    assert_includes page, "fest"
    refute_includes page, "_intern"
  end

  def test_the_maker_links_to_a_profile_only_when_the_person_has_one
    photo("01dddddddddddddddddddddd01", "origin" => { "by" => [ANNA] })
    photo("01dddddddddddddddddddddd02", "origin" => { "by" => [BERT] })
    files = build
    pages = files.select { |k, _| k.start_with?("lichterfest-2026/bild-") }.values
    assert_equal 1, pages.count { |p| p.include?('href="https://ich.schnackenburg.de/anna/"') }
    assert pages.any? { |p| p.include?("Bert Ohne") && !p.include?("/bert/") }
  end

  def test_credit_line_is_shown_without_a_maker
    photo("01dddddddddddddddddddddd01", "credit" => "© Foto: Jemand")
    assert(build.values.any? { |t| t.include?("© Foto: Jemand") })
  end

  def test_pictures_outside_of_albums_are_not_shown
    write("objects", "01dddddddddddddddddddddd03", "type" => "object:image", "title" => "Ohne Ordner", "license" => "cc0",
                                                  "files" => [{ "role" => "main", "path" => "files/03/original.jpg" }])
    refute_includes build["index.html"], "Ohne Ordner"
    assert_includes build["index.html"], "Noch keine Fotos"
  end

  def test_test_deployments_are_not_for_search_engines
    photo("01dddddddddddddddddddddd01")
    env = { "CONTENTS_DIR" => @dir, "FILES_BASE_URL" => "https://f.example.de", "NOINDEX" => "1" }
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
    assert_match(%r{<script defer src="/assets/account\.js\?v=\d+"></script>}, index)
  end

  def test_the_address_of_the_sign_in_service_can_be_set
    config = Photos::Config.new({ "CONTENTS_DIR" => @dir, "FILES_BASE_URL" => "https://f.example.de", "ID_BASE_URL" => "https://id.dev.example.de/" })
    assert_equal "https://id.dev.example.de", config.id_base_url
  end

  def test_my_photos_page_is_there_for_the_script_and_not_for_search_engines
    files = build
    page = files["mein/index.html"]
    assert_includes page, '<div id="mine" data-id="https://id.schnackenburg.de" data-files="https://files.example.de" data-api="/api"></div>'
    assert_includes page, 'name="robots" content="noindex, nofollow"'
    refute_includes files["sitemap.xml"], "/mein/"
  end

  def test_upload_page_is_there_for_the_link_and_not_for_search_engines
    files = build
    page = files["hochladen/index.html"]
    assert_includes page, '<div id="upload" data-id="https://id.schnackenburg.de" data-files="https://files.example.de" data-api="/api"></div>'
    assert_includes page, 'name="robots" content="noindex, nofollow"'
    refute_includes files["sitemap.xml"], "/hochladen/"
  end

  def test_the_pictures_of_an_album_lie_in_rows_by_their_proportions
    photo("01dddddddddddddddddddddd01", "files" => [{ "role" => "main", "path" => "files/01/original.jpg", "width" => 3000, "height" => 2000 }])
    photo("01dddddddddddddddddddddd02")
    page = build["lichterfest-2026/index.html"]
    assert_includes page, '<li style="--r: 1.5">'
    assert_equal 2, page.scan('<li style="--r:').size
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
  assert_equal "/lichterfest-2026/bierstand-mit-otto-dddd01/", index["01dddddddddddddddddddddd01"]
  assert files.key?("lichterfest-2026/bierstand-mit-otto-dddd01/index.html")
end

def test_a_picture_with_equal_title_and_equal_id_end_still_gets_its_own_address
  photo("01dddddddddddddddddddddd01", "title" => "Bier")
  photo("01eeeeeeeeeeeeeeeeeeeeee01", "title" => "Bier")
  index = JSON.parse(build["photos.json"])
  assert_equal 2, index.values.uniq.size
end

def test_the_page_for_missing_addresses_looks_for_a_renamed_picture
  files = build
  assert_includes files["404.html"], "data-missing"
  assert_match(%r{<script type="module" src="/assets/moved\.js\?v=\d+"></script>}, files["404.html"])
end

  def test_the_site_lists_where_each_picture_page_is_for_the_page_of_a_person
    photo("01dddddddddddddddddddddd01")
    index = JSON.parse(build["photos.json"])
    assert_match %r{\A/lichterfest-2026/bild-01[^/]*/\z}, index["01dddddddddddddddddddddd01"]
  end

  def test_a_picture_is_credited_to_its_owner_when_uploaded_and_nobody_else_is_named
    photo("01dddddddddddddddddddddd01", "owner" => ANNA, "tags" => ["_upload"])
    pages = build.select { |k, _| k.start_with?("lichterfest-2026/bild-") }.values
    assert(pages.any? { |p| p.include?('href="https://ich.schnackenburg.de/anna/"') })
  end

  def test_the_owner_of_a_picture_that_was_not_uploaded_is_no_maker
    photo("01dddddddddddddddddddddd01", "owner" => ANNA)
    pages = build.select { |k, _| k.start_with?("lichterfest-2026/bild-") }.values
    refute(pages.any? { |p| p.include?("/anna/") })
  end

  def test_the_credit_of_a_picture_comes_before_its_owner
    photo("01dddddddddddddddddddddd01", "owner" => ANNA, "tags" => ["_upload"], "credit" => "© Jemand")
    pages = build.select { |k, _| k.start_with?("lichterfest-2026/bild-") }.values
    assert(pages.any? { |p| p.include?("© Jemand") })
    refute(pages.any? { |p| p.include?("/anna/") })
  end
end
