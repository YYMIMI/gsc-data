import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location("fetch_data", Path(__file__).resolve().parents[1] / "scripts" / "fetch_data.py")
reader = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = reader
SPEC.loader.exec_module(reader)


def encoded(value):
    return json.dumps(value, separators=(",", ":")).encode()


def fixture(rows=None):
    rows = rows if rows is not None else [{"id": "gsc-1", "source": "GSC", "position": None}, {"id": "ga4-1", "source": "GA4"}]
    raw = b"".join(encoded(row) + b"\n" for row in rows)
    compressed = gzip.compress(raw, mtime=0)
    manifest = {"schemaVersion": 1, "snapshotDate": "2026-12-04", "metrics": {
        "path": "snapshots/2026-12-04/metrics.jsonl.gz", "sha256": reader.sha256(compressed), "bytes": len(compressed), "records": len(rows)},
        "counts": {"GSC": sum(row["source"] == "GSC" for row in rows), "GA4": sum(row["source"] == "GA4" for row in rows), "total": len(rows)}}
    manifest_bytes = encoded(manifest)
    latest = {"schemaVersion": 1, "snapshotDate": "2026-12-04", "manifest": {"path": "snapshots/2026-12-04/manifest.json", "sha256": reader.sha256(manifest_bytes)}}
    return encoded(latest), manifest_bytes, compressed, raw


class FakeClient:
    repository = "YYMIMI/gsc-data"
    ref = "main"

    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []
        self.requests = 0

    def get(self, path, etag=""):
        self.requests += 1
        self.calls.append((path, etag))
        response = self.responses.pop(0)
        return response(path, etag) if callable(response) else response


class FetchTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.dest = Path(self.temp.name) / "cache"
        self.latest, self.manifest, self.compressed, self.raw = fixture()

    def responses(self):
        return [reader.Response(200, self.latest, '"etag-1"'), reader.Response(200, self.manifest), reader.Response(200, self.compressed)]

    def seed(self):
        return reader.fetch_snapshot(FakeClient(self.responses()), self.dest)

    def test_verified_snapshot_preserves_nulls_and_writes_state_last(self):
        client = FakeClient(self.responses())
        result = reader.fetch_snapshot(client, self.dest)
        self.assertEqual((result.records, result.requests, result.changed), (2, 3, True))
        self.assertEqual((self.dest / "metrics.jsonl").read_bytes(), self.raw)
        self.assertEqual(json.loads((self.dest / "state.json").read_bytes())["validatedRecords"], 2)
        self.assertNotIn("token", (self.dest / "state.json").read_text())

    def test_304_reuses_only_valid_cache(self):
        self.seed()
        client = FakeClient([reader.Response(304)])
        result = reader.fetch_snapshot(client, self.dest)
        self.assertFalse(result.changed)
        self.assertEqual(client.calls, [("latest.json", '"etag-1"')])

    def test_corrupt_cache_is_not_sent_as_conditional_request(self):
        self.seed()
        (self.dest / "metrics.jsonl").write_bytes(b"broken")
        client = FakeClient(self.responses())
        reader.fetch_snapshot(client, self.dest)
        self.assertEqual(client.calls[0], ("latest.json", ""))
        self.assertEqual((self.dest / "metrics.jsonl").read_bytes(), self.raw)

    def test_cache_removed_after_conditional_request_refetches_in_four_calls(self):
        self.seed()

        def disappear(path, etag):
            (self.dest / "metrics.jsonl").unlink()
            return reader.Response(304)

        client = FakeClient([disappear] + self.responses())
        result = reader.fetch_snapshot(client, self.dest)
        self.assertEqual(result.requests, 4)
        self.assertEqual(client.calls[1], ("latest.json", ""))

    def test_manifest_checksum_failure_never_updates_existing_state(self):
        self.seed()
        state = (self.dest / "state.json").read_bytes()
        client = FakeClient([reader.Response(200, self.latest), reader.Response(200, self.manifest + b" ")])
        with self.assertRaisesRegex(reader.FetchError, "Manifest SHA-256"):
            reader.fetch_snapshot(client, self.dest)
        self.assertEqual((self.dest / "state.json").read_bytes(), state)
        self.assertEqual(client.requests, 2)

    def test_metrics_checksum_failure_leaves_no_output(self):
        client = FakeClient(self.responses()[:2] + [reader.Response(200, self.compressed + b"x")])
        with self.assertRaisesRegex(reader.FetchError, "Metrics SHA-256 or byte"):
            reader.fetch_snapshot(client, self.dest)
        self.assertFalse(self.dest.exists())

    def test_duplicate_id_is_rejected_after_valid_hashes(self):
        latest, manifest, compressed, _ = fixture([{"id": "duplicate", "source": "GSC"}, {"id": "duplicate", "source": "GA4"}])
        client = FakeClient([reader.Response(200, latest), reader.Response(200, manifest), reader.Response(200, compressed)])
        with self.assertRaisesRegex(reader.FetchError, "Duplicate metrics"):
            reader.fetch_snapshot(client, self.dest)

    def test_bad_source_count_is_rejected(self):
        latest = json.loads(self.latest)
        manifest = json.loads(self.manifest)
        manifest["counts"].update(GSC=0, GA4=2)
        manifest_bytes = encoded(manifest)
        latest["manifest"]["sha256"] = reader.sha256(manifest_bytes)
        client = FakeClient([reader.Response(200, encoded(latest)), reader.Response(200, manifest_bytes), reader.Response(200, self.compressed)])
        with self.assertRaisesRegex(reader.FetchError, "source count mismatch"):
            reader.fetch_snapshot(client, self.dest)

    def test_manifest_path_traversal_and_encoded_urls_are_rejected(self):
        for path in ("../manifest.json", "/manifest.json", "snapshots/../manifest.json", "https://example.com/data", "snapshots/%2e%2e/file", "snapshots\\file", "snapshots//file"):
            with self.subTest(path=path):
                latest = json.loads(self.latest)
                latest["manifest"]["path"] = path
                client = FakeClient([reader.Response(200, encoded(latest))])
                with self.assertRaises(reader.FetchError):
                    reader.fetch_snapshot(client, self.dest)
                self.assertEqual(client.requests, 1)


if __name__ == "__main__":
    unittest.main()
