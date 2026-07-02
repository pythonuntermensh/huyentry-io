"""
huyentry-python — Python SDK for Huyentry.io error monitoring.

Usage:
    import huyentry
    huyentry.init(dsn="https://<key>@<host>/api/ingest/<key>")

    try:
        1 / 0
    except Exception:
        huyentry.capture_exception()

    huyentry.capture_message("Something happened")
"""

import json
import os
import sys
import time
import traceback
import threading
import uuid
from urllib.request import Request, urlopen
from urllib.error import URLError

__version__ = "0.1.0"

_client = None


class HuyentryClient:
    def __init__(self, dsn, environment=None, release=None, sample_rate=1.0):
        self.dsn = dsn
        self.environment = environment or os.environ.get("ENV", "production")
        self.release = release
        self.sample_rate = sample_rate
        self.breadcrumbs = []
        self._tags = {}
        self._user = {}

        # Parse DSN: <proto>://<key>@<host>/api/ingest/<key>
        if "://" in dsn and "@" in dsn:
            proto = dsn.split("://")[0]
            host_and_path = dsn.split("@")[1]
            self.ingest_url = f"{proto}://{host_and_path}"
        else:
            self.ingest_url = dsn

        # Auto-capture unhandled exceptions
        self._original_excepthook = sys.excepthook
        sys.excepthook = self._excepthook

    def _excepthook(self, exc_type, exc_value, exc_tb):
        self.capture_exception(exc_value, mechanism="uncaughtException")
        self._original_excepthook(exc_type, exc_value, exc_tb)

    def capture_exception(self, error=None, mechanism="generic", tags=None):
        import random
        if random.random() > self.sample_rate:
            return

        if error is None:
            error = sys.exc_info()[1]

        exc_type = type(error).__name__
        exc_value = str(error)
        exc_tb = traceback.format_exc()

        event = {
            "event_id": str(uuid.uuid4()),
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
            "environment": self.environment,
            "release": self.release,
            "exception": {
                "values": [{
                    "type": exc_type,
                    "value": exc_value,
                    "mechanism": {"type": mechanism},
                    "stacktrace": {"frames": self._parse_traceback(exc_tb)},
                }],
            },
            "breadcrumbs": self.breadcrumbs[-100:],
            "tags": {**self._tags, **(tags or {})},
            "user": self._user,
            "sdk": {"name": "huyentry.python", "version": __version__},
        }

        self._send(event)

    def capture_message(self, message, level="info", tags=None):
        self.capture_exception(Exception(message), mechanism="captureMessage", tags=tags)

    def add_breadcrumb(self, category, message, level="info", data=None):
        self.breadcrumbs.append({
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
            "category": category,
            "message": message,
            "level": level,
            "data": data or {},
        })
        if len(self.breadcrumbs) > 100:
            self.breadcrumbs = self.breadcrumbs[-100:]

    def set_user(self, id=None, email=None):
        self._user = {"id": id, "email": email}

    def set_tag(self, key, value):
        self._tags[key] = value

    def _parse_traceback(self, tb_text):
        frames = []
        for line in tb_text.split("\n"):
            line = line.strip()
            if line.startswith("File "):
                # File "xxx.py", line N, in func
                parts = line.split(", ")
                if len(parts) >= 2:
                    file_part = parts[0].replace('File "', "").rstrip('"')
                    line_part = parts[1].replace("line ", "")
                    func_part = parts[2].replace("in ", "") if len(parts) > 2 else ""
                    frames.append({
                        "filename": file_part,
                        "function": func_part,
                        "lineno": int(line_part) if line_part.isdigit() else 0,
                    })
        return frames

    def _send(self, event):
        try:
            data = json.dumps(event).encode("utf-8")
            req = Request(self.ingest_url, data=data,
                         headers={"Content-Type": "application/json"},
                         method="POST")
            urlopen(req, timeout=5)
        except URLError:
            pass  # Silently fail


def init(dsn, **kwargs):
    global _client
    _client = HuyentryClient(dsn, **kwargs)
    return _client


def capture_exception(error=None, **kwargs):
    if _client:
        _client.capture_exception(error, **kwargs)


def capture_message(message, **kwargs):
    if _client:
        _client.capture_message(message, **kwargs)


def add_breadcrumb(category, message, level="info", **kwargs):
    if _client:
        _client.add_breadcrumb(category, message, level=level, **kwargs)


def set_user(**kwargs):
    if _client:
        _client.set_user(**kwargs)


def set_tag(key, value):
    if _client:
        _client.set_tag(key, value)
