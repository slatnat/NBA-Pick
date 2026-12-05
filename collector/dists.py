"""Distribution math for prop pricing, standard library only (the 15-minute
collect job runs without numpy). P(over) excludes pushes."""

from __future__ import annotations

import math


def pmf(mu: float, phi: float, kmax: int) -> list[float]:
    """Poisson (phi <= 1.02) or negative binomial with mean mu, variance phi*mu."""
    mu = max(mu, 0.02)
    if phi <= 1.02:
        out = [math.exp(-mu)]
        for k in range(kmax):
            out.append(out[-1] * mu / (k + 1))
        return out
    r = mu / (phi - 1)
    p = r / (r + mu)
    out = [math.exp(r * math.log(p))]
    for k in range(kmax):
        out.append(out[-1] * (k + r) / (k + 1) * (1 - p))
    return out


def p_over(dist: str, mu: float, param: float, line: float) -> float:
    integer = float(line).is_integer()
    lo = int(math.floor(line))
    if dist == "normal":
        sd = max(param, 1e-3)
        cdf = lambda x: 0.5 * math.erfc(-(x - mu) / (sd * math.sqrt(2)))
        over = 1 - cdf(line + 0.5) if integer else 1 - cdf(line)
        under = cdf(line - 0.5) if integer else cdf(line)
    else:
        f = pmf(mu, 1.0 if dist == "poisson" else param, lo + 1)
        c = sum(f[: lo + 1])
        under, over = (c - f[lo], 1 - c) if integer else (c, 1 - c)
    tot = over + under
    return min(max(over / tot, 1e-4), 1 - 1e-4) if tot > 0 else 0.5


def interval(dist: str, mu: float, param: float) -> tuple[float, float]:
    """80% interval for the stat."""
    if dist == "normal":
        return max(0.0, mu - 1.2816 * param), mu + 1.2816 * param
    f = pmf(mu, 1.0 if dist == "poisson" else param, int(mu * 4 + 30))
    c, lo, hi = 0.0, None, None
    for k, v in enumerate(f):
        c += v
        if lo is None and c >= 0.1:
            lo = k
        if c >= 0.9:
            hi = k
            break
    return float(lo or 0), float(hi if hi is not None else len(f) - 1)


def ml_result(line: float, mu: float, dist: str, param: float, feat: dict | None) -> dict:
    po = p_over(dist, mu, param, line)
    lo, hi = interval(dist, mu, param)
    feat = feat or {}
    return {"ok": True, "p": po, "projection": mu,
            "inputs": {"dist": dist, "param": round(param, 4), "p_under": round(1 - po, 4),
                       "ci80": [lo, hi], "diff": round(mu - line, 2),
                       **{k: feat.get(k) for k in ("family", "min_l5", "usage_l10", "mates_out", "rest", "home") if k in feat}}}
