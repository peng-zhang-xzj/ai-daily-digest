#!/usr/bin/env python3
"""Fetch the three sources into data/*.json.

Sources:
  - Hugging Face Daily Papers   (JSON API)
  - AI News / smol.ai           (RSS)
  - The Batch (DeepLearning.AI)  (HTML index scrape)

No third-party deps: stdlib only, so it runs anywhere (incl. GitHub Actions)
with zero `pip install`. Each source degrades gracefully: a failure writes an
empty list + an error note instead of crashing the whole run.
"""
import json
import re
import sys
import urllib.request
import urllib.error
import urllib.parse
from datetime import datetime, timezone, timedelta
from html import unescape
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

UA = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36"),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}
TIMEOUT = 25


def get(url, as_bytes=False):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        raw = r.read()
    return raw if as_bytes else raw.decode("utf-8", "replace")


def strip_html(s):
    s = s or ""
    s = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", s)      # markdown images
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)   # markdown links -> text
    s = re.sub(r"[*_`]+", "", s)                      # md emphasis marks
    s = re.sub(r"<[^>]+>", " ", s)
    return unescape(re.sub(r"\s+", " ", s)).strip()


def clamp(s, n):
    s = s or ""
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


# --------------------------------------------------------------------------- #
# 1. Hugging Face Daily Papers
# --------------------------------------------------------------------------- #
def fetch_hf(days_back=3, limit=40):
    items = []
    for d in range(days_back):
        day = (datetime.now(timezone.utc) - timedelta(days=d)).strftime("%Y-%m-%d")
        try:
            data = json.loads(get(f"https://huggingface.co/api/daily_papers?date={day}"))
        except Exception as e:
            print(f"[hf] {day}: {e}", file=sys.stderr)
            continue
        for row in data:
            p = row.get("paper", {})
            pid = p.get("id", "")
            summary = p.get("ai_summary") or p.get("summary") or ""
            authors = [a.get("name", "") for a in p.get("authors", []) if a.get("name")]
            items.append({
                "title": strip_html(p.get("title", "")).strip(),
                "summary": clamp(strip_html(summary), 320),
                "authors": authors[:4],
                "upvotes": p.get("upvotes", 0),
                "url": f"https://huggingface.co/papers/{pid}" if pid else "",
                "arxiv": f"https://arxiv.org/abs/{pid}" if pid else "",
                "alphaxiv": f"https://www.alphaxiv.org/abs/{pid}" if pid else "",
                "date": day,
            })
    # de-dup by url, keep highest upvotes, sort by upvotes desc
    seen = {}
    for it in items:
        k = it["url"] or it["title"]
        if k not in seen or it["upvotes"] > seen[k]["upvotes"]:
            seen[k] = it
    out = sorted(seen.values(), key=lambda x: (-x["upvotes"], x["title"]))
    return out[:limit]


# --------------------------------------------------------------------------- #
# 2. AI News — merge several fresh, reliable AI-news RSS feeds.
#    (smol.ai's feed went stale/frozen, so we aggregate current sources and
#     sort by publish time; de-dup by link.)
# --------------------------------------------------------------------------- #
NEWS_FEEDS = [
    ("TechCrunch AI", "https://techcrunch.com/category/artificial-intelligence/feed/"),
    ("The Decoder", "https://the-decoder.com/feed/"),
    ("MIT Tech Review", "https://www.technologyreview.com/topic/artificial-intelligence/feed"),
]


def _parse_date(s):
    from email.utils import parsedate_to_datetime
    try:
        d = parsedate_to_datetime(s)
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return d
    except Exception:
        return datetime(1970, 1, 1, tzinfo=timezone.utc)


def fetch_news(limit=24):
    items = []
    for source, url in NEWS_FEEDS:
        try:
            root = ET.fromstring(get(url))
        except Exception as e:
            print(f"[news] {source}: {e}", file=sys.stderr)
            continue
        for item in root.iter("item"):
            def t(tag):
                el = item.find(tag)
                return el.text if el is not None and el.text else ""
            link = t("link").strip()
            if not link:
                continue
            items.append({
                "title": strip_html(t("title")),
                "summary": clamp(strip_html(t("description")), 320),
                "url": link,
                "date": t("pubDate").strip(),
                "source": source,
                "_ts": _parse_date(t("pubDate")),
            })
    # de-dup by url, newest first, with a soft per-source cap so one high-volume
    # feed (e.g. TechCrunch) doesn't crowd out the others.
    per_source_cap = 10
    seen, counts, uniq = set(), {}, []
    for it in sorted(items, key=lambda x: x["_ts"], reverse=True):
        if it["url"] in seen:
            continue
        if counts.get(it["source"], 0) >= per_source_cap:
            continue
        seen.add(it["url"])
        counts[it["source"]] = counts.get(it["source"], 0) + 1
        it.pop("_ts", None)
        uniq.append(it)
    return uniq[:limit]


