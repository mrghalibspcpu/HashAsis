"""YouTube connector: search + play via deep links."""
from __future__ import annotations
from urllib.parse import quote, quote_plus

def search_url(q: str) -> str:
    return f"https://www.youtube.com/results?search_query={quote_plus(q)}"

def play_action(query: str) -> dict:
    return {"type": "youtube_search", "query": query, "url": search_url(query)}

def music_action(query: str) -> dict:
    return {"type": "youtube_search", "query": query,
            "url": f"https://music.youtube.com/search?q={quote_plus(query)}"}
