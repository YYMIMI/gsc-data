#!/usr/bin/env python3
"""Read a verified GitHub data snapshot anonymously or with existing authorization."""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from typing import Any
from urllib import error, parse, request

API_VERSION = "2026-03-10"
MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024
MAX_JSONL_BYTES = 256 * 1024 * 1024
SHA256 = re.compile(r"[0-9a-f]{64}\Z")


class FetchError(Exception):
    """An error safe to show without printing credentials or API bodies."""


@dataclass(frozen=True)
class Response:
    status: int
    body: bytes = b""
    etag: str = ""


@dataclass(frozen=True)
class FetchResult:
    changed: bool
    records: int
    snapshot_date: str
    requests: int


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def repo_path(value: Any) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9._/-]+", value):
        raise FetchError("Manifest contains an invalid repository path.")
    if any(part in ("", ".", "..") for part in value.split("/")):
        raise FetchError("Manifest paths must be relative and cannot contain traversal.")
    return value


def digest_value(value: Any) -> str:
    if not isinstance(value, str) or not SHA256.fullmatch(value):
        raise FetchError("Missing or invalid SHA-256 digest.")
    return value


def integer(value: Any, label: str) -> int:
    if type(value) is not int or value < 0:
        raise FetchError(f"Invalid {label}.")
    return value


def json_object(data: bytes, label: str) -> dict[str, Any]:
    try:
        result = json.loads(data)
    except (UnicodeError, ValueError) as exc:
        raise FetchError(f"Invalid JSON in {label}.") from exc
    if not isinstance(result, dict) or type(result.get("schemaVersion")) is not int or result["schemaVersion"] != 1:
        raise FetchError(f"Unsupported schema in {label}.")
    return result


def validate_latest(data: bytes) -> dict[str, Any]:
    latest = json_object(data, "latest.json")
    date = latest.get("snapshotDate")
    try:
        if not isinstance(date, str) or dt.date.fromisoformat(date).isoformat() != date:
            raise ValueError
    except ValueError as exc:
        raise FetchError("Invalid snapshotDate.") from exc
    item = latest.get("manifest")
    if not isinstance(item, dict):
        raise FetchError("latest.json has no manifest descriptor.")
    path = repo_path(item.get("path"))
    if not path.startswith(f"snapshots/{date}/"):
        raise FetchError("Manifest path does not match snapshotDate.")
    digest_value(item.get("sha256"))
    return latest


def validate_manifest(latest: dict[str, Any], data: bytes) -> dict[str, Any]:
    if sha256(data) != latest["manifest"]["sha256"]:
        raise FetchError("Manifest SHA-256 mismatch; snapshot was not saved.")
    manifest = json_object(data, "manifest.json")
    if manifest.get("snapshotDate") != latest["snapshotDate"]:
        raise FetchError("Manifest snapshotDate mismatch.")
    metrics = manifest.get("metrics")
    counts = manifest.get("counts")
    if not isinstance(metrics, dict) or not isinstance(counts, dict):
        raise FetchError("Manifest is missing metrics or counts.")
    path = repo_path(metrics.get("path"))
    if not path.startswith(f"snapshots/{latest['snapshotDate']}/"):
        raise FetchError("Metrics path does not match snapshotDate.")
    digest_value(metrics.get("sha256"))
    if integer(metrics.get("bytes"), "metrics byte size") > MAX_DOWNLOAD_BYTES:
        raise FetchError("Metrics file exceeds this reader's download limit.")
    records = integer(metrics.get("records"), "metrics record count")
    if integer(counts.get("total"), "total count") != records:
        raise FetchError("Manifest total count mismatch.")
    if sum(integer(counts.get(source), f"{source} count") for source in ("GSC", "GA4")) != records:
        raise FetchError("Manifest source counts do not match total.")
    return manifest


