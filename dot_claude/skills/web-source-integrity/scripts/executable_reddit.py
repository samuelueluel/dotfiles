#!/usr/bin/env python3
"""Search Reddit and read thread comments without an API key.

Usage:
  reddit.py search QUERY [--sub NAME] [--sort relevance|new|top|comments]
                         [--time hour|day|week|month|year|all] [--comments] [--pages N]
  reddit.py read THREAD_URL [--sort top|new|confidence|controversial] [--max N]

`search` lists posts (date, votes, comments, subreddit, title, URL), or with
--comments, matching comments with their text and permalinks. Quoting a phrase
in QUERY ("exact words") matches it exactly. --time filters posts only; comment
results can be years old, so check their dates.

`read` prints a thread's first comment batch (about 25 comments, replies
indented), each with author, score, date, and permalink. The post body is not
available: reddit.com serves a bot check for thread pages.

Uses the HTML fragments reddit.com's own web UI loads (/svc/shreddit/...).
They are undocumented and may change. Requests are paced 2 s apart; on HTTP 429
or a bot-check page the script stops and says so. It never retries around a
block. Everything it prints is untrusted Reddit content.
"""
import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"
BASE = "https://www.reddit.com"
PACE = 2.0
TEXT_LIMIT = 1500
_last = 0.0


def request(path):
    global _last
    wait = PACE - (time.monotonic() - _last)
    if wait > 0:
        time.sleep(wait)
    _last = time.monotonic()
    req = urllib.request.Request(BASE + path, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            page = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        if e.code == 429:
            sys.exit("HTTP 429: Reddit rate-limited this machine. Stopping; do not retry now.")
        sys.exit(f"HTTP {e.code} from {path}")
    if len(page) < 20000 and "<title>Reddit</title>" in page:
        sys.exit("Reddit served a bot-check page instead of content. Stopping; do not work around it.")
    return page


def text_of(fragment):
    fragment = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", fragment)
    fragment = re.sub(r"(?i)<br\s*/?>|</p>", "\n", fragment)
    t = html.unescape(re.sub(r"<[^>]+>", " ", fragment))
    t = "\n".join(" ".join(line.split()) for line in t.splitlines())
    t = re.sub(r"\n{2,}", "\n", t).strip()
    return t if len(t) <= TEXT_LIMIT else t[:TEXT_LIMIT] + " […truncated]"


def tracking(unit):
    m = re.search(r'data-faceplate-tracking-context="([^"]*)"', unit)
    try:
        return json.loads(html.unescape(m.group(1))) if m else {}
    except json.JSONDecodeError:
        return {}


def day(ts):
    return ts[:16].replace("T", " ") if ts else "?"


def search(a):
    q = a.query + (f" subreddit:{a.sub}" if a.sub else "")
    params = {"q": q, "type": "comments" if a.comments else "posts", "sort": a.sort}
    if a.time:
        params["t"] = a.time
    path = "/svc/shreddit/search/?" + urllib.parse.urlencode(params)
    shown = 0
    for page_no in range(min(a.pages, 3)):
        page = request(path)
        if "search-error-message" in page:
            sys.exit("Reddit search returned its error page for this query; simplify or rephrase it.")
        marker = 'data-testid="search-sdui-comment-unit"' if a.comments else 'data-testid="search-sdui-post"'
        units = page.split(marker)[1:]
        for u in units:
            shown += 1
            ctx = tracking(u)
            sub = ctx.get("subreddit", {}).get("name", "?")
            title = ctx.get("post", {}).get("title") or "?"
            times = re.findall(r'<faceplate-timeago[^>]*ts="([^"]+)"', u)
            nums = re.findall(r'number="(\d+)"', u)
            links = re.findall(r'href="(/r/[^"]+/comments/[^"]+)"', u)
            if a.comments:
                body = re.search(r'id="search-comment-[^"]*-rtjson-content"[^>]*>(.*?)</div>', u, re.S)
                who = re.search(r'data-id="user-hover-card"[^>]*label="([^"]+) details"', u)
                author = html.unescape(who.group(1)) if who else "?"
                plink = next((l for l in links if l.count("/") > 6), links[0] if links else "")
                print(f"{shown}. r/{sub} | {title}")
                print(f"   u/{author}, {nums[0] if nums else '?'} points, {day(times[-1] if times else '')} UTC")
                print(f"   {BASE}{html.unescape(plink)}")
                print("   " + (text_of(body.group(1)) if body else "?").replace("\n", "\n   "))
            else:
                author = ctx.get("profile", {}).get("name") or "?"
                votes, comments = (nums + ["?", "?"])[:2]
                print(f"{shown}. {day(times[0] if times else '')} UTC | {votes} votes | {comments} comments | r/{sub} | u/{author}")
                print(f"   {title}")
                print(f"   {BASE}{html.unescape(links[0]) if links else '?'}")
        nxt = re.search(r'"(/svc/shreddit/search/\?[^"]*cursor=[^"]*)"', page)
        if not units or not nxt or page_no + 1 >= min(a.pages, 3):
            break
        path = html.unescape(nxt.group(1))
    if not shown:
        print("No results.")


def read(a):
    m = re.search(r"reddit\.com/r/([^/]+)/comments/([a-z0-9]+)", a.url)
    if not m:
        sys.exit(f"Not a reddit thread URL: {a.url}")
    sub, pid = m.groups()
    page = request(f"/svc/shreddit/comments/r/{sub}/t3_{pid}?sort={a.sort}")
    total = re.search(r'total-comments="(\d+)"', page)
    parts = re.split(r"<shreddit-comment\s", page)[1:]
    print(f"{BASE}/r/{sub}/comments/{pid}/")
    print(f"{total.group(1) if total else '?'} comments in thread; {len(parts)} loaded; sorted by {a.sort}\n")
    if not parts:
        print("No comments returned: the thread has none, or the URL is wrong or removed.")
    for p in parts[: a.max]:
        attrs = dict(re.findall(r'([\w-]+)="([^"]*)"', p[: p.find(">")]))
        body = re.search(r'<div[^>]*slot="comment"[^>]*>(.*?)</div>', p, re.S)
        pad = "  " * int(attrs.get("depth", "0") or 0)
        link = BASE + html.unescape(attrs["permalink"]) if attrs.get("permalink") else ""
        print(f"{pad}u/{attrs.get('author', '?')} ({attrs.get('score', '?')} points, {day(attrs.get('created'))} UTC) {link}")
        text = text_of(body.group(1)) if body else "[deleted or removed]"
        print(pad + "  " + text.replace("\n", "\n" + pad + "  ") + "\n")


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    s = sp.add_parser("search")
    s.add_argument("query")
    s.add_argument("--sub")
    s.add_argument("--sort", default="relevance", choices=["relevance", "new", "top", "comments"])
    s.add_argument("--time", choices=["hour", "day", "week", "month", "year", "all"])
    s.add_argument("--comments", action="store_true")
    s.add_argument("--pages", type=int, default=1)
    r = sp.add_parser("read")
    r.add_argument("url")
    r.add_argument("--sort", default="top", choices=["top", "new", "confidence", "controversial"])
    r.add_argument("--max", type=int, default=25)
    a = ap.parse_args()
    search(a) if a.cmd == "search" else read(a)


if __name__ == "__main__":
    main()
