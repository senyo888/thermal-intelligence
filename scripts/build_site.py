#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Build the static website from an explicit list of public files."""
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path
from string import Template
from typing import NamedTuple
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree
import json
import re
import shutil

import mistune

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "_site"

SITE = "https://senyo888.github.io/thermal-intelligence/"
WIKI = "https://github.com/senyo888/thermal-intelligence/wiki/"


class Guide(NamedTuple):
    slug: str
    label: str
    title: str
    description: str


# Only these reviewed Wiki sources are published on the website.
GUIDES = {
    "install/": Guide(
        "Installing-with-Marketplace", "Installation",
        "Install Thermal Intelligence in Home Assistant Marketplace",
        "Install or update the Thermal Intelligence thermostat card, check its dashboard resource and find the HACS guide for older Home Assistant versions.",
    ),
    "first-room/": Guide(
        "Configuration", "First room",
        "Home Assistant thermostat setup, TRV position and room trends",
        "Set up your first thermostat in the editor or YAML. Add valve position and a room temperature trend, then compare both readings on the dial.",
    ),
    "honeywell-lyric/": Guide(
        "Honeywell-Lyric", "Honeywell Lyric",
        "Honeywell Lyric dual targets in Home Assistant",
        "See why Lyric can show two read-only targets in Heat or Cool and when you can adjust both limits in Heat & cool with Thermal Intelligence.",
    ),
    "versatile-thermostat/": Guide(
        "Versatile-Thermostat", "Versatile Thermostat",
        "Versatile Thermostat – VT 13 Auto Start/Stop and VT 12 Follow",
        "Check switch settings after migration, open the VT 13 Auto Start/Stop controls in Home Assistant and read the VT 12 Follow switch on your dashboard.",
    ),
}


class GuideRenderer(mistune.HTMLRenderer):
    def __init__(self):
        super().__init__(escape=False)
        self.heading_ids = set()

    def heading(self, text, level, **attrs):
        plain = unescape(re.sub(r"<[^>]+>", "", text)).lower()
        base = re.sub(r"[^\w -]", "", plain).replace(" ", "-")
        identifier = base
        suffix = 0
        while identifier in self.heading_ids:
            suffix += 1
            identifier = f"{base}-{suffix}"
        self.heading_ids.add(identifier)
        return super().heading(text, level, id=identifier)

    def link(self, text, url, title=None):
        page, marker, fragment = url.partition("#")
        for route, guide in GUIDES.items():
            if page == WIKI + guide.slug:
                url = "../" + route + marker + fragment
                break
        return super().link(text, url, title)


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()
        self.urls = set()
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        if tag == "meta":
            meta = dict(attrs)
            if meta.get("property") == "og:image" and meta.get("content"):
                self.urls.add(meta["content"])
        for key, value in attrs:
            if key == "id" and value:
                if value in self.ids:
                    raise SystemExit(f"Duplicate HTML id: {value}")
                self.ids.add(value)
            if key not in {"src", "href"} or not value:
                continue
            self.urls.add(value)
            target = urlsplit(value)
            if not target.scheme and not target.netloc and target.path:
                self.paths.add(target.path)


def public_file(name):
    path = ROOT / name
    if not path.is_file() or path.resolve() != path:
        raise SystemExit(f"Missing or unsafe website source: {name}")
    return path


def guide_metadata(title, description, canonical):
    data = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "url": canonical,
        "name": title,
        "description": description,
        "isPartOf": {"@id": SITE + "#website"},
        "about": {"@id": SITE + "#software"},
    }
    # Prevent a guide title containing </script> from terminating the data block.
    return json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")


def guide_navigation(current):
    links = []
    for route, guide in GUIDES.items():
        active = ' aria-current="page"' if route == current else ""
        links.append(f'<a href="../{escape(route)}"{active}>{escape(guide.label)}</a>')
    return "".join(links)


def render_guides():
    template = Template(public_file("site/guide.html").read_text())
    pages = {}
    for route, guide in GUIDES.items():
        markdown = mistune.create_markdown(renderer=GuideRenderer(), plugins=["table"])
        source = public_file(f"docs/wiki/{guide.slug}.md").read_text()
        heading = source.splitlines()[0]
        if not heading.startswith("# "):
            raise SystemExit(f"Expected a guide title in {guide.slug}.md")
        pages[route] = template.substitute(
            title=escape(guide.title), description=escape(guide.description), canonical=SITE + route,
            structured_data=guide_metadata(guide.title, guide.description, SITE + route),
            navigation=guide_navigation(route),
            article=markdown(source),
        )
    return pages


def validate_links(pages, files):
    page_targets = pages.copy()
    for origin, page in pages.items():
        page_targets[origin + "index.html"] = page
    destinations = set(page_targets) | {SITE + name for name in files}
    for origin, page in pages.items():
        for url in page.urls:
            parts = urlsplit(urljoin(origin, url))
            target = parts._replace(query="", fragment="").geturl()
            if target.startswith(SITE) and target not in destinations:
                raise SystemExit(f"{origin}: missing site destination {url}")
            if parts.fragment and target in page_targets and unquote(parts.fragment) not in page_targets[target].ids:
                raise SystemExit(f"{origin}: missing site anchor {url}")


def main():
    parser = Links()
    parser.feed(public_file("site/index.html").read_text())
    guides = render_guides()
    if not guides.keys() <= parser.paths:
        raise SystemExit("Each published guide needs a link from the homepage.")
    sitemap = ElementTree.parse(public_file("site/sitemap.xml"))
    locations = {loc.text for loc in sitemap.findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")}
    if locations != {SITE, *(SITE + route for route in guides)}:
        raise SystemExit("Sitemap URLs must match the published pages.")
    files = {f"site/{name}": name for name in ("index.html", "styles.css", "robots.txt", "sitemap.xml")}
    known_paths = set(files.values()) | set(guides) | {route + "index.html" for route in guides}
    for name in parser.paths:
        if name in known_paths:
            continue
        path = Path(name)
        if path.parent != Path("assets/presentation") or path.suffix != ".png":
            raise SystemExit(f"Unexpected website path: {name}")
        files[name] = name
    pages = {SITE: parser}
    for route, html in guides.items():
        guide = Links()
        guide.feed(html)
        pages[SITE + route] = guide
    validate_links(pages, files.values())
    for name in files:
        public_file(name)
    if OUTPUT.is_symlink() or OUTPUT.exists():
        raise SystemExit("_site already exists; choose a clean build directory before rebuilding.")
    OUTPUT.mkdir()
    for source, destination in files.items():
        target = OUTPUT / destination
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / source, target)
    for route, html in guides.items():
        directory = OUTPUT / route
        directory.mkdir()
        (directory / "index.html").write_text(html)
    print(f"Built website: {len(files) + len(guides)} public files. No runtime package or working records included.")


if __name__ == "__main__":
    main()
