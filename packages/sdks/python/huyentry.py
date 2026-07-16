"""Huyentry Python SDK 0.2.1."""

from __future__ import annotations

import contextvars
import json
import os
import queue
import random
import re
import sys
import threading
import time
import traceback
import uuid
from contextlib import contextmanager
from copy import deepcopy
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit, urlunsplit
from urllib.request import Request, urlopen

__version__ = "0.2.1"

_FILTERED = "[Filtered]"
_SENSITIVE_KEY = re.compile(
    r"(^|[_-])(authorization|cookie|password|secret|token|api[_-]?key|dsn|private[_-]?key|"
    r"body|payload|document|attachment|prompt|response|email|phone)([_-]|$)", re.I
)
_EMAIL = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
_JWT = re.compile(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b")
_BEARER = re.compile(r"\bBearer\s+[A-Za-z0-9._~+/=-]+", re.I)
_PHONE = re.compile(r"(?<![:\d])\+?(?:\d[\s().-]*){9,}\d(?!\d)")
_URL = re.compile(r"https?://[^\s\"'<>]+", re.I)


def _scrub(value, key="", depth=0):
    if _SENSITIVE_KEY.search(key):
        return _FILTERED
    if depth > 10:
        return "[Truncated]"
    if isinstance(value, str):
        cleaned = _URL.sub(lambda match: _safe_url(match.group(0)), value[:4096])
        return _PHONE.sub(_FILTERED, _EMAIL.sub(_FILTERED, _JWT.sub(_FILTERED, _BEARER.sub(_FILTERED, cleaned))))
    if isinstance(value, (list, tuple)):
        return [_scrub(item, key, depth + 1) for item in value[:100]]
    if isinstance(value, dict):
        return {str(k)[:100]: _scrub(v, str(k), depth + 1) for k, v in list(value.items())[:100]}
    if value is None or isinstance(value, (bool, int, float)):
        return value
    return str(value)[:4096]


def _safe_url(raw):
    try:
        parsed = urlsplit(raw)
        return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, "", ""))
    except (TypeError, ValueError):
        return str(raw).split("?", 1)[0].split("#", 1)[0]


class Scope:
    def __init__(self):
        self.user = None
        self.tags = {}
        self.contexts = {}
        self.extra = {}
        self.breadcrumbs = []

    def clone(self):
        copy = Scope()
        copy.user = deepcopy(self.user)
        copy.tags = deepcopy(self.tags)
        copy.contexts = deepcopy(self.contexts)
        copy.extra = deepcopy(self.extra)
        copy.breadcrumbs = deepcopy(self.breadcrumbs)
        return copy