def validate_metrics(manifest: dict[str, Any], compressed: bytes) -> bytes:
    item = manifest["metrics"]
    if len(compressed) != item["bytes"] or sha256(compressed) != item["sha256"]:
        raise FetchError("Metrics SHA-256 or byte size mismatch; snapshot was not saved.")
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(compressed), mode="rb") as stream:
            raw = stream.read(MAX_JSONL_BYTES + 1)
    except (OSError, EOFError) as exc:
        raise FetchError("Invalid gzip metrics file.") from exc
    if len(raw) > MAX_JSONL_BYTES:
        raise FetchError("Decoded metrics exceed this reader's size limit.")
    identifiers: set[str] = set()
    counts = {"GSC": 0, "GA4": 0}
    for line in raw.splitlines():
        if not line.strip():
            raise FetchError("Metrics JSONL contains an empty record.")
        try:
            row = json.loads(line)
        except (ValueError, UnicodeError) as exc:
            raise FetchError("Invalid metrics JSONL record.") from exc
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not row["id"]:
            raise FetchError("Metrics record has no valid id.")
        if row["id"] in identifiers:
            raise FetchError("Duplicate metrics id.")
        if row.get("source") not in counts:
            raise FetchError("Unknown metrics source.")
        identifiers.add(row["id"])
        counts[row["source"]] += 1
    if len(identifiers) != item["records"] or any(counts[key] != manifest["counts"][key] for key in counts):
        raise FetchError("Metrics row or source count mismatch.")
    return raw


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise FetchError("GitHub API redirect refused; credentials were not forwarded.")


