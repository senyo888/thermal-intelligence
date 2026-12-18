#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Check internal links and structured data for the published website."""
import json
import re
import sys
import unittest
from pathlib import Path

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
