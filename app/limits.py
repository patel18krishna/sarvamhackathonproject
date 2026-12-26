"""Guards for the public link. All in memory: they reset when the server restarts."""
import threading
import time
from collections import OrderedDict, defaultdict, deque
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


class RateLimit:
    """At most `limit` requests per IP in any `window` seconds."""

    def __init__(self, limit: int, window: float = 60):
        self.limit, self.window = limit, window
        self.hits = defaultdict(deque)
        self.lock = threading.Lock()

    def allow(self, ip: str) -> bool:
        now = time.monotonic()
        with self.lock:
            if len(self.hits) > 5000:  # forget quiet visitors
                for key in [k for k, q in self.hits.items() if q[-1] < now - self.window]:
                    del self.hits[key]
            queue = self.hits[ip]
            while queue and queue[0] <= now - self.window:
                queue.popleft()
            if len(queue) >= self.limit:
                return False
            queue.append(now)
            return True


class DailyCap:
    """At most `limit` Sarvam calls per day (India time), for all visitors together."""

    def __init__(self, limit: int):
        self.limit, self.used, self.day = limit, 0, None
        self.lock = threading.Lock()

    def take(self) -> bool:
        today = datetime.now(IST).date()
        with self.lock:
            if today != self.day:
                self.day, self.used = today, 0
            if self.used >= self.limit:
                return False
            self.used += 1
            return True


class DailyCapEach:
    """At most `limit` Sarvam calls per day (India time) for each person."""

    def __init__(self, limit: int):
        self.limit, self.used, self.day = limit, {}, None
        self.lock = threading.Lock()

    def take(self, who: str) -> bool:
        today = datetime.now(IST).date()
        with self.lock:
            if today != self.day:
                self.day, self.used = today, {}
            if self.used.get(who, 0) >= self.limit:
                return False
            self.used[who] = self.used.get(who, 0) + 1
            return True


class Cache:
    """Small least-recently-used cache: file hash -> fields read from the ad."""

    def __init__(self, size: int = 500):
        self.size, self.data = size, OrderedDict()
        self.lock = threading.Lock()

    def get(self, key):
        with self.lock:
            if key in self.data:
                self.data.move_to_end(key)
            return self.data.get(key)

    def put(self, key, value):
        with self.lock:
            self.data[key] = value
            self.data.move_to_end(key)
            while len(self.data) > self.size:
                self.data.popitem(last=False)
