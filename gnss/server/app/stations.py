"""Station filters: comma lists and * wildcards, as Influx regular expressions."""

import re


def station_influx_regex(sta: str | None) -> str | None:
    """Return an InfluxQL regex such as /^(HDBG|SUWN)$/, or None for every station.

    A trailing wildcard follows the plan: H* matches station codes that start
    with H. The expression is anchored so it is equivalent to /^H/.
    """
    if sta is None:
        return None
    text = sta.strip()
    if text == "" or text == "*":
        return None
    if len(text) > 4000:
        raise ValueError("station filter is too long")
    tokens = [part.strip() for part in text.split(",") if part.strip()]
    if not tokens or any(token == "*" for token in tokens):
        return None
    alternatives = [_glob_to_regex(token) for token in tokens]
    return "/^(" + "|".join(alternatives) + ")$/"


def station_pattern(sta: str | None) -> re.Pattern[str] | None:
    regex = station_influx_regex(sta)
    if regex is None:
        return None
    return re.compile(regex[1:-1])


def _glob_to_regex(token: str) -> str:
    if any(ord(char) < 32 or char == "/" for char in token):
        raise ValueError("invalid station filter")
    pieces: list[str] = []
    for char in token:
        if char == "*":
            pieces.append(".*")
        else:
            pieces.append(re.escape(char))
    return "".join(pieces)