class HuyentryClient:
    def __init__(
        self,
        dsn,
        environment=None,
        release=None,
        service=None,
        component=None,
        enabled=True,
        sample_rate=1.0,
        max_breadcrumbs=100,
        max_queue_size=100,
        timeout=2.0,
        retries=2,
        before_send=None,
        transport=None,
        auto_capture_unhandled=True,
    ):
        self.environment = environment or os.environ.get("HUYENTRY_ENVIRONMENT", "production")
        self.release = release
        self.service = service
        self.component = component
        self.enabled = bool(enabled and dsn)
        self.sample_rate = max(0.0, min(1.0, sample_rate))
        self.max_breadcrumbs = max_breadcrumbs
        self.timeout = timeout
        self.retries = max(0, retries)
        self.before_send = before_send
        self.transport = transport
        self.ingest_url = self._parse_dsn(dsn)
        self.base_scope = Scope()
        self._scope = contextvars.ContextVar("huyentry_scope", default=None)
        self._capturing = contextvars.ContextVar("huyentry_capturing", default=False)
        self._queue = queue.Queue(maxsize=max(1, max_queue_size))
        self._idle = threading.Event()
        self._idle.set()
        self._closed = False
        self._dropped = 0
        self._worker = threading.Thread(target=self._run_transport, name="huyentry-sender", daemon=True)
        self._worker.start()
        self._original_excepthook = sys.excepthook
        self._original_threading_excepthook = getattr(threading, "excepthook", None)
        if auto_capture_unhandled:
            sys.excepthook = self._excepthook
            if self._original_threading_excepthook:
                threading.excepthook = self._threading_excepthook

    @staticmethod
    def _parse_dsn(dsn):
        if not dsn:
            return ""
        if "://" in dsn and "@" in dsn:
            proto, rest = dsn.split("://", 1)
            return f"{proto}://{rest.split('@', 1)[1]}"
        return dsn

    def _current_scope(self):
        return self._scope.get() or self.base_scope

    @contextmanager
    def with_scope(self):
        token = self._scope.set(self._current_scope().clone())
        try:
            yield self._current_scope()
        finally:
            self._scope.reset(token)

    def configure_scope(self, callback):
        callback(self._current_scope())

    def capture_exception(
        self,
        error=None,
        mechanism="manual",
        handled=True,
        level="error",
        tags=None,
        contexts=None,
        extra=None,
        fingerprint=None,
        request_id=None,
        correlation_id=None,
        trace_id=None,
        message=None,
    ):
        event_id = str(uuid.uuid4())
        if not self.enabled or self._closed or random.random() > self.sample_rate:
            return event_id
        if self._capturing.get():
            self._dropped += 1
            return event_id
        token = self._capturing.set(True)
        try:
            error = error or sys.exc_info()[1] or Exception("Unknown error")
            scope = self._current_scope()
            event = _scrub({key: value for key, value in {
                "schema_version": "0.2",
                "event_id": event_id,
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
                "environment": self.environment,
                "release": self.release,
                "service": self.service,
                "component": self.component,
                "level": level,
                "handled": handled,
                "mechanism": mechanism,
                "fingerprint": fingerprint,
                "request_id": request_id,
                "correlation_id": correlation_id,
                "trace_id": trace_id,
                "message": message,
                "exception": {"values": [{
                    "type": type(error).__name__,
                    "value": str(error),
                    "mechanism": {"type": mechanism, "handled": handled},
                    "stacktrace": {"frames": self._parse_traceback(error)},
                }]},
                "breadcrumbs": scope.breadcrumbs[-self.max_breadcrumbs:],
                "tags": {**scope.tags, **(tags or {})},
                "user": scope.user,
                "contexts": {**scope.contexts, **(contexts or {})},
                "extra": {**scope.extra, **(extra or {})},
                "sdk": {"name": "huyentry.python", "version": __version__},
            }.items() if value is not None})
            try:
                event = self.before_send(event, {"error": error}) if self.before_send else event
            except Exception:
                event = None
            if event is not None:
                self._enqueue(_scrub(event))
        finally:
            self._capturing.reset(token)
        return event_id

    def capture_message(self, message, level="info", **kwargs):
        return self.capture_exception(Exception(message), mechanism="captureMessage", level=level, message=message, **kwargs)

    def add_breadcrumb(self, category, message, level="info", data=None):
        scope = self._current_scope()
        scope.breadcrumbs.append(_scrub({
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
            "category": category,
            "message": message,
            "level": level,
            "data": data or {},
        }))
        del scope.breadcrumbs[:-self.max_breadcrumbs]

    def set_user(self, id=None):
        self._current_scope().user = {"id": id} if id else None

    def set_tag(self, key, value):
        self._current_scope().tags[str(key)[:100]] = str(_scrub(value, str(key)))[:200]

    def set_tags(self, tags):
        for key, value in tags.items():
            self.set_tag(key, value)

    def set_context(self, key, value):
        self._current_scope().contexts[str(key)[:100]] = _scrub(value, str(key))

    def set_extra(self, key, value):
        self._current_scope().extra[str(key)[:100]] = _scrub(value, str(key))

    def flush(self, timeout=2.0):
        if self._queue.unfinished_tasks == 0:
            return True
        return self._idle.wait(max(0.0, timeout))

    def shutdown(self, timeout=2.0):
        self._closed = True
        flushed = self.flush(timeout)
        try:
            self._queue.put_nowait(None)
        except queue.Full:
            pass
        self._worker.join(max(0.0, timeout))
        if sys.excepthook == self._excepthook:
            sys.excepthook = self._original_excepthook
        if self._original_threading_excepthook and threading.excepthook == self._threading_excepthook:
            threading.excepthook = self._original_threading_excepthook
        self.enabled = False
        return flushed

    @property
    def dropped_events(self):
        return self._dropped

    def _enqueue(self, event):
        try:
            self._idle.clear()
            self._queue.put_nowait(event)
        except queue.Full:
            self._dropped += 1
            if self._queue.unfinished_tasks == 0:
                self._idle.set()

    def _run_transport(self):
        while True:
            event = self._queue.get()
            if event is None:
                self._queue.task_done()
                self._idle.set()
                return
            try:
                self._send_with_retries(event)
            finally:
                self._queue.task_done()
                if self._queue.unfinished_tasks == 0:
                    self._idle.set()

    def _send_with_retries(self, event):
        for attempt in range(self.retries + 1):
            try:
                if self.transport:
                    self.transport(event)
                    return
                data = json.dumps(event, separators=(",", ":")).encode("utf-8")
                request = Request(self.ingest_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
                with urlopen(request, timeout=self.timeout) as response:
                    if response.status < 500 and response.status != 429:
                        return
            except HTTPError as error:
                if error.code != 429 and error.code < 500:
                    return
                retry_after = error.headers.get("Retry-After")
                if attempt < self.retries:
                    time.sleep(min(5.0, float(retry_after) if retry_after and retry_after.isdigit() else 0.1 * (2 ** attempt)))
            except (URLError, OSError, ValueError):
                if attempt < self.retries:
                    time.sleep(min(5.0, 0.1 * (2 ** attempt)))
            except Exception:
                return

    @staticmethod
    def _parse_traceback(error):
        if error.__traceback__ is None:
            return []
        return [{
            "filename": frame.filename,
            "function": frame.name,
            "lineno": frame.lineno,
        } for frame in traceback.extract_tb(error.__traceback__)[-50:]]

    def _excepthook(self, exc_type, exc_value, exc_tb):
        self.capture_exception(exc_value, mechanism="uncaughtException", handled=False, level="fatal")
        self.flush(2.0)
        self._original_excepthook(exc_type, exc_value, exc_tb)

    def _threading_excepthook(self, args):
        self.capture_exception(args.exc_value, mechanism="threading.excepthook", handled=False, level="fatal")
        self.flush(2.0)
        self._original_threading_excepthook(args)


class HuyentryASGIMiddleware:
    """Dependency-free ASGI middleware for FastAPI/Starlette applications."""

    def __init__(self, app, client=None):
        self.app = app
        self.client = client or _client

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or not self.client:
            return await self.app(scope, receive, send)
        with self.client.with_scope():
            headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
            request_id = headers.get("x-request-id")
            self.client.set_context("request", {
                "method": scope.get("method"),
                "path": _safe_url(scope.get("path", "")),
                "id": request_id,
            })
            try:
                return await self.app(scope, receive, send)
            except Exception as error:
                self.client.capture_exception(error, mechanism="http.middleware", handled=False, request_id=request_id)
                raise


_client = None


def init(dsn, **kwargs):
    global _client
    if _client is None:
        _client = HuyentryClient(dsn, **kwargs)
    return _client


def get_client():
    return _client


def capture_exception(error=None, **kwargs):
    return _client.capture_exception(error, **kwargs) if _client else None


def capture_message(message, **kwargs):
    return _client.capture_message(message, **kwargs) if _client else None


def add_breadcrumb(category, message, level="info", **kwargs):
    if _client:
        _client.add_breadcrumb(category, message, level=level, **kwargs)


def set_user(**kwargs):
    if _client:
        _client.set_user(**kwargs)


def set_tag(key, value):
    if _client:
        _client.set_tag(key, value)


def set_context(key, value):
    if _client:
        _client.set_context(key, value)


def flush(timeout=2.0):
    return _client.flush(timeout) if _client else True


def shutdown(timeout=2.0):
    return _client.shutdown(timeout) if _client else True


@contextmanager
def with_scope():
    if not _client:
        yield None
        return
    with _client.with_scope() as scope:
        yield scope
