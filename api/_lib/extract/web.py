"""Web pages (with an SSRF guard) and YouTube transcripts."""
import ipaddress
import os
import re
import socket
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

from ..http import ApiError
from .common import require_text, result, segments_from_sections

MAX_BYTES = 3_000_000
SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "aside", "form", "iframe", "button", "template"}
BLOCK = {"p", "div", "li", "br", "tr", "section", "article", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6"}


def _public(host):
    if os.environ.get("ZENKRAFT_ALLOW_PRIVATE_FETCH") == "1":  # tests only
        return True
    try:
        return all(ipaddress.ip_address(i[4][0]).is_global for i in socket.getaddrinfo(host, None))
    except Exception:
        return False


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def safe_fetch(url, accept="text/html,application/pdf,text/plain"):
    """GET with: http(s) only, every hop checked against private/local addresses, size cap, manual redirects."""
    opener = urllib.request.build_opener(_NoRedirect)
    for _ in range(4):
        u = urllib.parse.urlparse(url)
        if u.scheme not in ("http", "https") or not u.hostname:
            raise ApiError("fetch_blocked", "Only http(s) web addresses can be read.", 400, recovery="Check the link, or paste the page text instead.")
        if not _public(u.hostname):
            raise ApiError("fetch_blocked", "That address points to a private or local network and cannot be read.", 400, recovery="Use a public link, or paste the text.")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; ZenkraftReader/1.0)", "Accept": accept})
            with opener.open(req, timeout=10) as r:
                ctype = r.headers.get("Content-Type", "")
                return r.read(MAX_BYTES + 1)[:MAX_BYTES], ctype, url
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 303, 307, 308) and e.headers.get("Location"):
                url = urllib.parse.urljoin(url, e.headers["Location"]); continue
            if e.code in (401, 403, 429):
                raise ApiError("fetch_failed", f"The site refused automated access ({e.code}).", 422, recovery="Open the page yourself, copy the article text, and paste it into notes.")
            raise ApiError("fetch_failed", f"The page could not be loaded (HTTP {e.code}).", 422, recovery="Check the link, or paste the text instead.")
        except Exception:
            raise ApiError("fetch_failed", "The page could not be reached.", 422, retryable=True, recovery="Check the link and try again, or paste the text instead.")
    raise ApiError("fetch_failed", "Too many redirects.", 422, recovery="Paste the text instead.")


class _Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip, self.cur, self.sections, self.title, self._in_title, self.og, self.in_main = 0, [], [], "", False, "", 0
        self.heading, self.sec_text, self.main_sections = "Introduction", [], []
        self._h = None

    def _flush_par(self):
        t = re.sub(r"\s+", " ", "".join(self.cur)).strip()
        self.cur = []
        if len(t) > 1:
            self.sec_text.append(t)

    def _flush_sec(self):
        self._flush_par()
        if self.sec_text:
            self.sections.append((self.heading, "\n\n".join(self.sec_text)))
        self.sec_text = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title": self._in_title = True
        if tag == "meta" and a.get("property") == "og:title": self.og = a.get("content", "")
        if tag in SKIP: self.skip += 1
        if self.skip: return
        if tag in ("h1", "h2", "h3"):
            self._flush_sec(); self._h = []
        elif tag in BLOCK:
            self._flush_par()

    def handle_endtag(self, tag):
        if tag == "title": self._in_title = False
        if tag in SKIP and self.skip: self.skip -= 1; return
        if self.skip: return
        if tag in ("h1", "h2", "h3") and self._h is not None:
            self.heading = re.sub(r"\s+", " ", "".join(self._h)).strip()[:90] or self.heading; self._h = None
        elif tag in BLOCK:
            self._flush_par()

    def handle_data(self, d):
        if self._in_title: self.title += d
        if self.skip: return
        (self._h if self._h is not None else self.cur).append(d)