class GitHubClient:
    def __init__(self, repository: str, ref: str, token: str):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
            raise FetchError("Expected a GitHub repository in owner/name form.")
        if any(part in (".", "..") for part in repository.split("/")):
            raise FetchError("Invalid GitHub repository.")
        if not ref or any(ord(c) < 32 for c in ref):
            raise FetchError("Invalid Git ref.")
        if not isinstance(token, str) or any(ord(c) < 32 for c in token):
            raise FetchError("Invalid GitHub authorization.")
        self.repository = repository
        self.ref = ref
        self.token = token
        self.requests = 0
        self.rate_remaining: int | None = None
        self.rate_reset = ""
        self.retry_after = ""
        self.opener = request.build_opener(NoRedirect())

    def get(self, path: str, etag: str = "") -> Response:
        if self.requests >= 4:
            raise FetchError("Per-run request limit reached.")
        if self.rate_remaining == 0 or self.retry_after:
            wait = f" Retry-After: {self.retry_after}." if self.retry_after else f" Rate-limit reset (UTC epoch): {self.rate_reset}."
            raise FetchError("GitHub rate limit reached; stopped without another request." + wait)
        path = repo_path(path)
        url = f"https://api.github.com/repos/{self.repository}/contents/{parse.quote(path, safe='/')}?{parse.urlencode({'ref': self.ref})}"
        headers = {"Accept": "application/vnd.github.raw+json", "X-GitHub-Api-Version": API_VERSION,
                   "User-Agent": "gsc-data-snapshot-reader/1"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if etag:
            if len(etag) > 512 or any(ord(c) < 32 for c in etag):
                raise FetchError("Invalid cached ETag.")
            headers["If-None-Match"] = etag
        self.requests += 1
        try:
            with self.opener.open(request.Request(url, headers=headers), timeout=30) as response:
                self.remember_rate(response.headers)
                body = response.read(MAX_DOWNLOAD_BYTES + 1)
                if len(body) > MAX_DOWNLOAD_BYTES:
                    raise FetchError("GitHub response exceeds this reader's download limit.")
                return Response(response.status, body, response.headers.get("ETag", ""))
        except error.HTTPError as exc:
            self.remember_rate(exc.headers)
            if exc.code == 304:
                return Response(304, etag=exc.headers.get("ETag", ""))
            if exc.code in (403, 429):
                delay = exc.headers.get("Retry-After")
                suffix = f" Retry-After: {delay}." if delay and re.fullmatch(r"[0-9 ,:A-Za-z-]{1,80}", delay) else ""
                raise FetchError(f"GitHub HTTP {exc.code}; stopped without retry.{suffix} Inspect the account's rate-limit headers before running again.") from exc
            if exc.code in (401, 404):
                raise FetchError(f"GitHub HTTP {exc.code}; check repository identity and Contents: read permission.") from exc
            raise FetchError(f"GitHub HTTP {exc.code}; stopped without retry.") from exc
        except error.URLError as exc:
            raise FetchError("GitHub TLS/network request failed; stopped without retry.") from exc

    def remember_rate(self, headers) -> None:
        remaining = headers.get("X-RateLimit-Remaining", "")
        reset = headers.get("X-RateLimit-Reset", "")
        delay = headers.get("Retry-After", "")
        if remaining.isdecimal():
            self.rate_remaining = int(remaining)
        if reset.isdecimal():
            self.rate_reset = reset
        self.retry_after = delay if re.fullmatch(r"[0-9 ,:A-Za-z-]{1,80}", delay) else ""


def resolve_token() -> str:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token:
        return token.strip()
    try:
        process = subprocess.run(["gh", "auth", "token", "--hostname", "github.com"],
                                 capture_output=True, text=True, timeout=10, check=False)
    except (OSError, subprocess.TimeoutExpired):
        process = None
    if process is not None and process.returncode == 0 and process.stdout.strip():
        return process.stdout.strip()
    return ""  # Public repository: authorization is optional.


def atomic_write(path: Path, data: bytes) -> None:
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", delete=False) as handle:
            temp_path = Path(handle.name)
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if temp_path is not None and temp_path.exists():
            temp_path.unlink()


def load_cache(dest: Path, repository: str, ref: str) -> dict[str, Any] | None:
    try:
        state = json.loads((dest / "state.json").read_bytes())
        if state.get("schemaVersion") != 1 or state.get("repository") != repository or state.get("ref") != ref:
            return None
        if not isinstance(state.get("etag"), str):
            return None
        files = {name: (dest / name).read_bytes() for name in ("latest.json", "manifest.json", "metrics.jsonl.gz", "metrics.jsonl")}
        if any(sha256(value) != state.get("localSHA256", {}).get(name) for name, value in files.items()):
            return None
        latest = validate_latest(files["latest.json"])
        manifest = validate_manifest(latest, files["manifest.json"])
        if len(files["metrics.jsonl.gz"]) != manifest["metrics"]["bytes"] or sha256(files["metrics.jsonl.gz"]) != manifest["metrics"]["sha256"]:
            return None
        if not state.get("validatedRecords") == manifest["metrics"]["records"]:
            return None
        return {"state": state, "latest": latest, "manifest": manifest}
    except (OSError, ValueError, TypeError, AttributeError, FetchError):
        return None


def fetch_snapshot(client: GitHubClient, dest: Path) -> FetchResult:
    cache = load_cache(dest, client.repository, client.ref)
    response = client.get("latest.json", cache["state"]["etag"] if cache else "")
    if response.status == 304:
        cache = load_cache(dest, client.repository, client.ref)
        if cache:
            return FetchResult(False, cache["manifest"]["metrics"]["records"], cache["latest"]["snapshotDate"], client.requests)
        response = client.get("latest.json")
    if response.status != 200:
        raise FetchError("latest.json was not returned; snapshot was not saved.")
    latest_bytes = response.body
    latest = validate_latest(latest_bytes)
    manifest_response = client.get(latest["manifest"]["path"])
    if manifest_response.status != 200:
        raise FetchError("Manifest was not returned; snapshot was not saved.")
    manifest = validate_manifest(latest, manifest_response.body)
    metrics_response = client.get(manifest["metrics"]["path"])
    if metrics_response.status != 200:
        raise FetchError("Metrics were not returned; snapshot was not saved.")
    jsonl = validate_metrics(manifest, metrics_response.body)
    files = {"latest.json": latest_bytes, "manifest.json": manifest_response.body,
             "metrics.jsonl.gz": metrics_response.body, "metrics.jsonl": jsonl}
    state = {"schemaVersion": 1, "repository": client.repository, "ref": client.ref,
             "etag": response.etag, "snapshotDate": latest["snapshotDate"],
             "validatedRecords": manifest["metrics"]["records"],
             "localSHA256": {name: sha256(value) for name, value in files.items()}}
    dest.mkdir(parents=True, exist_ok=True)
    for name, value in files.items():
        atomic_write(dest / name, value)
    atomic_write(dest / "state.json", (json.dumps(state, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    return FetchResult(True, manifest["metrics"]["records"], latest["snapshotDate"], client.requests)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default="YYMIMI/gsc-data")
    parser.add_argument("--ref", default="main", help="Branch or immutable commit SHA (default: main).")
    parser.add_argument("--dest", type=Path, required=True, help="Local cache/output directory; use D: on this workstation.")
    args = parser.parse_args()
    try:
        client = GitHubClient(args.repo, args.ref, resolve_token())
        result = fetch_snapshot(client, args.dest)
    except (FetchError, OSError) as exc:
        print(f"Download stopped: {exc}", file=sys.stderr)
        return 1
    action = "Verified and saved" if result.changed else "Verified existing cache"
    print(f"{action}: {result.records} records; snapshot {result.snapshot_date}; {result.requests} GitHub GET request(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
