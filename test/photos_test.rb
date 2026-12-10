require "minitest/autorun"
require "tmpdir"
require "yaml"
require_relative "../lib/photos"

class PhotosTest < Minitest::Test
  FOLDER = "01aaaaaaaaaaaaaaaaaaaaaaaa"
  ANNA   = "01bbbbbbbbbbbbbbbbbbbbbbbb"
  BERT   = "01cccccccccccccccccccccc"

  def setup
    @dir = Dir.mktmpdir
    @out = Dir.mktmpdir
    write("folders", FOLDER, "type" => "folder:collection", "of" => "object", "name" => "Lichterfest 2026")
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
                           "files" => [{ "role" => "main", "path" => "files/#{id[-2..]}/original.jpg" }] }.merge(license ? { "license" => license } : {}).merge(fields))
  end

  def build
    env = { "CONTENTS_DIR" => @dir, "FILES_BASE_URL" => "https://files.example.de", "BASE_URL" => "https://f.example.de", "NOINDEX" => nil }
    config = Photos::Config.new(env)
    config.instance_variable_set(:@out_dir, @out)
    capture_io { Photos::Builder.new(config).call }
    Dir[File.join(@out, "**", "*")].select { |f| File.file?(f) }.to_h { |f| [f.delete_prefix("#{@out}/"), File.read(f)] }
  end

  def test_only_pictures_with_a_license_are_shown
    photo("01dddddddddddddddddddddd01")
    photo("01dddddddddddddddddddddd02", license: nil)
    files = build
    assert_includes files["index.html"], "1 Foto"
    assert_equal 1, files.keys.count { |k| k.start_with?("lichterfest-2026/") && k != "lichterfest-2026/index.html" }
    refute files.values.join.include?("files/02/original.jpg")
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

  def test_pictures_without_an_album_go_to_other_photos
    write("objects", "01dddddddddddddddddddddd03", "type" => "object:image", "title" => "Ohne Ordner", "license" => "cc0",
                                                  "files" => [{ "role" => "main", "path" => "files/03/original.jpg" }])
    assert_includes build["index.html"], "Weitere Fotos"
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
end
