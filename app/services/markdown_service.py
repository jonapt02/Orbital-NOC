import re

import bleach
import markdown

LOCAL_ASSET = re.compile(r"/api/assets/[a-f0-9]{32}\.(?:png|jpg|webp|svg)\Z")
ALLOWED_TAGS = set(bleach.sanitizer.ALLOWED_TAGS).union({
    "p", "pre", "code", "h1", "h2", "h3", "h4", "hr", "br",
    "table", "thead", "tbody", "tr", "th", "td", "del", "input", "img",
})
ALLOWED_ATTRIBUTES = {
    **bleach.sanitizer.ALLOWED_ATTRIBUTES,
    "input": ["type", "checked", "disabled"],
    "code": ["class"],
    "pre": ["class"],
    "img": ["alt", "title"],
    "th": ["align"],
    "td": ["align"],
}


def _allow_attribute(tag: str, name: str, value: str) -> bool:
    if tag == "img" and name == "src":
        return bool(LOCAL_ASSET.fullmatch(value))
    return name in ALLOWED_ATTRIBUTES.get(tag, [])


def render_markdown(content: str) -> str:
    html = markdown.markdown(content, extensions=["fenced_code", "tables", "sane_lists"])
    return bleach.clean(
        html,
        tags=ALLOWED_TAGS,
        attributes=_allow_attribute,
        protocols={"http", "https", "mailto"},
        strip=True,
    )