# --------------------------------------------------------------------------- #
# 3. The Batch (DeepLearning.AI) — scrape issue list, then og: meta per issue
# --------------------------------------------------------------------------- #
BATCH_HOME = "https://www.deeplearning.ai/the-batch/"
# deeplearning.ai (Cloudflare) 403s datacenter IPs (GitHub Actions), so we read
# through the r.jina.ai reader proxy, which fetches server-side and returns text.
JINA = "https://r.jina.ai/"


def fetch_batch(limit=6):
    index = get(JINA + BATCH_HOME)
    nums = sorted({int(n) for n in re.findall(r"the-batch/issue-(\d+)", index)}, reverse=True)
    out = []
    for n in nums[:limit]:
        page_url = f"https://www.deeplearning.ai/the-batch/issue-{n}/"
        try:
            txt = get(JINA + page_url)
        except Exception as e:
            print(f"[batch] issue-{n}: {e}", file=sys.stderr)
            continue
        # jina reader output has "Title:", "Published Time:", then "Markdown Content:"
        mtitle = re.search(r"^Title:\s*(.+)$", txt, re.M)
        mpub = re.search(r"^Published Time:\s*(.+)$", txt, re.M)
        title = (mtitle.group(1).strip() if mtitle else f"The Batch — Issue {n}")
        # first substantive paragraph of the letter as summary
        body = txt.split("Markdown Content:", 1)[-1]
        summary = ""
        for para in body.split("\n"):
            p = strip_html(para).strip()
            if len(p) > 60 and not p.startswith(("Dear friends", "![", "Image", "[")):
                summary = p
                break
        out.append({
            "title": title,
            "summary": clamp(summary, 360),
            "image": "",
            "url": page_url,
            "issue": n,
            "date": (mpub.group(1).strip() if mpub else ""),
        })
    return out


# --------------------------------------------------------------------------- #
# 4. YouTube — curated AI channels via per-channel RSS (no API key needed).
#    channel_id feeds are stable; the channel NAME is read from the feed itself,
#    so a mislabeled id still shows the correct author.
# --------------------------------------------------------------------------- #
YT_CHANNELS = [
    "UCZHmQk67mSJgfCCTn7xBfew",  # Yannic Kilcher
    "UCbfYPyITQ-7l4upoX8nvctg",  # Two Minute Papers
    "UCPk8m_r6fkUSYmvgCBwq-sw",  # Andrej Karpathy
    "UCNJ1Ymd5yFuUPtn21xtRbbw",  # AI Explained
    "UCawZsQWqfGSbCI5yjkdVkTA",  # Matthew Berman
    "UCfzlCWGWYyIQ0aLC5w48gBQ",  # sentdex
]
YT_NS = {"a": "http://www.w3.org/2005/Atom",
         "yt": "http://www.youtube.com/xml/schemas/2015",
         "media": "http://search.yahoo.com/mrss/"}


def fetch_youtube(limit=12, per_channel=3, days_back=14):
    cutoff = datetime.now(timezone.utc) - timedelta(days=days_back)
    items = []
    for cid in YT_CHANNELS:
        url = f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}"
        try:
            root = ET.fromstring(get(url))
        except Exception as e:
            print(f"[videos] {cid}: {e}", file=sys.stderr)
            continue
        channel = (root.findtext("a:title", default="", namespaces=YT_NS) or "").strip()
        kept = 0
        for e in root.findall("a:entry", YT_NS):
            if kept >= per_channel:
                break
            title = (e.findtext("a:title", default="", namespaces=YT_NS) or "").strip()
            link_el = e.find("a:link", YT_NS)
            link = link_el.get("href") if link_el is not None else ""
            if "/shorts/" in link:          # skip low-substance Shorts
                continue
            pub = (e.findtext("a:published", default="", namespaces=YT_NS) or "").strip()
            try:
                ts = datetime.fromisoformat(pub.replace("Z", "+00:00"))
            except Exception:
                ts = datetime(1970, 1, 1, tzinfo=timezone.utc)
            if ts < cutoff:
                continue
            desc = ""
            grp = e.find("media:group", YT_NS)
            if grp is not None:
                desc = (grp.findtext("media:description", default="", namespaces=YT_NS) or "")
            if not title or not link:
                continue
            items.append({
                "title": strip_html(title),
                "summary": clamp(strip_html(desc), 240),
                "url": link,
                "source": channel or "YouTube",
                "date": pub,
                "_ts": ts,
            })
            kept += 1
    items.sort(key=lambda x: x["_ts"], reverse=True)
    for it in items:
        it.pop("_ts", None)
    return items[:limit]