def html_to_sections(raw):
    for enc in ("utf-8", "latin-1"):
        try:
            html = raw.decode(enc); break
        except Exception:
            continue
    m = re.search(r"<(article|main)\b.*?</\1>", html, re.S | re.I)  # prefer the article body when there is one
    p = _Page()
    p.feed(m.group(0) if m and len(m.group(0)) > 1500 else html)
    p._flush_sec()
    title = (p.og or p.title or "").strip()
    return re.sub(r"\s+", " ", title), p.sections


def url_page(url):
    from .documents import pdf
    raw, ctype, final = safe_fetch(url)
    if "pdf" in ctype.lower() or raw[:4] == b"%PDF":
        r = pdf(raw, urllib.parse.urlparse(final).path.rsplit("/", 1)[-1] or "document.pdf")
        r["kind"], r["source"] = "url", final
        return r
    if not any(t in ctype.lower() for t in ("html", "text/plain", "xml")):
        raise ApiError("unsupported_type", f"That link is a {ctype or 'file'} rather than a web page.", 415, recovery="Download the file and upload it directly.")
    title, secs = html_to_sections(raw) if "html" in ctype.lower() or raw[:100].lower().lstrip().startswith((b"<!doctype", b"<html")) else ("", [("Text", raw.decode("utf-8", "ignore"))])
    sections = [(h, t, {"section": h}) for h, t in secs if len(t) > 40]
    segs = segments_from_sections(sections)
    require_text(segs, "that page", "The page may need JavaScript or a login. Open it, copy the text, and paste it into notes.")
    if sum(len(s["text"]) for s in segs) < 400:
        raise ApiError("no_text_found", "Very little text could be read from that page.", 422, recovery="The page may need JavaScript or a login. Copy the text and paste it into notes.")
    return result(title or urllib.parse.urlparse(final).netloc, "url", segs, [], source=final)


YT_RE = re.compile(r"(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/))([A-Za-z0-9_-]{11})")


def youtube(url):
    m = YT_RE.search(url)
    if not m:
        raise ApiError("bad_link", "That doesn't look like a YouTube video link.", 400, recovery="Paste the full video address.")
    vid = m.group(1)
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        snippets = YouTubeTranscriptApi().fetch(vid, languages=["en", "en-US", "en-GB"]).to_raw_data()
    except Exception as e:
        name = type(e).__name__
        if "Disabled" in name or "NotFound" in name:
            msg = "This video has no available transcript (captions are disabled or missing)."
        elif "Block" in name or "IpBlocked" in name or "RequestBlocked" in name:
            msg = "YouTube is blocking transcript requests from the server right now."
        elif "Unavailable" in name or "Private" in name:
            msg = "This video is unavailable or private."
        else:
            msg = "The transcript could not be retrieved."
        raise ApiError("transcript_unavailable", msg, 422, retryable="Block" in name,
                       recovery="Open the video, use '…' > 'Show transcript', copy it, and paste it into notes. Or upload the audio file.",
                       extra={"videoId": vid})
    sections, cur, start, buf = [], [], 0.0, ""
    def stamp(sec):
        sec = int(sec); return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"
    last_end = 0
    for sn in snippets:
        if not buf: start = sn["start"]
        buf += " " + sn["text"].replace("\n", " ")
        last_end = sn["start"] + sn.get("duration", 0)
        if last_end - start >= 45:
            sections.append((f"{stamp(start)}–{stamp(last_end)}", buf.strip(), {"start": int(start), "end": int(last_end)})); buf = ""
    if buf.strip():
        sections.append((f"{stamp(start)}–{stamp(last_end)}", buf.strip(), {"start": int(start), "end": int(last_end)}))
    title = f"YouTube video {vid}"
    try:  # best-effort title; failure does not matter
        o = urllib.request.urlopen("https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(f"https://www.youtube.com/watch?v={vid}"), timeout=6).read()
        title = __import__("json").loads(o).get("title", title)
    except Exception:
        pass
    segs = segments_from_sections(sections)
    require_text(segs, "this transcript", "Paste the transcript into notes.")
    return result(title, "youtube", segs, ["Auto-generated captions can contain mistakes, especially in technical terms."], source=f"https://www.youtube.com/watch?v={vid}", videoId=vid)
