import concurrent.futures
import threading
import time
import unittest

import huyentry


class HuyentryClientTest(unittest.TestCase):
    def test_scope_redaction_and_level(self):
        sent = []
        client = huyentry.HuyentryClient(
            "https://key@example.test/api/ingest/key",
            service="test",
            component="worker",
            retries=0,
            before_send=lambda event, _hint: {**event, "extra": {"token": "injected-secret"}},
            transport=sent.append,
            auto_capture_unhandled=False,
        )
        with client.with_scope():
            client.set_user(id="user-1")
            client.set_context("job", {"id": "job-1", "token": "secret"})
            try:
                raise RuntimeError("failed for person@example.test")
            except RuntimeError as error:
                client.capture_exception(error, level="warning")
        self.assertTrue(client.flush(1.0))
        self.assertEqual(sent[0]["level"], "warning")
        self.assertEqual(sent[0]["user"]["id"], "user-1")
        self.assertRegex(sent[0]["timestamp"], r"^\d{4}-")
        self.assertNotIn("fingerprint", sent[0])
        self.assertIsInstance(sent[0]["exception"]["values"][0]["stacktrace"]["frames"][0]["lineno"], int)
        self.assertNotIn("person@example.test", str(sent[0]))
        self.assertNotIn("secret", str(sent[0]))
        client.shutdown()

    def test_contextvars_isolate_threads(self):
        sent = []
        lock = threading.Lock()

        def transport(event):
            with lock:
                sent.append(event)

        client = huyentry.HuyentryClient(
            "https://key@example.test/api/ingest/key",
            retries=0,
            transport=transport,
            auto_capture_unhandled=False,
        )

        def capture(user_id):
            with client.with_scope():
                client.set_user(id=user_id)
                time.sleep(0.01)
                client.capture_exception(RuntimeError(user_id))

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
            list(executor.map(capture, ["one", "two"]))
        self.assertTrue(client.flush(1.0))
        self.assertEqual(sorted(event["user"]["id"] for event in sent), ["one", "two"])
        client.shutdown()

    def test_drops_recursive_capture_from_before_send(self):
        sent = []
        holder = {}

        def before_send(event, _hint):
            holder["client"].capture_message("recursive")
            return event

        client = huyentry.HuyentryClient(
            "https://key@example.test/api/ingest/key",
            retries=0,
            before_send=before_send,
            transport=sent.append,
            auto_capture_unhandled=False,
        )
        holder["client"] = client
        client.capture_message("outer")
        self.assertTrue(client.flush(1.0))
        self.assertEqual(len(sent), 1)
        self.assertEqual(client.dropped_events, 1)
        client.shutdown()


if __name__ == "__main__":
    unittest.main()
