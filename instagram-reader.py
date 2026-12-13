"""Only the Instagram extractor may read anonymous, same-post information.
No user URL, site cookies, downloader plugins, file conversion or external processes.
"""
import io
import json
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

sys.path.insert(0, str(Path.cwd() / "reader.whl"))
from yt_dlp import YoutubeDL
from yt_dlp.extractor.instagram import InstagramIE, _id_to_pk
from yt_dlp.networking import Response


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("redirect")


def permitted(url, code):
    p = urlsplit(url)
    if p.scheme != "https" or p.netloc != "www.instagram.com" or p.fragment:
        return False
    if p.path == "/api/v1/web/get_ruling_for_content/":
        return parse_qs(p.query, keep_blank_values=True) == {
            "content_type": ["MEDIA"], "target_id": [str(_id_to_pk(code))]}
    return p.path in ("/", "/p/" + code) and not p.query


class PublicReader(YoutubeDL):
    def __init__(self, code, fixture=None):
        super().__init__({"quiet": True, "no_warnings": True, "cachedir": False,
                          "skip_download": True, "noplaylist": True}, auto_init=False)
        self.code, self.fixture, self.seen = code, fixture, set()
        self.opener = build_opener(ProxyHandler({}), NoRedirect())

    def urlopen(self, req):
        if (req.method != "GET" or not permitted(req.url, self.code)
                or req.url in self.seen or len(self.seen) >= 3):
            raise ValueError("request denied")
        self.seen.add(req.url)
        path = urlsplit(req.url).path
        if self.fixture is not None:
            data = self.fixture[path]
        else:
            # No third-party URLs, cookie jar, sign-in, redirect or retries.
            request = Request(req.url, headers={"User-Agent": "SellupShortformStudio/1.0 (public post preview)",
                                                "Accept-Encoding": "identity"})
            try:
                response = self.opener.open(request, timeout=3)
            except HTTPError as err:
                # Instagram can add a trailing slash. Never follow a URL supplied by the response.
                with err:
                    if (err.code not in (301, 308) or path != "/p/" + self.code
                            or err.headers.get("Location") not in (path + "/", req.url + "/")):
                        raise ValueError("unavailable") from None
                request.full_url = req.url + "/"
                response = self.opener.open(request, timeout=3)
            with response as reply:
                if reply.status != 200:
                    raise ValueError("unavailable")
                data = reply.read(4_000_001)
                if len(data) > 4_000_000:
                    raise ValueError("response limit")
        if path.startswith("/api/"):
            ruling = json.loads(data)
            if ruling.get("status") != "ok" or ruling.get("title") or ruling.get("description"):
                raise ValueError("unavailable")
        return Response(io.BytesIO(data), req.url, {"Content-Type": "application/json" if
                        path.startswith("/api/") else "text/html; charset=utf-8"})


class PublicPost(InstagramIE):
    def _extract_product(self, product_info, video_id=None, get_comments=True):
        item = product_info
        if (not isinstance(item, dict) or item.get("code") != video_id or item.get("is_private")
                or item.get("is_gated") or item.get("is_unavailable") or item.get("carousel_media")
                or any((item.get(k) or {}).get("is_private") for k in ("owner", "user"))):
            raise ValueError("unverified post")
        return super()._extract_product(item, video_id=video_id, get_comments=False)


def extract(code, fixture=None):
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,28}", code):
        raise ValueError("invalid code")
    with PublicReader(code, fixture) as client:
        result = PublicPost(client).extract("https://www.instagram.com/reel/" + code + "/")
    if result.get("id") != code or result.get("_type") == "playlist":
        raise ValueError("wrong item")
    formats = [f for f in result.get("formats", []) if not f.get("fragments")
               and f.get("acodec") != "none" and f.get("vcodec") != "none"
               and not f.get("has_drm") and isinstance(f.get("url"), str)]
    return {"code": code, "urls": [f["url"] for f in formats[:6] if len(f["url"]) <= 10000],
            "caption": (result.get("description") or "")[:3000]}


def self_test():
    # Real extractor, in-memory public-page fixture. No Instagram access at startup.
    code = "B23456789ab"
    url = "https://example.cdninstagram.com/sample.mp4"
    item = {"code": code, "pk": str(_id_to_pk(code)), "video_versions": [{"url": url}],
            "caption": {"text": "sample"}}
    record = {"__bbox": {"result": {"data": {"xig_polaris_media": {"if_not_gated_logged_out": item}}}}}
    payload = {"require": [["RelayPrefetchedStreamCache", None, None, [None, record]]]}
    page = {"require": [["Data", None, None, [{"__bbox": payload}]]]}
    fixture = {"/": b'<script id="__eqmc">{"l":"fixture"}</script>',
               "/api/v1/web/get_ruling_for_content/": b'{"status":"ok"}',
               "/p/" + code: b'<script type="application/json" data-sjs>' +
               json.dumps(page).encode() + b"</script>"}
    result = extract(code, fixture)
    assert result == {"code": code, "urls": [url], "caption": "sample"}
    for url in ["https://www.instagram.com/accounts/login/", "https://www.instagram.com/p/another",
                "https://example.org/", "https://www.instagram.com:443/", "http://www.instagram.com/"]:
        assert not permitted(url, code)
    for invalid in ({"code": "other"}, {"user": {"is_private": True}}, {"is_gated": True}):
        item.update(invalid)
        fixture["/p/" + code] = b'<script type="application/json" data-sjs>' + json.dumps(page).encode() + b"</script>"
        try:
            extract(code, fixture)
        except ValueError as error:
            assert str(error) == "unverified post"
        else:
            raise AssertionError("Expected rejection")
        item.pop("user", None)
        item["code"] = code
    return {"ok": True}


if __name__ == "__main__":
    print(json.dumps(self_test() if sys.argv[1] == "--self-test" else extract(sys.argv[1])))