# --------------------------------------------------------------------------- #
# 5. Community buzz — Hacker News (Algolia API, no key). The signal for which
#    new models / techniques people are actually discussing right now; the
#    comment count is a proxy for discussion intensity.
# --------------------------------------------------------------------------- #
HN_QUERIES = ["LLM", "GPT", "AI agent", "open weights model", "fine-tuning",
              "Claude", "Gemini", "DeepSeek", "Qwen", "Llama", "OpenAI", "Anthropic"]
# Light relevance gate: a hit is kept only if its title looks AI/ML-related,
# so broad queries (e.g. "transformer", "model") don't pull in off-topic noise.
HN_RELEVANT = re.compile(
    r"\b(ai|a\.i\.|llm|llms|gpt|chatgpt|claude|opus|sonnet|haiku|gemini|qwen|deepseek|"
    r"mistral|llama|anthropic|openai|grok|codex|copilot|cursor|sora|veo|nano|"
    r"model|models|agent|agents|agentic|transformer|diffusion|embedding\w*|rag|"
    r"inference|fine-?tun\w*|pretrain\w*|neural|machine learning|ml|dataset|benchmark|"
    r"reasoning|multimodal|vision-language|prompt\w*|hugging ?face|ollama|vllm)\b", re.I)


def fetch_community(limit=12, min_points=40, days_back=3):
    since = int((datetime.now(timezone.utc) - timedelta(days=days_back)).timestamp())
    by_id = {}
    for q in HN_QUERIES:
        qq = urllib.parse.quote(q)
        url = (f"https://hn.algolia.com/api/v1/search_by_date?query={qq}"
               f"&tags=story&numericFilters=points>{min_points},created_at_i>{since}"
               f"&hitsPerPage=30")
        try:
            hits = json.loads(get(url)).get("hits", [])
        except Exception as e:
            print(f"[community] {q}: {e}", file=sys.stderr)
            continue
        for h in hits:
            oid = h.get("objectID")
            if not oid or oid in by_id:
                continue
            title = (h.get("title") or "").strip()
            if not title or not HN_RELEVANT.search(title):
                continue
            hn_url = f"https://news.ycombinator.com/item?id={oid}"
            by_id[oid] = {
                "title": strip_html(title),
                "summary": "",
                "url": h.get("url") or hn_url,
                "discussion": hn_url,
                "source": "Hacker News",
                "points": h.get("points", 0),
                "comments": h.get("num_comments", 0),
                "date": h.get("created_at", ""),
            }
    out = sorted(by_id.values(), key=lambda x: (-(x["points"] or 0), -(x["comments"] or 0)))
    return out[:limit]


# --------------------------------------------------------------------------- #
try:
    from enrich import enrich
except Exception:
    def enrich(items):
        return items


def run_one(name, fn, keep_on_empty=False):
    """Fetch one source. If keep_on_empty and the fetch yields nothing (or
    throws), keep the previous data file instead of clobbering it with []."""
    path = DATA / f"{name}.json"
    try:
        data = enrich(fn())
    except Exception as e:
        data, err = [], str(e)
        print(f"[{name}] FAILED: {e}", file=sys.stderr)
    else:
        err = None
    if not data and keep_on_empty and path.exists():
        try:
            prev = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            prev = []
        if prev:
            print(f"[{name}] empty fetch -> kept previous {len(prev)} items")
            return len(prev), (err or "empty-fetch-kept-previous")
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[{name}] {'ok' if err is None else 'wrote'}: {len(data)} items")
    return len(data), err


def main():
    meta = {"updated_at": datetime.now(timezone.utc).isoformat(), "sources": {}}
    jobs = (
        ("papers", fetch_hf, True),
        ("news", fetch_news, True),
        ("batch", fetch_batch, True),       # flaky sources -> keep last good on empty/error
        ("videos", fetch_youtube, True),
        ("community", fetch_community, True),
    )
    for name, fn, keep in jobs:
        count, err = run_one(name, fn, keep_on_empty=keep)
        meta["sources"][name] = {"count": count, "error": err}
    (DATA / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("meta:", json.dumps(meta["sources"], ensure_ascii=False))


if __name__ == "__main__":
    main()
