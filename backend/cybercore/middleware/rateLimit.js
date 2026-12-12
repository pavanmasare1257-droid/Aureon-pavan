"use strict";
/**
 * Minimal in-memory per-IP rate limiter.
 * Fine for a single Render instance; swap for Redis if you scale to multiple instances.
 */
function rateLimit({ windowMs = 60_000, max = 20 } = {}) {
  const hits = new Map(); // ip -> [timestamps]

  // periodic cleanup so the map doesn't grow forever
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, arr] of hits) {
      const kept = arr.filter(t => t > cutoff);
      if (kept.length) hits.set(ip, kept); else hits.delete(ip);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const ip = req.ip || req.connection?.remoteAddress || "unknown";
    const now = Date.now();
    const cutoff = now - windowMs;
    const arr = (hits.get(ip) || []).filter(t => t > cutoff);
    if (arr.length >= max) {
      return res.status(429).json({ error: "Too many requests. Slow down." });
    }
    arr.push(now);
    hits.set(ip, arr);
    next();
  };
}

module.exports = rateLimit;
