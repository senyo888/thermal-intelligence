#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Check internal links and structured data for the published website."""
import json
import re
import sys
import unittest
from pathlib import Path

import mistune

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_site import Links, SITE, guide_metadata, public_file, render_guides, validate_links


class SiteMetadataTests(unittest.TestCase):
    def metadata(self, html):
        blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
        self.assertEqual(len(blocks), 1)
        return json.loads(blocks[0])

    def test_guides_reference_homepage_entities_and_their_own_canonical(self):
        home = self.metadata(public_file("site/index.html").read_text())
        entities = {item["@type"]: item for item in home["@graph"]}
        site = entities["WebSite"]
        self.assertEqual(site["url"], SITE)
        self.assertEqual(site["about"]["@id"], entities["SoftwareSourceCode"]["@id"])
        for route, html in render_guides().items():
            with self.subTest(route=route):
                page = self.metadata(html)
                self.assertEqual(page["@type"], "WebPage")
                self.assertEqual(page["url"], SITE + route)
                self.assertIn(f'<link rel="canonical" href="{page["url"]}">', html)
                self.assertEqual(page["isPartOf"]["@id"], site["@id"])
                self.assertEqual(page["about"], site["about"])

    def test_guide_title_cannot_close_the_data_block(self):
        title = 'Room "A" & B </ScRiPt><p>example</p>'
        block = guide_metadata(title, "Test", SITE + "install/")
        self.assertNotIn("<", block)
        self.assertEqual(json.loads(block)["name"], title)


class SiteLinkTests(unittest.TestCase):
    def check_link(self, url):
        home = Links()
        home.feed('<main id="main"></main>')
        guide = Links()
        guide.feed('<h1 id="install">Installation</h1>')
        guide.urls.add(url)
        validate_links({SITE: home, SITE + "install/": guide}, ["styles.css", "index.html"])

    def test_install_paths_work_before_the_next_tag_exists(self):
        releases = "https://github.com/senyo888/thermal-intelligence/releases/"
        version = json.loads(public_file("package.json").read_text())["version"].split("-")[0]
        pages = {"homepage": public_file("site/index.html").read_text(), "install": render_guides()["install/"]}
        for source in ("README.md", "SECURITY.md", "docs/marketplace.md", "docs/hacs.md", "docs/migration.md",
                       "docs/wiki/Home.md", "docs/wiki/Installing-with-Marketplace.md",
                       "docs/wiki/HACS-custom-repository.md"):
            pages[source] = mistune.html(public_file(source).read_text())
        for name, html in pages.items():
            with self.subTest(page=name):
                links = Links()
                links.feed(html)
                self.assertIn(releases + "latest", links.urls)
                unpublished = (releases + "tag/v" + version, releases + "download/v" + version + "/")
                self.assertFalse([url for url in links.urls if url.startswith(unpublished)])

    def test_release_notes_resolve_in_the_reviewed_revision(self):
        version = json.loads(public_file("package.json").read_text())["version"].split("-")[0]
        note = f"v{version}.md"
        for source in ("README.md", "ARCHITECTURE.md", "CHANGELOG.md", "docs/compatibility.md",
                       "docs/card-configuration.md", "docs/marketplace.md", "docs/migration.md"):
            with self.subTest(guide=source):
                links = Links()
                links.feed(mistune.html(public_file(source).read_text()))
                targets = {url.partition("#")[0] for url in links.urls if url.partition("#")[0].endswith(note)}
                if targets or source == "README.md":
                    expected = note if source.startswith("docs/") else "docs/" + note
                    self.assertEqual(targets, {expected})
                    self.assertTrue(public_file(str(Path(source).parent / expected)).is_file())

    def test_inventory_files_do_not_require_a_future_tag(self):
        links = Links()
        links.feed(mistune.html(public_file("docs/dependencies.md").read_text()))
        for path in ("package-lock.json", "tests/fixtures/icons.js", "scripts/build-fixture-icons.mjs",
                     "tests/fixtures/ICONS-LICENSE.txt", "tests/fixtures/APACHE-2.0.txt"):
            with self.subTest(target=path):
                self.assertIn("../" + path, links.urls)
                self.assertTrue(public_file(path).is_file())

    def test_queries_preserve_destination_checks(self):
        self.check_link("../styles.css?v=1")
        with self.assertRaisesRegex(SystemExit, "missing site destination"):
            self.check_link("../missing.css?v=1")

    def test_homepage_fragments_with_either_address(self):
        for home in ["../", "../index.html"]:
            with self.subTest(home=home):
                self.check_link(home + "?v=1#main")
                with self.assertRaisesRegex(SystemExit, "missing site anchor"):
                    self.check_link(home + "?v=1#missing-section")

    def test_guide_index_uses_its_own_headings(self):
        self.check_link("index.html#install")
        with self.assertRaisesRegex(SystemExit, "missing site anchor"):
            self.check_link("index.html#main")


if __name__ == "__main__":
    unittest.main()
