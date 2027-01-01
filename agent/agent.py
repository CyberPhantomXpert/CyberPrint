"""
CyberPrint Pay - Print Agent (Windows Python Native)
Direct native Windows GDI printing for both PDFs and images (No SumatraPDF required).
Supports: PDF, JPG, PNG, BMP with page range, copies, color/bw, and orientation.
Background mode with Windows Action Center Toast and interactive floating notification cards.
"""

import os
import sys
import time
import json
import re
import socket
import uuid
import atexit
import datetime
import shutil
import subprocess
import threading
import http.server
import urllib.request
import urllib.error
import urllib.parse
import random
import base64
import hashlib
import tkinter as tk
import ctypes
import gzip
import email.utils
import queue
from collections import deque, OrderedDict
from pathlib import Path

# Enable High-DPI awareness on Windows so screen coordinates and popup layout are 100% accurate
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

# Safe streams for pythonw (where stdout/stderr may be None)
class _SafeStream:
    def write(self, s): pass
    def flush(self): pass

if sys.stdout is None:
    sys.stdout = _SafeStream()
if sys.stderr is None:
    sys.stderr = _SafeStream()

# Printing & Image processing
import win32print
import win32ui
import win32gui
import win32con
from PIL import Image, ImageWin
import pypdfium2 as pdfium

try:
    import winsound
except ImportError:
    winsound = None

LOG_FILE = Path(__file__).parent / "agent.log"
LOG_MAX_BYTES = 2 * 1024 * 1024
_LOG_LOCK = threading.Lock()
PID_FILE = Path(__file__).parent / "agent.pid"


def _cleanup_pid():
    try:
        if PID_FILE.exists():
            PID_FILE.unlink()
    except Exception:
        pass


atexit.register(_cleanup_pid)


def now_str():
    return datetime.datetime.now().strftime("%H:%M:%S")


def log(msg):
    line = f"{now_str()}  {msg}"
    try:
        print(line, flush=True)
    except Exception:
        try:
            print(line.encode("ascii", errors="replace").decode("ascii"), flush=True)
        except Exception:
            pass
    try:
        with _LOG_LOCK:
            try:
                if LOG_FILE.exists() and LOG_FILE.stat().st_size > LOG_MAX_BYTES:
                    backup = LOG_FILE.with_name(LOG_FILE.name + ".1")
                    os.replace(LOG_FILE, backup)
            except Exception:
                pass
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                f.write(line + "\n")
    except Exception:
        pass


def get_lan_ip():
    """Detects current primary IPv4 on LAN (Wi-Fi or Ethernet)."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.5)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def parse_multipart(data_bytes, content_type_header):
    """Memory-efficient boundary extractor for multipart/form-data uploads."""
    m = re.search(r'boundary=([^;]+)', content_type_header)
    if not m:
        return []
    boundary = m.group(1).strip().strip('"').encode('utf-8')
    delimiter = b'--' + boundary
    files = []
    pos = 0
    total_len = len(data_bytes)
    while pos < total_len:
        idx = data_bytes.find(delimiter, pos)
        if idx == -1:
            break
        next_idx = data_bytes.find(delimiter, idx + len(delimiter))
        part_end = next_idx if next_idx != -1 else total_len
        part = data_bytes[idx + len(delimiter):part_end]
        pos = next_idx if next_idx != -1 else total_len
        if not part or part.startswith(b'--'):
            continue
        hdr_sep = part.find(b'\r\n\r\n')
        if hdr_sep != -1:
            hdr_raw = bytes(part[:hdr_sep])
            body = part[hdr_sep + 4:]
            if body.endswith(b'\r\n'):
                body = body[:-2]
            hdr_str = hdr_raw.decode('utf-8', errors='ignore')
            fn_match = re.search(r'filename=["\']?([^"\'\r\n;]+)["\']?', hdr_str)
            if fn_match:
                filename = fn_match.group(1).strip()
                files.append({'filename': filename, 'data': bytes(body)})
    return files


_META_LOCK = threading.RLock()
_META_CACHE = {"mtime": None, "data": None}
_TEMPLATES_LOCK = threading.Lock()
_STATIC_CACHE_LOCK = threading.Lock()
_STATIC_CACHE = {}
_STATIC_CACHE_MAX_ENTRIES = 64
_COMPRESSIBLE_TYPES = (
    "text/html",
    "text/css",
    "text/plain",
    "application/javascript",
    "application/json",
    "image/svg+xml",
)
_ROOT_DIR = Path(__file__).resolve().parent.parent
TEMPLATES_FILE = _ROOT_DIR / "receipt-templates.json"
PC_SHARES_DIR = Path(__file__).resolve().parent / "pc_shares"
PC_SHARES_META_FILE = PC_SHARES_DIR / "shares_meta.json"


_RECEIPT_BUILTIN_RULES = (
    {"type": "starts", "pattern": "aepscashwithdrawal", "label": "starts: aepscashwithdrawal"},
    {"type": "starts", "pattern": "Cash Withdrawal", "label": "starts: Cash Withdrawal"},
    {"type": "ends", "pattern": "RECEIPT", "label": "ends: RECEIPT"},
)
_RECEIPT_IGNORE_EXT_RE = re.compile(r"\.(crdownload|tmp|part|opdownload)$", re.IGNORECASE)
_RECEIPT_STEM_STRIP_RE = re.compile(r"(?:\.pdf|\s*\(\d+\))+$", re.IGNORECASE)


def clean_receipt_stem(name):
    return _RECEIPT_STEM_STRIP_RE.sub("", str(name or "")).strip()


def match_receipt_rule(file_name, templates=None):
    name = str(file_name or "")
    if not name.lower().endswith(".pdf") or _RECEIPT_IGNORE_EXT_RE.search(name):
        return None
    stem = clean_receipt_stem(name)
    rules = []
    if templates is None:
        templates = read_templates().get("templates", [])
    for tpl in templates:
        rule = tpl.get("rule") if isinstance(tpl, dict) else None
        if isinstance(rule, dict) and rule.get("type") in ("starts", "ends") and rule.get("pattern"):
            pat = str(rule["pattern"])
            rules.append({
                "type": rule["type"],
                "pattern": pat,
                "label": ("starts: " if rule["type"] == "starts" else "ends: ") + pat,
            })
    rules.extend(_RECEIPT_BUILTIN_RULES)
    for r in rules:
        if r["type"] == "starts":
            if name.startswith(r["pattern"]) or stem.startswith(r["pattern"]):
                return r
        elif r["type"] == "ends":
            if stem.endswith(r["pattern"]):
                return r
    return None


class ReceiptWatcher:
    """Watches a local Downloads directory for matching AEPS/bank receipt PDFs (case-sensitive)."""

    def __init__(self, watch_dir):
        self.watch_dir = Path(watch_dir).resolve()
        self._lock = threading.Lock()
        self._clients = set()
        self._receipts = OrderedDict()
        self._pending = deque(maxlen=50)
        self._seen = set()
        self._stabilizing = {}  # name -> (last_size, same_count)
        self._stop = threading.Event()
        self._thread = None

    def _record_existing(self):
        try:
            if self.watch_dir.exists():
                for entry in os.scandir(self.watch_dir):
                    if entry.is_file():
                        self._seen.add(entry.name)
        except Exception as exc:
            log(f"[ReceiptWatcher] Could not scan {self.watch_dir}: {exc}")

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._record_existing()
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="ReceiptWatcher", daemon=True)
        self._thread.start()
        log(f"Receipt Watcher active: {self.watch_dir} (case-sensitive rules)")

    def stop(self):
        self._stop.set()

    def subscribe(self):
        q = queue.Queue(maxsize=32)
        with self._lock:
            self._clients.add(q)
            while self._pending:
                try:
                    q.put_nowait(("new-receipt", self._pending.popleft()))
                except queue.Full:
                    break
        return q

    def unsubscribe(self, q):
        with self._lock:
            self._clients.discard(q)

    def status(self):
        with self._lock:
            return {
                "ok": True,
                "watchDir": str(self.watch_dir),
                "clients": len(self._clients),
                "rules": list(_RECEIPT_BUILTIN_RULES),
            }

    def get_receipt(self, rid):
        with self._lock:
            info = self._receipts.get(str(rid or ""))
            if not info:
                return None
            return dict(info)

    def delete_receipt(self, rid):
        rid = str(rid or "")
        with self._lock:
            info = self._receipts.pop(rid, None)
        if not info:
            return False, None, "Receipt not found"
        target = Path(info["fullPath"]).resolve()
        if not target.is_relative_to(self.watch_dir) or target.suffix.lower() != ".pdf":
            return False, info["name"], "Blocked unsafe path"
        try:
            target.unlink()
        except FileNotFoundError:
            pass
        except Exception as exc:
            with self._lock:
                self._receipts[rid] = info
            return False, info["name"], str(exc)
        log(f"Deleted printed receipt: {info['name']}")
        return True, info["name"], ""

    def _broadcast(self, event_name, payload):
        with self._lock:
            if not self._clients:
                self._pending.append(payload)
                return
            dead = []
            for q in self._clients:
                try:
                    q.put_nowait((event_name, payload))
                except queue.Full:
                    dead.append(q)
            for q in dead:
                self._clients.discard(q)

    def scan_once(self):
        if not self.watch_dir.exists():
            return
        try:
            entries = list(os.scandir(self.watch_dir))
        except Exception:
            return
        templates = read_templates().get("templates", [])
        for entry in entries:
            name = entry.name
            if name in self._seen:
                continue
            try:
                if not entry.is_file():
                    continue
                st = entry.stat()
            except Exception:
                continue
            if not name.lower().endswith(".pdf") or _RECEIPT_IGNORE_EXT_RE.search(name):
                continue
            rule = match_receipt_rule(name, templates)
            if not rule:
                self._seen.add(name)
                continue
            last_size, same_count = self._stabilizing.get(name, (-1, 0))
            if st.st_size > 0 and st.st_size == last_size:
                same_count += 1
            else:
                same_count = 0
            if same_count >= 1:
                self._stabilizing.pop(name, None)
                self._seen.add(name)
                rid = f"r_{int(time.time() * 1000)}_{random.randint(10000, 99999)}"
                full_path = str(Path(entry.path).resolve())
                info = {
                    "id": rid,
                    "name": name,
                    "fullPath": full_path,
                    "ruleLabel": rule["label"],
                    "ts": time.time(),
                }
                with self._lock:
                    self._receipts[rid] = info
                    while len(self._receipts) > 100:
                        self._receipts.popitem(last=False)
                log(f"[Receipt Match] {name} ({rule['label']})")
                self._broadcast("new-receipt", {"id": rid, "name": name, "ruleLabel": rule["label"]})
            else:
                self._stabilizing[name] = (st.st_size, same_count)

    def _loop(self):
        while not self._stop.is_set():
            try:
                self.scan_once()
            except Exception as exc:
                log(f"[ReceiptWatcher] scan error: {exc}")
            self._stop.wait(1.0)


def _atomic_write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_path, path)


def read_templates():
    with _TEMPLATES_LOCK:
        if not TEMPLATES_FILE.exists():
            return {"templates": [], "defaultId": None}
        try:
            data = json.loads(TEMPLATES_FILE.read_text(encoding="utf-8"))
        except Exception:
            return {"templates": [], "defaultId": None}
        if not isinstance(data, dict) or not isinstance(data.get("templates"), list):
            return {"templates": [], "defaultId": None}
        default_id = data.get("defaultId")
        if default_id is not None and not isinstance(default_id, str):
            default_id = None
        return {"templates": data["templates"], "defaultId": default_id}


def write_templates(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("templates"), list):
        raise ValueError("Invalid templates payload")
    templates = payload["templates"]
    if len(templates) > 200:
        raise ValueError("Too many templates")
    default_id = payload.get("defaultId")
    if default_id is not None and not isinstance(default_id, str):
        default_id = None
    clean = {"templates": templates, "defaultId": default_id}
    with _TEMPLATES_LOCK:
        _atomic_write_json(TEMPLATES_FILE, clean)
        with _STATIC_CACHE_LOCK:
            _STATIC_CACHE.pop(str(TEMPLATES_FILE.resolve()), None)
    return clean


def _get_static_entry(target):
    st = target.stat()
    key = str(target)
    stamp = (st.st_mtime_ns, st.st_size)
    with _STATIC_CACHE_LOCK:
        cached = _STATIC_CACHE.get(key)
        if cached and cached["stamp"] == stamp:
            return cached
    raw = target.read_bytes()
    etag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
    last_mod = email.utils.formatdate(st.st_mtime, usegmt=True)
    entry = {
        "stamp": stamp,
        "raw": raw,
        "gz": None,
        "etag": etag,
        "last_mod": last_mod,
        "mtime_sec": int(st.st_mtime),
    }
    if st.st_size <= 4 * 1024 * 1024:
        with _STATIC_CACHE_LOCK:
            if len(_STATIC_CACHE) >= _STATIC_CACHE_MAX_ENTRIES:
                _STATIC_CACHE.clear()
            _STATIC_CACHE[key] = entry
    return entry


def _get_gzipped(entry):
    if entry["gz"] is not None:
        return entry["gz"]
    gz = gzip.compress(entry["raw"], compresslevel=6)
    entry["gz"] = gz
    return gz


def _content_disposition_header(filename):
    clean = re.sub(r'[\r\n]+', ' ', str(filename or "file")).strip() or "file"
    ascii_fallback = re.sub(r'["\\]', '_', clean).encode("ascii", errors="replace").decode("ascii")
    utf8_quoted = urllib.parse.quote(clean, safe="")
    return f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{utf8_quoted}'


def get_pc_shares_meta():
    with _META_LOCK:
        PC_SHARES_DIR.mkdir(parents=True, exist_ok=True)
        mtime = PC_SHARES_META_FILE.stat().st_mtime_ns if PC_SHARES_META_FILE.exists() else None
        if _META_CACHE["mtime"] == mtime and _META_CACHE["data"] is not None:
            return {k: dict(v) for k, v in _META_CACHE["data"].items()}

        meta = {}
        if PC_SHARES_META_FILE.exists():
            try:
                loaded = json.loads(PC_SHARES_META_FILE.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    meta = loaded
            except Exception:
                meta = {}
        changed = False
        # Remove files that no longer exist on disk
        for code, item in list(meta.items()):
            dp = item.get("disk_path")
            if not dp or not Path(dp).exists():
                meta.pop(code, None)
                changed = True
        # Auto-index any existing files on disk
        if PC_SHARES_DIR.exists():
            for p in PC_SHARES_DIR.iterdir():
                if p.is_file() and p.name != "shares_meta.json" and not p.name.startswith(".shares_meta.json."):
                    if "_" in p.name:
                        parts = p.name.split("_", 1)
                        code = parts[0].upper()
                        raw_name = parts[1]
                    else:
                        code = str(random.randint(100000, 999999))
                        raw_name = p.name
                        safe_name = re.sub(r'[^\w.\-]+', '_', raw_name)
                        new_path = PC_SHARES_DIR / f"{code}_{safe_name}"
                        try:
                            p.rename(new_path)
                            p = new_path
                            raw_name = safe_name
                            send_windows_toast("📤 PC to Phone Share Ready", f"{raw_name} -> #{code} (Local Wi-Fi)")
                        except Exception:
                            pass
                    if code not in meta:
                        try:
                            mtime_str = datetime.datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
                        except Exception:
                            mtime_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                        meta[code] = {
                            "code": code,
                            "name": raw_name,
                            "size": p.stat().st_size,
                            "created_at": mtime_str,
                            "downloads": 0,
                            "disk_path": str(p.resolve()),
                            "cloud_url": "",
                            "local_url": "",
                            "storage": "local",
                            "storage_path": f"pc_shares/{code}/{raw_name}"
                        }
                        changed = True
        if changed:
            save_pc_shares_meta(meta)
        else:
            _META_CACHE["mtime"] = mtime
            _META_CACHE["data"] = {k: dict(v) for k, v in meta.items()}
        return {k: dict(v) for k, v in meta.items()}


def save_pc_shares_meta(meta):
    with _META_LOCK:
        try:
            _atomic_write_json(PC_SHARES_META_FILE, meta)
            _META_CACHE["mtime"] = PC_SHARES_META_FILE.stat().st_mtime_ns
            _META_CACHE["data"] = {k: dict(v) for k, v in meta.items()}
        except Exception as e:
            log(f"Warning: Failed to save shares_meta.json: {e}")


def record_share_download(code):
    code = (code or "").strip().upper()
    if not code:
        return 0
    with _META_LOCK:
        meta = get_pc_shares_meta()
        if code in meta:
            meta[code]["downloads"] = meta[code].get("downloads", 0) + 1
            save_pc_shares_meta(meta)
            log(f"📥 Download recorded for PC Share #{code} (Total downloads: {meta[code]['downloads']})")
            return meta[code]["downloads"]
    return 0


def delete_pc_share(code, agent_ref=None):
    code = (code or "").strip().upper()
    if not code or not re.match(r'^[A-Z0-9]{4,12}$', code):
        return False
    with _META_LOCK:
        meta = get_pc_shares_meta()
        share = meta.get(code)

        # 1. Delete from local disk
        if share and share.get("disk_path") and Path(share["disk_path"]).exists():
            try:
                Path(share["disk_path"]).unlink(missing_ok=True)
            except Exception as e:
                log(f"Warning: could not delete file {share['disk_path']}: {e}")
        for p in PC_SHARES_DIR.glob(f"{code}_*"):
            try:
                p.unlink(missing_ok=True)
            except Exception:
                pass

        # 3. Clean from memory & meta before network cleanup so lock stays brief? Remove now:
        meta.pop(code, None)
        save_pc_shares_meta(meta)

    # 2. Delete from Supabase Storage & Job record if agent_ref is online
    if agent_ref and getattr(agent_ref, "sb_url", None):
        try:
            agent_ref.ensure_token()
            storage_path = share.get("storage_path") if share else ""
            if not storage_path and share:
                safe_fn = re.sub(r'[^\w.\-]+', '_', share.get('name', 'file'))
                storage_path = f"pc_shares/{code}/{safe_fn}"
            if storage_path:
                encoded_storage = urllib.parse.quote(storage_path, safe="/")
                del_url = f"{agent_ref.sb_url}/storage/v1/object/jobs/{encoded_storage}"
                del_req = urllib.request.Request(
                    del_url,
                    headers={
                        "apikey": agent_ref.anon_key,
                        "Authorization": f"Bearer {agent_ref.access_token}"
                    },
                    method="DELETE"
                )
                try:
                    with urllib.request.urlopen(del_req, timeout=10) as _:
                        pass
                except Exception:
                    pass
            like_pat = urllib.parse.quote(f"PC_SHARE#{code}%", safe="")
            agent_ref.api_request(
                "PATCH",
                f"/rest/v1/jobs?note=like.{like_pat}",
                body={"file_deleted": True, "status": "cancelled"}
            )
        except Exception as e:
            log(f"Warning: Cloud cleanup for #{code} failed: {e}")

    log(f"🗑️ PC Share #{code} deleted")
    return True


def delete_all_pc_shares(agent_ref=None):
    with _META_LOCK:
        codes = list(get_pc_shares_meta().keys())
    for code in codes:
        delete_pc_share(code, agent_ref=agent_ref)
    save_pc_shares_meta({})
    log("🗑️ All PC Shares deleted")
    return True


class CyberPrintHTTPServer(http.server.ThreadingHTTPServer):
    request_queue_size = 64
    allow_reuse_address = True
    daemon_threads = True


class DropHttpHandler(http.server.BaseHTTPRequestHandler):
    agent_ref = None
    protocol_version = "HTTP/1.1"

    def setup(self):
        super().setup()
        try:
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass

    def log_message(self, format, *args):
        pass  # Quiet HTTP handler logs

    def _allowed_origins(self):
        port = self.agent_ref.http_port if (self.agent_ref and self.agent_ref.http_port) else 8085
        lan_ip = self.agent_ref.lan_ip if (self.agent_ref and self.agent_ref.lan_ip) else get_lan_ip()
        return {
            "https://cyberphantomxpert.github.io",
            f"http://127.0.0.1:{port}",
            f"http://localhost:{port}",
            f"http://{lan_ip}:{port}",
        }

    def _is_loopback(self):
        return self.client_address[0] in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def _require_operator_guard(self):
        origin = self.headers.get("Origin", "")
        allowed = self._allowed_origins()
        if origin and origin not in allowed:
            if self.command in ("POST", "PUT", "DELETE"):
                self.close_connection = True
            self._json({"ok": False, "error": "Origin not allowed"}, 403)
            return False
        if not origin and not self._is_loopback():
            if self.command in ("POST", "PUT", "DELETE"):
                self.close_connection = True
            self._json({"ok": False, "error": "Local PC or allowed origin required"}, 403)
            return False
        return True

    def send_cors_headers(self, restrict_origin=False):
        origin = self.headers.get("Origin", "")
        if restrict_origin and origin in self._allowed_origins():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        elif not restrict_origin:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self._handle_get(is_head=True)

    def _json(self, obj, status=200, is_head=False, restrict_origin=False):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_cors_headers(restrict_origin=restrict_origin)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not is_head:
            self.wfile.write(body)

    def _etag_matches(self, etag):
        inm = self.headers.get("If-None-Match", "")
        if not inm:
            return False
        for tag in inm.split(","):
            t = tag.strip()
            if t == "*" or t == etag or t == f"W/{etag}":
                return True
        return False

    def _not_modified_since(self, mtime_sec):
        ims = self.headers.get("If-Modified-Since", "")
        if not ims:
            return False
        try:
            ims_dt = email.utils.parsedate_to_datetime(ims)
            if ims_dt.tzinfo is None:
                ims_dt = ims_dt.replace(tzinfo=datetime.timezone.utc)
            return mtime_sec <= int(ims_dt.timestamp())
        except Exception:
            return False

    def _serve_static_file(self, target, ctype, query, is_head=False):
        entry = _get_static_entry(target)
        lower_name = target.name.lower()
        lower_ext = target.suffix.lower()
        is_html_or_sw = lower_ext == ".html" or lower_name == "sw.js"
        has_version = bool(urllib.parse.parse_qs(query).get("v"))
        if is_html_or_sw:
            cache_control = "no-cache"
        elif has_version:
            cache_control = "public, max-age=31536000, immutable"
        else:
            cache_control = "public, max-age=300"

        etag = entry["etag"]
        last_mod = entry["last_mod"]
        if self._etag_matches(etag) or (not self.headers.get("If-None-Match") and self._not_modified_since(entry["mtime_sec"])):
            self.send_response(304)
            self.send_cors_headers()
            self.send_header("ETag", etag)
            self.send_header("Last-Modified", last_mod)
            self.send_header("Cache-Control", cache_control)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        base_ctype = ctype.split(";", 1)[0].strip().lower()
        accept_enc = self.headers.get("Accept-Encoding", "").lower()
        use_gzip = (
            base_ctype in _COMPRESSIBLE_TYPES
            and "gzip" in accept_enc
            and len(entry["raw"]) >= 512
        )
        payload = _get_gzipped(entry) if use_gzip else entry["raw"]

        self.send_response(200)
        self.send_cors_headers()
        self.send_header("Content-Type", ctype)
        self.send_header("ETag", etag)
        self.send_header("Last-Modified", last_mod)
        self.send_header("Cache-Control", cache_control)
        if base_ctype in _COMPRESSIBLE_TYPES:
            self.send_header("Vary", "Accept-Encoding")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if not is_head:
            self.wfile.write(payload)

    def find_share(self, code):
        code = (code or "").strip().upper()
        if not code:
            return None
        meta = get_pc_shares_meta()
        if code in meta:
            rec = dict(meta[code])
            lan_ip = self.agent_ref.lan_ip if (self.agent_ref and self.agent_ref.lan_ip) else get_lan_ip()
            port = self.agent_ref.http_port if (self.agent_ref and self.agent_ref.http_port) else 8085
            rec["local_url"] = f"http://{lan_ip}:{port}/api/pc-share-download/{code}"
            if not rec.get("url"):
                rec["url"] = rec.get("cloud_url") or rec["local_url"]
            return rec
        return None

    def do_GET(self):
        self._handle_get(is_head=False)

    def _handle_get(self, is_head=False):
        raw_path, _, query = self.path.partition("?")
        path = raw_path.rstrip("/")
        if path in ("", "/drop", "/index", "/drop.html", "/index.html"):
            target_file = _ROOT_DIR / "index.html"
            if not target_file.exists():
                target_file = Path(__file__).resolve().parent / "index.html"
            if target_file.exists():
                self._serve_static_file(target_file.resolve(), "text/html; charset=utf-8", query, is_head=is_head)
            else:
                self.send_error(404, "index.html not found")
            return

        if path in ("/api/ip", "/api/info"):
            self._json({
                "ip": self.agent_ref.lan_ip if self.agent_ref else get_lan_ip(),
                "port": self.agent_ref.http_port if self.agent_ref else 8085,
                "printer": self.agent_ref.printer_name if self.agent_ref else "",
                "status": "online"
            }, is_head=is_head)
            return

        if path == "/api/templates":
            if not self._require_operator_guard():
                return
            self._json(read_templates(), is_head=is_head, restrict_origin=True)
            return

        if path == "/api/receipt-status":
            if not self._require_operator_guard():
                return
            watcher = getattr(self.agent_ref, "receipt_watcher", None)
            if not watcher:
                self._json({"ok": False, "error": "Watcher unavailable"}, status=503, is_head=is_head, restrict_origin=True)
                return
            self._json(watcher.status(), is_head=is_head, restrict_origin=True)
            return

        if path == "/api/receipt":
            if not self._require_operator_guard():
                return
            watcher = getattr(self.agent_ref, "receipt_watcher", None)
            rid = urllib.parse.parse_qs(query).get("id", [""])[0] if query else ""
            info = watcher.get_receipt(rid) if watcher else None
            if not info:
                self._json({"ok": False, "error": "Receipt not found"}, status=404, is_head=is_head, restrict_origin=True)
                return
            fpath = Path(info["fullPath"]).resolve()
            if not fpath.is_relative_to(watcher.watch_dir) or not fpath.exists() or not fpath.is_file():
                self._json({"ok": False, "error": "Receipt file missing"}, status=404, is_head=is_head, restrict_origin=True)
                return
            size = fpath.stat().st_size
            self.send_response(200)
            self.send_cors_headers(restrict_origin=True)
            self.send_header("Content-Type", "application/pdf")
            self.send_header("Content-Disposition", _content_disposition_header(info["name"]).replace("attachment;", "inline;"))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(size))
            self.end_headers()
            if not is_head:
                with open(fpath, "rb") as f:
                    shutil.copyfileobj(f, self.wfile, length=64 * 1024)
            return

        if path == "/api/receipt-events":
            if not self._require_operator_guard():
                return
            watcher = getattr(self.agent_ref, "receipt_watcher", None)
            if is_head:
                self.send_response(200 if watcher else 503)
                self.send_cors_headers(restrict_origin=True)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if not watcher:
                self._json({"ok": False, "error": "Watcher unavailable"}, status=503, restrict_origin=True)
                return
            self.close_connection = True
            self.send_response(200)
            self.send_cors_headers(restrict_origin=True)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            sub = watcher.subscribe()
            try:
                self.wfile.write(b": connected\n\n")
                self.wfile.flush()
                while True:
                    try:
                        ev_name, payload = sub.get(timeout=15)
                        msg = f"event: {ev_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")
                        self.wfile.write(msg)
                        self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": ping\n\n")
                        self.wfile.flush()
            except Exception:
                pass
            finally:
                watcher.unsubscribe(sub)
            return

        if path == "/api/open-downloads":
            if not self._require_operator_guard():
                return
            if is_head:
                self._json({"ok": True}, is_head=True, restrict_origin=True)
                return
            try:
                os.startfile(str(self.agent_ref.downloads_dir))
                self._json({"ok": True}, restrict_origin=True)
            except Exception as e:
                self._json({"ok": False, "error": str(e)}, status=500, restrict_origin=True)
            return

        if path in ("/api/pc-shares", "/api/pc-share-list"):
            meta = get_pc_shares_meta()
            lan_ip = self.agent_ref.lan_ip if (self.agent_ref and self.agent_ref.lan_ip) else get_lan_ip()
            port = self.agent_ref.http_port if (self.agent_ref and self.agent_ref.http_port) else 8085
            shares_list = []
            total_downloads = 0
            for code, item in meta.items():
                total_downloads += item.get("downloads", 0)
                item_copy = dict(item)
                item_copy["local_url"] = f"http://{lan_ip}:{port}/api/pc-share-download/{code}"
                if not item_copy.get("url"):
                    item_copy["url"] = item_copy.get("cloud_url") or item_copy["local_url"]
                item_copy["storage"] = item.get("storage", "cloud" if item.get("cloud_url") else "local")
                shares_list.append(item_copy)
            shares_list.sort(key=lambda x: x.get("created_at", ""), reverse=True)
            self._json({
                "ok": True,
                "total_sent": len(shares_list),
                "total_downloads": total_downloads,
                "shares": shares_list
            }, is_head=is_head)
            return

        if path in ("/api/pc-share-download-ping", "/api/pc-share-download-count"):
            code = ""
            if query:
                qs = urllib.parse.parse_qs(query)
                code = qs.get("code", [""])[0].strip().upper()
            new_count = record_share_download(code) if not is_head else 0
            self._json({"ok": True, "code": code, "downloads": new_count}, is_head=is_head)
            return

        if path in ("/api/get-share", "/api/pc-share-info"):
            code = ""
            if query:
                qs = urllib.parse.parse_qs(query)
                code = qs.get("code", [""])[0].strip().upper()
            share = self.find_share(code)
            if share:
                self._json({"ok": True, "file": share}, is_head=is_head)
            else:
                self._json({"ok": False, "error": "Share not found"}, status=404, is_head=is_head)
            return

        if path.startswith("/api/pc-share-download/"):
            code = path.replace("/api/pc-share-download/", "", 1).strip().upper()
            if not re.match(r'^[A-Z0-9]{4,12}$', code):
                self.send_error(400, "Invalid share code")
                return
            share = self.find_share(code)
            if share and Path(share.get("disk_path", "")).exists():
                file_path = Path(share["disk_path"])
                if not is_head:
                    record_share_download(code)
                file_size = file_path.stat().st_size
                fn = share["name"]
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Disposition", _content_disposition_header(fn))
                self.send_header("Content-Length", str(file_size))
                self.end_headers()
                if not is_head:
                    with open(file_path, "rb") as f:
                        shutil.copyfileobj(f, self.wfile, length=64 * 1024)
                return
            else:
                self.send_error(404, "Shared file not found")
                return

        # Serve static project files (e.g. index.html, admin.html, tools.html, config.js)
        clean_rel = urllib.parse.unquote(path.lstrip("/"))
        if clean_rel:
            root_dir = _ROOT_DIR
            target = (root_dir / clean_rel).resolve()
            if target.is_relative_to(root_dir) and target.exists() and target.is_file():
                lower_name = target.name.lower()
                lower_ext = target.suffix.lower()
                # Strictly block hidden files, .env, scripts, databases, logs, and sensitive configs
                if (
                    lower_name.startswith(".")
                    or lower_name in ("config.json", "agent.log", "agent.log.1", "agent.pid", "shares_meta.json", "usage.json")
                    or lower_ext in (".env", ".py", ".pyc", ".bat", ".cmd", ".ps1", ".sql", ".log", ".pid")
                ):
                    self.send_error(403, "Access denied")
                    return

                ext_map = {
                    ".html": "text/html; charset=utf-8",
                    ".js": "application/javascript; charset=utf-8",
                    ".json": "application/json; charset=utf-8",
                    ".css": "text/css; charset=utf-8",
                    ".png": "image/png",
                    ".jpg": "image/jpeg",
                    ".jpeg": "image/jpeg",
                    ".gif": "image/gif",
                    ".webp": "image/webp",
                    ".svg": "image/svg+xml",
                    ".ico": "image/x-icon",
                    ".woff": "font/woff",
                    ".woff2": "font/woff2",
                    ".ttf": "font/ttf",
                    ".wasm": "application/wasm",
                    ".pdf": "application/pdf",
                }
                if lower_ext not in ext_map:
                    self.send_error(403, "Access denied")
                    return

                # For JSON files, only allow public manifest, animation, and receipt template files
                if lower_ext == ".json" and lower_name not in (
                    "manifest.json",
                    "manifest-admin.json",
                    "printer-printing.json",
                    "receipt-templates.json",
                ):
                    self.send_error(403, "Access denied")
                    return

                ctype = ext_map[lower_ext]
                self._serve_static_file(target, ctype, query, is_head=is_head)
                return

        self.send_error(404, "Endpoint not found")

    def smart_paper_request(self, path):
        # Local PC only; verify the operator's Supabase session against the
        # configured account before accepting any document or print request.
        try:
            if not self._is_loopback():
                self.close_connection = True
                self._json({"ok": False, "error": "Local PC only"}, 403, restrict_origin=True)
                return
            auth = self.headers.get("Authorization", "")
            if not auth.startswith("Bearer ") or len(auth) > 8192:
                self.close_connection = True
                self._json({"ok": False, "error": "Operator login required"}, 401, restrict_origin=True)
                return
            agent = self.agent_ref
            origin = self.headers.get("Origin", "")
            allowed = self._allowed_origins()
            if origin and origin not in allowed:
                self.close_connection = True
                self._json({"ok": False, "error": "Origin not allowed"}, 403, restrict_origin=True)
                return
            preview = path == "/api/smart-paper/capabilities"
            if not preview and path != "/api/smart-paper/print":
                self.close_connection = True
                self.send_error(404)
                return
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= (4096 if preview else 32 * 1024 * 1024):
                self.close_connection = True
                raise ValueError("Invalid request size")
            try:
                agent.verify_operator(auth, preview)
            except Exception:
                self.close_connection = True
                self._json({"ok": False, "error": "Operator authentication failed"}, 403, restrict_origin=True)
                return
            self.connection.settimeout(30)
            data = json.loads(self.rfile.read(length))
            result = agent.smart_paper(data, not preview)
            self._json(result, 200 if result.get("ok") else 400, restrict_origin=True)
        except Exception as exc:
            self.close_connection = True
            self._json({"ok": False, "error": str(exc)}, 400, restrict_origin=True)

    def _handle_delete_routes(self, path, query, content_length):
        if path in ("/api/pc-shares-delete-all", "/api/pc-shares/delete-all"):
            if not self._require_operator_guard():
                return True
            if content_length > 0:
                self.rfile.read(content_length)
            delete_all_pc_shares(self.agent_ref)
            self._json({
                "ok": True,
                "message": "All PC shared files deleted",
                "total_sent": 0,
                "total_downloads": 0,
                "shares": []
            }, restrict_origin=True)
            return True

        if path in ("/api/pc-share-delete", "/api/pc-shares/delete"):
            if not self._require_operator_guard():
                return True
            body = self.rfile.read(content_length) if content_length > 0 else b""
            code = ""
            if query:
                qs = urllib.parse.parse_qs(query)
                code = qs.get("code", [""])[0].strip().upper()
            if not code and body:
                try:
                    data = json.loads(body.decode("utf-8"))
                    code = data.get("code", "").strip().upper()
                except Exception:
                    pass
            success = delete_pc_share(code, self.agent_ref)
            meta = get_pc_shares_meta()
            total_downloads = sum(s.get("downloads", 0) for s in meta.values())
            self._json({
                "ok": success,
                "deleted": code,
                "total_sent": len(meta),
                "total_downloads": total_downloads
            }, restrict_origin=True)
            return True
        return False

    def do_POST(self):
        raw_path, _, query = self.path.partition("?")
        path = raw_path
        if path.startswith("/api/smart-paper/"):
            self.smart_paper_request(path)
            return
        log(f"do_POST received path: {path}")
        content_type = self.headers.get("Content-Type", "")
        try:
            content_length = int(self.headers.get("Content-Length", 0))
        except Exception:
            content_length = 0

        if self._handle_delete_routes(path, query, content_length):
            return

        if path == "/api/receipt/delete":
            if not self._require_operator_guard():
                return
            watcher = getattr(self.agent_ref, "receipt_watcher", None)
            rid = urllib.parse.parse_qs(query).get("id", [""])[0].strip() if query else ""
            raw_body = self.rfile.read(content_length) if 0 < content_length <= 65536 else b""
            if not rid and raw_body:
                try:
                    rid = str(json.loads(raw_body.decode("utf-8")).get("id", "")).strip()
                except Exception:
                    pass
            if not watcher or not rid:
                self._json({"ok": False, "error": "Invalid receipt id"}, status=400, restrict_origin=True)
                return
            ok, fname, err = watcher.delete_receipt(rid)
            if not ok:
                status_code = 404 if err == "Receipt not found" else 400
                self._json({"ok": False, "error": err, "name": fname}, status=status_code, restrict_origin=True)
                return
            self._json({"ok": True, "deleted": rid, "name": fname}, restrict_origin=True)
            return

        if path == "/api/templates":
            if not self._require_operator_guard():
                return
            if content_length <= 0 or content_length > 1024 * 1024:
                self.close_connection = True
                self._json({"ok": False, "error": "Invalid templates payload size"}, status=400, restrict_origin=True)
                return
            try:
                payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
                saved = write_templates(payload)
                self._json({"ok": True, **saved}, restrict_origin=True)
            except Exception as exc:
                self._json({"ok": False, "error": str(exc)}, status=400, restrict_origin=True)
            return

        if content_length <= 0 or content_length > 500 * 1024 * 1024:
            self.close_connection = True
            self._json({"error": "Invalid content length (max 500MB)"}, status=400)
            return

        try:
            self.connection.settimeout(300)
        except Exception:
            pass

        buf = bytearray(content_length)
        view = memoryview(buf)
        got = 0
        while got < content_length:
            n = self.rfile.readinto(view[got:got + 65536])
            if not n:
                break
            got += n
        body = buf if got == content_length else buf[:got]

        if path == "/upload":
            files = parse_multipart(body, content_type)
            if not files:
                self._json({"error": "No file detected in upload"}, status=400)
                return

            saved_files = []
            for f in files:
                fn = f["filename"]
                safe_fn = re.sub(r'[^\w.\-]+', '_', fn)
                timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
                save_name = f"{timestamp}_{safe_fn}"
                out_path = self.agent_ref.downloads_dir / save_name
                out_path.write_bytes(f["data"])
                saved_files.append(save_name)
                log(f"📥 File Drop: saved '{save_name}' ({len(f['data'])} bytes) to downloads/")

            count = len(saved_files)
            summary = saved_files[0] if count == 1 else f"{count} files"
            send_windows_toast("Mobile File Drop 📥", f"{summary} received from mobile and saved to Downloads.")
            if winsound:
                try:
                    winsound.MessageBeep(winsound.MB_ICONASTERISK)
                except Exception:
                    pass

            self._json({"ok": True, "files": saved_files})
            return

        if path == "/local-print-upload":
            files = parse_multipart(body, content_type)
            if not files:
                self._json({"error": "No file in local print upload"}, status=400)
                return

            f = files[0]
            job_id = None
            if "?" in self.path:
                qs = urllib.parse.parse_qs(self.path.split("?")[1])
                job_id = qs.get("id", [None])[0]

            raw_name = f["filename"]
            safe_name = re.sub(r'[^\w.\-]+', '_', raw_name)
            target_name = f"{job_id}_{safe_name}" if job_id else safe_name
            target_path = self.agent_ref.tmp_dir / target_name
            target_path.write_bytes(f["data"])
            log(f"💻 Local Print Upload: saved '{target_name}' ({len(f['data'])} bytes) to tmp/")

            self._json({"ok": True, "file_path": f"local://{target_name}"})
            return

        if path == "/api/pc-share-upload":
            files = parse_multipart(body, content_type)
            if not files:
                self._json({"error": "No file in share upload"}, status=400)
                return

            code = ""
            local_only = False
            skip_cloud = False
            if "?" in self.path:
                qs = urllib.parse.parse_qs(self.path.split("?")[1])
                code = qs.get("code", [""])[0].strip().upper()
                local_only = qs.get("local_only", ["0"])[0] in ("1", "true", "True") or qs.get("no_cloud", ["0"])[0] in ("1", "true", "True")
                skip_cloud = qs.get("skip_cloud", ["0"])[0] in ("1", "true", "True")
            if not code:
                code = str(random.randint(100000, 999999))

            f = files[0]
            raw_name = f["filename"]
            safe_name = re.sub(r'[^\w.\-]+', '_', raw_name).strip('._')
            if not safe_name:
                safe_name = f"file_{code}"
            shares_dir = Path(__file__).parent / "pc_shares"
            shares_dir.mkdir(parents=True, exist_ok=True)
            target_path = shares_dir / f"{code}_{safe_name}"
            target_path.write_bytes(f["data"])

            lan_ip = self.agent_ref.lan_ip if (self.agent_ref and self.agent_ref.lan_ip) else get_lan_ip()
            port = self.agent_ref.http_port if (self.agent_ref and self.agent_ref.http_port) else 8085
            local_download_url = f"http://{lan_ip}:{port}/api/pc-share-download/{code}"

            cloud_download_url = ""
            storage_path = ""
            storage_type = "local" if local_only else "cloud"

            if not local_only and not skip_cloud and self.agent_ref and self.agent_ref.sb_url:
                try:
                    self.agent_ref.ensure_token()
                    storage_path = f"pc_shares/{code}/{safe_name}"
                    encoded_storage_path = urllib.parse.quote(storage_path, safe="/")
                    up_url = f"{self.agent_ref.sb_url}/storage/v1/object/jobs/{encoded_storage_path}"
                    up_req = urllib.request.Request(
                        up_url,
                        data=f["data"],
                        headers={
                            "apikey": self.agent_ref.anon_key,
                            "Authorization": f"Bearer {self.agent_ref.access_token}",
                            "Content-Type": "application/octet-stream",
                            "x-upsert": "false"
                        },
                        method="POST"
                    )
                    with urllib.request.urlopen(up_req, timeout=30) as up_res:
                        pass

                    sign_url = f"{self.agent_ref.sb_url}/storage/v1/object/sign/jobs/{encoded_storage_path}"
                    sign_payload = json.dumps({"expiresIn": 86400 * 7}).encode("utf-8")
                    sign_req = urllib.request.Request(
                        sign_url,
                        data=sign_payload,
                        headers={
                            "apikey": self.agent_ref.anon_key,
                            "Authorization": f"Bearer {self.agent_ref.access_token}",
                            "Content-Type": "application/json"
                        },
                        method="POST"
                    )
                    with urllib.request.urlopen(sign_req, timeout=15) as sign_res:
                        s_data = json.loads(sign_res.read().decode("utf-8"))
                        if "signedURL" in s_data:
                            cloud_download_url = f"{self.agent_ref.sb_url}/storage/v1{s_data['signedURL']}"
                            log(f"☁️ Cloud Signed URL created for PC Share #{code}")
                except Exception as e:
                    log(f"Warning: Cloud upload for share #{code} failed: {e}")
            elif local_only:
                log(f"⚡ Local-Only PC Share #{code} '{raw_name}' created (Zero Cloud Storage used)")

            # Register lightweight job record in Supabase DB for code lookup unless skipped
            if not skip_cloud and self.agent_ref and getattr(self.agent_ref, "sb_url", None):
                try:
                    self.agent_ref.api_request(
                        "POST",
                        "/rest/v1/jobs",
                        body={
                            "id": str(uuid.uuid4()),
                            "file_name": raw_name,
                            "file_path": storage_path if cloud_download_url else f"local://{code}_{safe_name}",
                            "file_type": "application/octet-stream",
                            "page_count": 1,
                            "copies": 1,
                            "color_mode": "bw",
                            "status": "pending",
                            "customer_name": "PC_TO_MOBILE",
                            "note": f"PC_SHARE#{code}#{cloud_download_url or ('local://' + local_download_url)}"
                        }
                    )
                except Exception as db_ex:
                    log(f"Warning: PC Share DB insert failed #{code}: {db_ex}")

            # Also record in persistent shares_meta.json
            meta = get_pc_shares_meta()
            meta[code] = {
                "code": code,
                "name": raw_name,
                "size": len(f["data"]),
                "created_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "downloads": 0,
                "cloud_url": cloud_download_url,
                "local_url": local_download_url,
                "url": cloud_download_url or local_download_url,
                "storage": storage_type,
                "disk_path": str(target_path),
                "storage_path": storage_path if cloud_download_url else ""
            }
            save_pc_shares_meta(meta)
            log(f"📤 PC to Mobile Share created: #{code} '{raw_name}' ({len(f['data'])} bytes) [{storage_type.upper()}]")

            self._json({
                "ok": True,
                "code": code,
                "url": cloud_download_url or local_download_url,
                "cloud_url": cloud_download_url,
                "local_url": local_download_url,
                "storage": storage_type,
                "name": raw_name,
                "size": len(f["data"])
            })
            return

        self.send_error(404, "Endpoint not found")

    def do_DELETE(self):
        raw_path, _, query = self.path.partition("?")
        try:
            content_length = int(self.headers.get("Content-Length", 0))
        except Exception:
            content_length = 0
        if self._handle_delete_routes(raw_path, query, content_length):
            return
        self.send_error(405, "Method Not Allowed")


def send_windows_toast(title, message):
    """Sends a native Windows 10/11 Toast notification asynchronously and securely."""
    try:
        t_clean = re.sub(r'[\r\n\t]+', ' ', str(title))[:64].strip()
        m_clean = re.sub(r'[\r\n\t]+', ' ', str(message))[:128].strip()
        t_b64 = base64.b64encode(t_clean.encode('utf-8', errors='ignore')).decode('ascii')
        m_b64 = base64.b64encode(m_clean.encode('utf-8', errors='ignore')).decode('ascii')
        ps_cmd = (
            "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; "
            "$template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02); "
            "$nodes = $template.GetElementsByTagName('text'); "
            f"$t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('{t_b64}')); "
            f"$m = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('{m_b64}')); "
            "$nodes.Item(0).AppendChild($template.CreateTextNode($t)) | Out-Null; "
            "$nodes.Item(1).AppendChild($template.CreateTextNode($m)) | Out-Null; "
            "$toast = [Windows.UI.Notifications.ToastNotification]::new($template); "
            "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('CyberPrint Pay').Show($toast);"
        )
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        subprocess.Popen(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_cmd],
            creationflags=flags
        )
    except Exception:
        pass


def is_duplex_job(job):
    """Returns True when job.note requests double-sided (DUPLEX) printing."""
    if not isinstance(job, dict):
        return False
    return "DUPLEX" in str(job.get("note") or "").upper()


def format_job_specs(job, include_icons=False):
    """Builds a human-readable summary of job print options including duplex."""
    c_lbl = "Rangeen (Color)" if job.get("color_mode") == "color" else "Kala-Safed (B&W)"
    p_range = job.get("page_range")
    r_txt = f" (pages {p_range})" if p_range else ""
    d_txt = " · Double-Sided" if is_duplex_job(job) else ""
    prefix = "📄 " if include_icons else ""
    return f"{prefix}{job.get('page_count')} Page{r_txt} · {job.get('copies')} Copy · {c_lbl} · {job.get('paper_size')}{d_txt}"


class PrintAgent:
    def __init__(self, config_path):
        self.config_path = Path(config_path)
        if not self.config_path.exists():
            raise FileNotFoundError(f"config.json not found at {self.config_path}")

        with open(self.config_path, "r", encoding="utf-8") as f:
            cfg = json.load(f)

        self.sb_url = cfg["supabase_url"].strip().rstrip("/")
        self.anon_key = cfg["anon_key"].strip().strip('"').strip("'")
        self.email = cfg["email"].strip()
        self.password = str(cfg["password"])
        self.poll_seconds = int(cfg.get("poll_seconds", 3))
        self.printer_name = cfg.get("printer", "").strip()
        self.agent_id = cfg.get("agent_id", "counter-pc").strip()
        self.bucket = cfg.get("bucket", "jobs").strip()
        self.retain_minutes = int(cfg.get("retain_minutes", 10))
        self.last_sweep = 0

        # If printer is empty, use the system default printer
        if not self.printer_name:
            try:
                self.printer_name = win32print.GetDefaultPrinter()
            except Exception:
                self.printer_name = ""

        self.tmp_dir = self.config_path.parent / "tmp"
        self.tmp_dir.mkdir(exist_ok=True)
        self.downloads_dir = self.config_path.parent / "downloads"
        self.downloads_dir.mkdir(exist_ok=True)

        default_watch = r"D:\Downloads" if Path(r"D:\Downloads").exists() else str(Path.home() / "Downloads")
        watch_dir = cfg.get("receipt_watch_dir") or os.environ.get("RECEIPT_WATCH_DIR") or default_watch
        self.receipt_watcher = ReceiptWatcher(watch_dir)
        self.http_port = int(cfg.get("http_port", 8085))
        self.lan_ip = get_lan_ip()
        self.httpd = None

        self.access_token = None
        self.refresh_token = None
        self.expires_at = datetime.datetime.min
        self.active_prompt = None
        self.smart_print_lock = threading.Lock()
        self.preview_auth = None

    def verify_operator(self, auth, preview=False):
        # Cache verified operator token briefly (30s, bounded by JWT exp) for both preview and print.
        key = (self.sb_url, self.email, hashlib.sha256(auth.encode()).digest())
        cached = self.preview_auth
        if cached and cached[0] == key and time.monotonic() < cached[1] and time.time() < cached[2]:
            return
        self.preview_auth = None
        req = urllib.request.Request(self.sb_url + "/auth/v1/user",
                                     headers={"apikey": self.anon_key, "Authorization": auth})
        with urllib.request.urlopen(req, timeout=10) as response:
            user = json.load(response)
        if not self.email or str(user.get("email", "")).casefold() != self.email.casefold():
            raise ValueError("Wrong operator account")
        # Expiry only shortens the cache lifetime of an already verified token.
        try:
            payload = auth.split(".")[1]
            expires = int(json.loads(base64.urlsafe_b64decode(payload + "==="))["exp"])
        except (ValueError, IndexError, KeyError, TypeError, OverflowError):
            return
        self.preview_auth = (key, time.monotonic() + 30, expires)

    def start_http_server(self):
        try:
            handler_class = DropHttpHandler
            handler_class.agent_ref = self
            self.httpd = CyberPrintHTTPServer(("0.0.0.0", self.http_port), handler_class)
            srv_thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
            srv_thread.start()
            log(f"Local Drop Server active: http://{self.lan_ip}:{self.http_port}/ (Mobile-to-PC File Drop)")
            if os.environ.get("NO_RECEIPT_WATCHER") != "1" and getattr(self, "receipt_watcher", None):
                self.receipt_watcher.start()
            if os.environ.get("NO_OPEN_BROWSER") != "1":
                admin_url = f"http://127.0.0.1:{self.http_port}/admin.html"
                try:
                    import webbrowser
                    threading.Thread(target=lambda: webbrowser.open(admin_url), daemon=True).start()
                    log(f"Opening Admin Panel in browser: {admin_url}")
                except Exception as bw_err:
                    log(f"Could not open browser automatically: {bw_err}")
        except Exception as e:
            log(f"Local Drop Server failed to start on port {self.http_port}: {e}")

    def sign_in(self):
        url = f"{self.sb_url}/auth/v1/token?grant_type=password"
        payload = json.dumps({"email": self.email, "password": self.password}).encode("utf-8")
        headers = {
            "apikey": self.anon_key,
            "Content-Type": "application/json"
        }
        req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                self.access_token = data["access_token"]
                self.refresh_token = data.get("refresh_token")
                expires_in = int(data.get("expires_in", 3600))
                self.expires_at = datetime.datetime.now() + datetime.timedelta(seconds=expires_in)
                log("signed in (password) - will refresh silently from now on")
        except urllib.error.HTTPError as e:
            err_msg = e.read().decode("utf-8")
            raise RuntimeError(f"Sign-in failed ({e.code}): {err_msg}")

    def refresh(self):
        if not self.refresh_token:
            self.sign_in()
            return

        url = f"{self.sb_url}/auth/v1/token?grant_type=refresh_token"
        payload = json.dumps({"refresh_token": self.refresh_token}).encode("utf-8")
        headers = {
            "apikey": self.anon_key,
            "Content-Type": "application/json"
        }
        req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                self.access_token = data["access_token"]
                if "refresh_token" in data:
                    self.refresh_token = data["refresh_token"]
                expires_in = int(data.get("expires_in", 3600))
                self.expires_at = datetime.datetime.now() + datetime.timedelta(seconds=expires_in)
                log("token refreshed")
        except Exception as e:
            log(f"token refresh failed ({e}) -> re-signing in with password")
            self.sign_in()

    def ensure_token(self):
        if not self.access_token or datetime.datetime.now() >= (self.expires_at - datetime.timedelta(seconds=60)):
            try:
                self.refresh()
            except Exception:
                self.sign_in()

    def api_request(self, method, endpoint, body=None, extra_headers=None):
        self.ensure_token()
        url = f"{self.sb_url}{endpoint}"
        payload = None
        if body is not None:
            payload = json.dumps(body).encode("utf-8") if isinstance(body, (dict, list)) else body

        headers = {
            "apikey": self.anon_key,
            "Authorization": f"Bearer {self.access_token}"
        }
        if payload is not None:
            headers["Content-Type"] = "application/json"
        if extra_headers:
            headers.update(extra_headers)

        for attempt in range(2):
            req = urllib.request.Request(url, data=payload, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    resp_body = resp.read().decode("utf-8")
                    return json.loads(resp_body) if resp_body else None
            except urllib.error.HTTPError as e:
                err_text = e.read().decode("utf-8")
                if (e.code == 401 or "Invalid API key" in err_text) and attempt == 0:
                    log("session expired or invalid, re-authenticating...")
                    self.sign_in()
                    headers["Authorization"] = f"Bearer {self.access_token}"
                    continue
                raise RuntimeError(f"HTTP {e.code}: {err_text}")
            except (urllib.error.URLError, TimeoutError, socket.timeout) as e:
                if attempt == 0:
                    time.sleep(1)
                    continue
                raise

    def check_tables(self):
        for tbl in ["jobs", "agent_status"]:
            try:
                self.api_request("GET", f"/rest/v1/{tbl}?select=*&limit=1")
                log(f"table ok: {tbl}")
            except Exception as e:
                log(f"TABLE MISSING: {tbl} -> {e}")
                log("Run supabase-setup.sql in your Supabase SQL editor.")
                return False
        return True

    def heartbeat(self, note):
        payload = {
            "id": self.agent_id,
            "last_seen": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "printer": self.printer_name,
            "note": f"{note} | http://{self.lan_ip}:{self.http_port}"
        }
        try:
            self.api_request(
                "POST",
                "/rest/v1/agent_status?on_conflict=id",
                body=payload,
                extra_headers={"Prefer": "resolution=merge-duplicates"}
            )
        except Exception:
            pass  # Suppress transient network blips on background heartbeats

    def get_pending_jobs(self):
        jobs = self.api_request(
            "GET",
            "/rest/v1/jobs?status=in.(pending,approved)&or=(customer_name.is.null,customer_name.neq.PC_TO_MOBILE)&select=*&order=created_at.asc"
        )
        return jobs or []

    def claim_job(self, job_id):
        try:
            res = self.api_request(
                "PATCH",
                f"/rest/v1/jobs?id=eq.{job_id}&status=in.(pending,approved)",
                body={"status": "printing"},
                extra_headers={"Prefer": "return=representation"}
            )
            return bool(res and len(res) > 0)
        except Exception as e:
            log(f"claim failed for #{job_id}: {e}")
            return False

    def finish_job(self, job_id, status, error=None):
        patch = {"status": status}
        if error:
            patch["print_error"] = str(error)
        else:
            patch["printed_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
            patch["print_error"] = None

        self.api_request("PATCH", f"/rest/v1/jobs?id=eq.{job_id}", body=patch)

    def reject_job(self, job_id):
        self.api_request("PATCH", f"/rest/v1/jobs?id=eq.{job_id}", body={"status": "rejected"})

    def signed_url(self, file_path):
        encoded_path = urllib.parse.quote(str(file_path), safe="/")
        res = self.api_request(
            "POST",
            f"/storage/v1/object/sign/{self.bucket}/{encoded_path}",
            body={"expiresIn": 300}
        )
        signed_path = res["signedURL"]
        if not signed_path.startswith("/"):
            signed_path = "/" + signed_path
        return f"{self.sb_url}/storage/v1{signed_path}"

    def beep(self):
        if winsound:
            try:
                winsound.Beep(587, 120)
                winsound.Beep(880, 220)
            except Exception:
                try:
                    winsound.MessageBeep(winsound.MB_ICONASTERISK)
                except Exception:
                    pass

    def show_job_popup(self, jobs_input, code=None, color_lbl=None, range_text=None):
        """Displays a sleek floating notification card at bottom-right corner of screen."""
        decision = [None]
        try:
            root = tk.Tk()
        except Exception as e:
            log(f"GUI not available ({e}) - will check console")
            return None

        jobs_list = jobs_input if isinstance(jobs_input, list) else [jobs_input]
        is_batch = len(jobs_list) > 1
        first_job = jobs_list[0]
        batch_id = first_job.get("batch_id")
        if not code:
            code = (batch_id.replace("-", "")[:6].upper()) if batch_id else first_job["id"].replace("-", "")[:6].upper()

        total_price = sum(float(j.get("total_price", 0) or 0) for j in jobs_list)
        total_price_str = f"{int(total_price) if total_price.is_integer() else total_price}"

        if is_batch:
            root.title(f"CyberPrint Pay - Batch #{code} ({len(jobs_list)} Files)")
        else:
            root.title(f"CyberPrint Pay - Job #{code}")
        root.attributes("-topmost", True)
        root.resizable(False, False)

        # Position in bottom-right corner above taskbar
        w = 460 if is_batch else 440
        h = min(420, 260 + (len(jobs_list) - 1) * 36) if is_batch else 250
        try:
            sw = root.winfo_screenwidth()
            sh = root.winfo_screenheight()
            x = max(10, sw - w - 24)
            y = max(10, sh - h - 70)
            root.geometry(f"{w}x{h}+{x}+{y}")
        except Exception:
            root.geometry(f"{w}x{h}")

        root.configure(bg="#ffffff")

        # Win32 force to foreground (guarantees window appears in front even when launched via pythonw)
        def force_foreground():
            try:
                root.update_idletasks()
                root.deiconify()
                root.lift()
                root.focus_force()
                user32 = ctypes.windll.user32
                child = root.winfo_id()
                parent = user32.GetParent(child)
                hwnd = parent if parent else child

                user32.ShowWindow(hwnd, 5) # SW_SHOW
                user32.SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)

                cur_tid = ctypes.windll.kernel32.GetCurrentThreadId()
                fg_hwnd = user32.GetForegroundWindow()
                fg_tid = user32.GetWindowThreadProcessId(fg_hwnd, None)
                if cur_tid != fg_tid:
                    user32.AttachThreadInput(cur_tid, fg_tid, True)
                    user32.BringWindowToTop(hwnd)
                    user32.SetForegroundWindow(hwnd)
                    user32.AttachThreadInput(cur_tid, fg_tid, False)
                else:
                    user32.BringWindowToTop(hwnd)
                    user32.SetForegroundWindow(hwnd)

                user32.FlashWindow(hwnd, True)
            except Exception:
                pass

        root.after(40, force_foreground)
        root.after(300, force_foreground)
        root.after(700, force_foreground)

        # Header bar
        hdr = tk.Frame(root, bg="#0f172a", height=44)
        hdr.pack(fill="x")
        hdr.pack_propagate(False)

        header_title = f"🖨️ CyberPrint Pay — BATCH #{code} ({len(jobs_list)} Files)" if is_batch else f"🖨️ CyberPrint Pay — NAYA PRINT JOB #{code}"
        title_lbl = tk.Label(
            hdr, text=header_title,
            fg="#ffffff", bg="#0f172a", font=("Segoe UI", 11, "bold")
        )
        title_lbl.pack(side="left", padx=14, pady=9)

        # Body frame
        body = tk.Frame(root, bg="#ffffff", padx=16, pady=12)
        body.pack(fill="both", expand=True)

        if is_batch:
            list_box = tk.Frame(body, bg="#f8fafc", padx=8, pady=6, highlightbackground="#e2e8f0", highlightthickness=1)
            list_box.pack(fill="both", expand=True, pady=(0, 8))
            for idx, j in enumerate(jobs_list[:6], 1):
                raw_name = j.get("file_name", "document")
                f_name = (raw_name[:26] + "...") if len(raw_name) > 28 else raw_name
                c_mode = "Color" if j.get("color_mode") == "color" else "B&W"
                d_tag = " · 2-Sided" if is_duplex_job(j) else ""
                row_text = f"{idx}. {f_name}  ({j.get('page_count')}p · {j.get('copies')}c · {c_mode}{d_tag} · ₹{j.get('total_price', 0)})"
                row_lbl = tk.Label(
                    list_box, text=row_text,
                    fg="#1e293b", bg="#f8fafc", font=("Segoe UI", 9, "bold"), anchor="w"
                )
                row_lbl.pack(fill="x", pady=1)
            if len(jobs_list) > 6:
                more_lbl = tk.Label(
                    list_box, text=f"...aur {len(jobs_list) - 6} documents",
                    fg="#64748b", bg="#f8fafc", font=("Segoe UI", 8, "italic"), anchor="w"
                )
                more_lbl.pack(fill="x")
        else:
            raw_name = first_job.get("file_name", "document")
            file_name = (raw_name[:34] + "...") if len(raw_name) > 36 else raw_name

            fn_lbl = tk.Label(
                body, text=file_name,
                fg="#0f172a", bg="#ffffff", font=("Segoe UI", 12, "bold"), anchor="w"
            )
            fn_lbl.pack(fill="x")

            c_lbl = color_lbl or ("Rangeen (Color)" if first_job.get("color_mode") == "color" else "Kala-Safed (B&W)")
            r_txt = range_text or (f" (pages {first_job.get('page_range')})" if first_job.get("page_range") else "")
            d_txt = " · Double-Sided" if is_duplex_job(first_job) else ""
            specs_text = f"📄 {first_job.get('page_count')} Page{r_txt} · {first_job.get('copies')} Copy · {c_lbl} · {first_job.get('paper_size')}{d_txt}"
            specs_lbl = tk.Label(
                body, text=specs_text,
                fg="#64748b", bg="#ffffff", font=("Segoe UI", 10), anchor="w"
            )
            specs_lbl.pack(fill="x", pady=(2, 8))

        amt_frame = tk.Frame(body, bg="#f0fdf4", padx=10, pady=6, highlightbackground="#86efac", highlightthickness=1)
        amt_frame.pack(fill="x", pady=(0, 10))

        amt_desc = f"Kul {len(jobs_list)} files ka total" if is_batch else "Amount check karein"
        amt_lbl = tk.Label(
            amt_frame, text=f"COLLECT KAREIN : ₹{total_price_str} ({amt_desc})",
            fg="#15803d", bg="#f0fdf4", font=("Segoe UI", 10, "bold")
        )
        amt_lbl.pack(side="left")

        # Action buttons
        btn_frame = tk.Frame(body, bg="#ffffff")
        btn_frame.pack(fill="x")

        is_closing = [False]

        def safe_close():
            if not is_closing[0]:
                is_closing[0] = True
                try:
                    root.destroy()
                except Exception:
                    pass

        def on_print():
            decision[0] = "Y"
            safe_close()

        def on_reject():
            decision[0] = "N"
            safe_close()

        root.protocol("WM_DELETE_WINDOW", safe_close)

        btn_print_text = "✅ Sabhi Print Nikalo (Y)" if is_batch else "✅ Print Nikalo (Y)"
        print_btn = tk.Button(
            btn_frame, text=btn_print_text,
            bg="#16a34a", fg="#ffffff", activebackground="#15803d", activeforeground="#ffffff",
            font=("Segoe UI", 10, "bold"), relief="flat", padx=12, pady=7, cursor="hand2",
            command=on_print
        )
        print_btn.pack(side="left", expand=True, fill="x", padx=(0, 6))

        btn_reject_text = "❌ Sabhi Reject Karo (N)" if is_batch else "❌ Reject Karo (N)"
        reject_btn = tk.Button(
            btn_frame, text=btn_reject_text,
            bg="#fee2e2", fg="#dc2626", activebackground="#fecaca", activeforeground="#b91c1c",
            font=("Segoe UI", 10, "bold"), relief="flat", padx=12, pady=7, cursor="hand2",
            command=on_reject
        )
        reject_btn.pack(side="right", expand=True, fill="x", padx=(6, 0))

        # Hotkeys
        root.bind("<Return>", lambda e: on_print())
        root.bind("<Key-y>", lambda e: on_print())
        root.bind("<Key-Y>", lambda e: on_print())
        root.bind("<Escape>", lambda e: on_reject())
        root.bind("<Key-n>", lambda e: on_reject())
        root.bind("<Key-N>", lambda e: on_reject())

        def poll_external_worker():
            """Runs external status checks asynchronously so slow network never freezes GUI."""
            job_ids = [j["id"] for j in jobs_list]
            while not is_closing[0]:
                try:
                    self.heartbeat("awaiting confirmation")
                    if is_batch:
                        chk = self.api_request(
                            "GET",
                            f"/rest/v1/jobs?id=in.({','.join(job_ids)})&select=id,status"
                        )
                        if chk and not is_closing[0]:
                            all_appr = len(chk) == len(job_ids) and all(item.get("status") == "approved" for item in chk)
                            any_rej = any(item.get("status") in ("cancelled", "rejected", "failed") for item in chk)
                            if all_appr:
                                log("batch was approved via mobile admin panel while popup was open - printing!")
                                decision[0] = "Y"
                                root.after(0, safe_close)
                                return
                            elif any_rej:
                                log("one or more jobs in batch was rejected/cancelled externally - dialog closing")
                                root.after(0, safe_close)
                                return
                    else:
                        chk = self.api_request(
                            "GET",
                            f"/rest/v1/jobs?id=eq.{first_job['id']}&select=status"
                        )
                        if chk and not is_closing[0]:
                            st = chk[0].get("status")
                            if st == "approved":
                                log("job was approved via mobile admin panel while popup was open - printing!")
                                decision[0] = "Y"
                                root.after(0, safe_close)
                                return
                            elif st != "pending":
                                log(f"job was marked '{st}' externally - dialog closing")
                                root.after(0, safe_close)
                                return
                except Exception:
                    pass
                time.sleep(2)

        poll_thread = threading.Thread(target=poll_external_worker, daemon=True)
        poll_thread.start()

        root.mainloop()
        return decision[0]

    def notify_job(self, jobs_input):
        self.beep()
        jobs_list = jobs_input if isinstance(jobs_input, list) else [jobs_input]
        is_batch = len(jobs_list) > 1
        first_job = jobs_list[0]
        batch_id = first_job.get("batch_id")
        code = (batch_id.replace("-", "")[:6].upper()) if batch_id else first_job["id"].replace("-", "")[:6].upper()
        total_price = sum(float(j.get("total_price", 0) or 0) for j in jobs_list)
        total_price_str = f"{int(total_price) if total_price.is_integer() else total_price}"

        # 1. Console Log
        print("", flush=True)
        print("=" * 64)
        if is_batch:
            print(f"  NAYA PRINT BATCH #{code} ({len(jobs_list)} Files)")
            for idx, j in enumerate(jobs_list, 1):
                p_range = j.get("page_range")
                r_txt = f" (pages {p_range})" if p_range else ""
                c_lbl = "Color" if j.get("color_mode") == "color" else "B&W"
                f_name = re.sub(r'[\r\n\t]+', ' ', str(j.get("file_name", "document"))).strip()
                d_tag = " | Double-Sided" if is_duplex_job(j) else ""
                print(f"  [{idx}/{len(jobs_list)}] {f_name}")
                print(f"       {j.get('page_count')} page{r_txt} | {j.get('copies')} copy | {c_lbl} | {j.get('paper_size')}{d_tag} | ₹{j.get('total_price', 0)}")
            print(f"  KUL COLLECT : Rs {total_price_str}")
            print("  Amount confirm karein, phir key dabayein:")
            print("      Y  = Sabhi Print nikalo (Approve Batch)")
            print("      N  = Sabhi Reject karo (Cancel Batch)")
        else:
            raw_name = first_job.get("file_name", "document")
            file_name = re.sub(r'[\r\n\t]+', ' ', str(raw_name)).strip()
            print(f"  NAYA PRINT JOB #{code}")
            print(f"  File    : {file_name}")
            print(f"  Specs   : {format_job_specs(first_job)}")
            print(f"  COLLECT : Rs {total_price_str}")
            print("  Amount confirm karein, phir key dabayein:")
            print("      Y  = Print nikalo (Approve)")
            print("      N  = Reject karo (Cancel)")
        print("=" * 64, flush=True)

        # 2. Windows 10/11 Action Center Toast Notification (sanitized)
        if is_batch:
            send_windows_toast(
                f"🖨️ CyberPrint Pay — Naya Batch #{code} ({len(jobs_list)} Files)",
                f"{len(jobs_list)} files · KUL COLLECT : Rs {total_price_str}"
            )
        else:
            send_windows_toast(
                f"🖨️ CyberPrint Pay — Naya Job #{code}",
                f"{first_job.get('file_name', 'document')} · COLLECT : Rs {total_price_str}"
            )

        # 3. Interactive Floating Popup Card
        decision = self.show_job_popup(jobs_list, code)
        return decision

    def print_gdi_image(self, hdc, img, color_mode="color", orientation="portrait"):
        """Draws a PIL Image onto a Windows printer DC, scaled to fit printable margins."""
        HORZRES = 8
        VERTRES = 10
        printable_width = hdc.GetDeviceCaps(HORZRES)
        printable_height = hdc.GetDeviceCaps(VERTRES)

        # Convert to 8-bit grayscale for B&W to cut USB transfer payload by 66%
        if color_mode == "bw":
            if img.mode != "L":
                img = img.convert("L")
        elif img.mode != "RGB":
            img = img.convert("RGB")

        # Auto-rotate if image orientation doesn't match page orientation
        img_w, img_h = img.size
        img_is_landscape = img_w > img_h
        page_is_landscape = (orientation == "landscape") or (printable_width > printable_height)

        if img_is_landscape != page_is_landscape:
            img = img.rotate(90, expand=True)
            img_w, img_h = img.size

        # Fit to printable margins
        ratio = min(printable_width / img_w, printable_height / img_h)
        new_w = int(img_w * ratio)
        new_h = int(img_h * ratio)
        pos_x = int((printable_width - new_w) / 2)
        pos_y = int((printable_height - new_h) / 2)

        dib = ImageWin.Dib(img)
        dib.draw(hdc.GetHandleOutput(), (pos_x, pos_y, pos_x + new_w, pos_y + new_h))

    @staticmethod
    def _parse_page_range(range_str, total_pages):
        """Safely parses page ranges (e.g. '1-3', '1, 3, 5', '2-') or defaults to all pages."""
        if not range_str:
            return list(range(total_pages))
        try:
            pages = set()
            for part in str(range_str).split(","):
                part = part.strip()
                if not part:
                    continue
                if "-" in part:
                    subparts = part.split("-", 1)
                    s_str, e_str = subparts[0].strip(), subparts[1].strip()
                    s = int(s_str) if s_str else 1
                    e = int(e_str) if e_str else total_pages
                    s = max(1, min(s, total_pages))
                    e = max(1, min(e, total_pages))
                    low, high = (s, e) if s <= e else (e, s)
                    pages.update(range(low - 1, high))
                else:
                    val = int(part)
                    if 1 <= val <= total_pages:
                        pages.add(val - 1)
            if pages:
                return sorted(list(pages))
        except Exception as e:
            log(f"Warning: page_range '{range_str}' invalid ({e}), defaulting to all {total_pages} pages")
        return list(range(total_pages))

    def smart_paper(self, data, printing):
        import math
        import io

        def number(key, lo, hi):
            value = float(data[key])
            if not math.isfinite(value) or not lo <= value <= hi:
                raise ValueError("Invalid " + key)
            return value

        copies = data.get("copies", 1)
        if type(copies) is not int or not 1 <= copies <= 100:
            raise ValueError("Copies must be a whole number from 1 to 100")
        color = data.get("color_mode", "default")
        if color not in ("default", "bw", "color"):
            raise ValueError("Invalid colour mode")
        media = data.get("media", "default")
        quality = data.get("quality", "default")
        if media not in ("default", "glossy") or quality not in ("default", "high"):
            raise ValueError("Invalid paper type or print quality")
        w = number("width_mm", 1, 210)
        h = number("height_mm", 1, 297)
        with self.smart_print_lock:
            hp = win32print.OpenPrinter(self.printer_name)
            dc = None
            started = False
            try:
                # Explicit dimensions use size zero. Some drivers require
                # DMPAPER_USER instead. Neither attempt starts a print job.
                reason = "driver rejected custom settings"
                suggestions = []
                # Try the current Windows form too; accept only exact physical dimensions.
                paper_ids = (0, 256, 9, None) if (w, h) == (210, 297) else (0, 256, None)
                for paper_id in paper_ids:
                    # Preserve the operator's driver-specific media and quality preferences.
                    dm = None
                    if media == "default" and quality == "default" and color == "color":
                        try:
                            prefs = win32print.GetPrinter(hp, 9)
                            dm = prefs.get("pDevMode") if isinstance(prefs, dict) else prefs
                        except (NotImplementedError, ValueError, OSError, win32print.error):
                            pass
                    if dm is None:
                        dm = win32print.GetPrinter(hp, 2).get("pDevMode")
                    if dm is None:
                        raise ValueError("Printer driver does not provide custom paper settings")
                    dm.Orientation = 1
                    if paper_id is not None:
                        dm.PaperSize = paper_id
                        dm.PaperWidth = round(w * 10)
                        dm.PaperLength = round(h * 10)
                    dm.Scale = 100
                    dm.Copies = 1  # Each copy is one GDI page.
                    if color != "default":
                        dm.Color = win32con.DMCOLOR_COLOR if color == "color" else win32con.DMCOLOR_MONOCHROME
                        dm.Fields |= 0x800  # DM_COLOR
                    if media == "glossy":
                        dm.MediaType = 3  # DMMEDIA_GLOSSY
                        dm.Fields |= 0x2000000  # DM_MEDIATYPE
                    if quality == "high":
                        dm.PrintQuality = -4  # DMRES_HIGH
                        dm.Fields = (dm.Fields & ~0x2000) | 0x400  # Ignore default Y resolution
                    # Clear the default form name and ignore the paper ID for explicit dimensions.
                    dm.Fields |= 0x1 | 0x10 | 0x100
                    if paper_id in (0, 256):
                        dm.Fields = (dm.Fields & ~(0x10000 | 0x2)) | 0x4 | 0x8
                        if paper_id:
                            dm.Fields |= 0x2
                    elif paper_id == 9:
                        dm.Fields = (dm.Fields & ~(0x10000 | 0x4 | 0x8)) | 0x2
                    try:
                        if win32print.DocumentProperties(0, hp, self.printer_name, dm, dm, 10) != 1:
                            continue
                    except Exception:
                        continue
                    if media == "glossy" and (not dm.Fields & 0x2000000 or dm.MediaType != 3):
                        reason = "Glossy not confirmed. Set glossy in Printing Preferences and choose Printer default here."
                        continue
                    if quality == "high" and (not dm.Fields & 0x400 or dm.PrintQuality != -4):
                        reason = "High quality not confirmed. Set High in Printing Preferences and choose Printer default here."
                        continue
                    if dm.Copies > 1:
                        raise ValueError("Driver did not accept single-copy mode")
                    if color == "color" and dm.Color != win32con.DMCOLOR_COLOR:
                        raise ValueError("Printer rejected colour. Try Black & White.")
                    # Read physical GDI sheet even if the requested form was substituted.
                    try:
                        raw = win32gui.CreateDC("WINSPOOL", self.printer_name, dm)
                        dc = win32ui.CreateDCFromHandle(raw)
                    except Exception:
                        continue
                    dx, dy = dc.GetDeviceCaps(88), dc.GetDeviceCaps(90)
                    if min(dx, dy) <= 0:
                        raise ValueError("Printer resolution unavailable")
                    pw, ph = dc.GetDeviceCaps(110), dc.GetDeviceCaps(111)
                    actual_w, actual_h = pw * 25.4 / dx, ph * 25.4 / dy
                    if (dm.Orientation == 1 and abs(actual_w - w) <= max(.1, 25.4 / dx)
                            and abs(actual_h - h) <= max(.1, 25.4 / dy)):
                        break
                    reason = f"driver returned {actual_w:.2f} × {actual_h:.2f} mm"
                    # Suggestions are measured driver outputs, not guaranteed supported forms.
                    # Never print on them without a new explicit request and verification.
                    sw, sh = round(actual_w, 1), round(actual_h, 1)
                    if dm.Orientation == 1 and 1 <= sw <= 210 and 1 <= sh <= 297:
                        candidate = {"width_mm": sw, "height_mm": sh}
                        if candidate not in suggestions and (sw, sh) != (w, h):
                            suggestions.append(candidate)
                    dc.DeleteDC()
                    dc = None
                else:
                    return {"ok": False, "error": f"{self.printer_name}: requested {w:g} × {h:g} mm, {reason}. "
                            "Use the edge entering the printer first as width.",
                            "suggestions": suggestions}
                left, top = dc.GetDeviceCaps(112), dc.GetDeviceCaps(113)
                aw, ah = dc.GetDeviceCaps(8), dc.GetDeviceCaps(10)
                if min(pw, ph, aw, ah) <= 0 or min(left, top, pw-left-aw, ph-top-ah) < 0:
                    raise ValueError("Printer returned invalid printable area")
                margins = {"left": left*25.4/dx, "top": top*25.4/dy,
                           "right": max(0, w-(left+aw)*25.4/dx),
                           "bottom": max(0, h-(top+ah)*25.4/dy)}
                if not printing:
                    return {"ok": True, "margins": margins, "photo_settings": True, "printer": self.printer_name}
                x = number("x_mm", 0, w)
                y = number("y_mm", 0, h)
                dw = number("doc_width_mm", .1, w)
                dh = number("doc_height_mm", .1, h)
                # GDI coordinates begin at the printable origin.
                rect = (round(x*dx/25.4)-left, round(y*dy/25.4)-top,
                        round((x+dw)*dx/25.4)-left, round((y+dh)*dy/25.4)-top)
                if rect[0] < 0 or rect[1] < 0 or rect[2] > aw or rect[3] > ah or rect[2] <= rect[0] or rect[3] <= rect[1]:
                    raise ValueError("Document exceeds printable margins")
                encoded = data.get("image")
                if not isinstance(encoded, str) or len(encoded) > 30*1024*1024:
                    raise ValueError("Invalid image payload")
                payload = base64.b64decode(encoded, validate=True)
                with Image.open(io.BytesIO(payload)) as src:
                    if src.format not in ("PNG", "JPEG") or max(src.size) > 2400 or min(src.size) < 1:
                        raise ValueError("Unsupported image dimensions or type")
                    rgba = src.convert("RGBA")
                    img = Image.new("RGB", rgba.size, "white")
                    img.paste(rgba, mask=rgba.getchannel("A"))
                    if color == "bw":
                        img = img.convert("L").convert("RGB")
                    dib = ImageWin.Dib(img)
                    dc.StartDoc("CyberPrint - Smart Paper")
                    started = True
                    for _ in range(copies):
                        dc.StartPage()
                        dib.draw(dc.GetHandleOutput(), rect)
                        dc.EndPage()
                    dc.EndDoc()
                    started = False
                return {"ok": True, "message": "Submitted to Windows spooler. Check the printer."}
            finally:
                if dc is not None:
                    if started:
                        try:
                            dc.AbortDoc()
                        except Exception:
                            pass
                    dc.DeleteDC()
                win32print.ClosePrinter(hp)

    def print_file_native(self, file_path, job):
        with self.smart_print_lock:
            return self._print_file_native(file_path, job)

    def _print_file_native(self, file_path, job):
        """Prints a PDF or image directly through Windows GDI with hardware DEVMODE optimization."""
        file_path = Path(file_path)
        ext = file_path.suffix.lower()
        copies = max(1, int(job.get("copies", 1)))
        color_mode = job.get("color_mode", "bw")
        orientation = job.get("orientation", "portrait")
        duplex = is_duplex_job(job)
        page_range = job.get("page_range")

        log(f"  opening printer: '{self.printer_name}'")
        hprinter = win32print.OpenPrinter(self.printer_name)
        hdc = None
        try:
            pinfo = win32print.GetPrinter(hprinter, 2)
            devmode = pinfo.get("pDevMode")
            if devmode:
                if color_mode == "color":
                    devmode.Color = win32con.DMCOLOR_COLOR
                else:
                    devmode.Color = win32con.DMCOLOR_MONOCHROME

                if orientation == "landscape":
                    devmode.Orientation = win32con.DMORIENT_LANDSCAPE
                else:
                    devmode.Orientation = win32con.DMORIENT_PORTRAIT

                try:
                    if duplex:
                        devmode.Duplex = win32con.DMDUP_HORIZONTAL if orientation == "landscape" else win32con.DMDUP_VERTICAL
                    else:
                        devmode.Duplex = win32con.DMDUP_SIMPLEX
                except Exception:
                    pass

                hdc_raw = win32gui.CreateDC("WINSPOOL", self.printer_name, devmode)
                hdc = win32ui.CreateDCFromHandle(hdc_raw)
            else:
                hdc = win32ui.CreateDC()
                hdc.CreatePrinterDC(self.printer_name)

            if ext == ".pdf":
                with pdfium.PdfDocument(str(file_path)) as pdf:
                    total_pages = len(pdf)
                    pages_to_print = self._parse_page_range(page_range, total_pages)

                    log(f"  streaming {len(pages_to_print)} page(s) to printer (mode: {color_mode}, copies: {copies}, duplex: {duplex})...")
                    for c in range(copies):
                        hdc.StartDoc(f"CyberPrint - {file_path.name}")
                        for p_idx in pages_to_print:
                            page = pdf[p_idx]
                            pil_img = page.render(scale=2.0).to_pil()
                            try:
                                hdc.StartPage()
                                self.print_gdi_image(hdc, pil_img, color_mode, orientation)
                                hdc.EndPage()
                            finally:
                                try:
                                    pil_img.close()
                                except Exception:
                                    pass
                        hdc.EndDoc()

            elif ext in [".png", ".jpg", ".jpeg", ".bmp"]:
                log(f"  loading image: {file_path.name}")
                with Image.open(file_path) as pil_img:
                    pil_img.load()
                    HORZRES = 8
                    VERTRES = 10
                    max_w = hdc.GetDeviceCaps(HORZRES)
                    max_h = hdc.GetDeviceCaps(VERTRES)
                    if pil_img.width > max_w or pil_img.height > max_h:
                        pil_img.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)

                    for c in range(copies):
                        hdc.StartDoc(f"CyberPrint - {file_path.name}")
                        hdc.StartPage()
                        self.print_gdi_image(hdc, pil_img, color_mode, orientation)
                        hdc.EndPage()
                        hdc.EndDoc()
            else:
                raise ValueError(f"Unsupported file format: {ext}")

            log("  spooler received document successfully")
            return 0
        finally:
            if hdc is not None:
                try:
                    hdc.DeleteDC()
                except Exception:
                    pass
            win32print.ClosePrinter(hprinter)

    def download_to_file(self, url, dest_path, timeout=60):
        with urllib.request.urlopen(url, timeout=timeout) as r, open(dest_path, "wb") as out:
            shutil.copyfileobj(r, out, 64 * 1024)

    def process_print(self, job):
        job_id = job["id"]
        code = job_id.replace("-", "")[:6].upper()
        if not self.claim_job(job_id):
            log(f"job #{code} is no longer pending - skipped")
            return

        file_name = job.get("file_name", "document")
        log(f"printing #{code}  {file_name}")
        local_path = None
        try:
            file_path = job.get("file_path")
            if not file_path:
                raise RuntimeError("File already removed from storage")

            if file_path.startswith("local://"):
                local_rel = file_path[len("local://"):]
                local_path = self.tmp_dir / local_rel
                if not local_path.exists():
                    if (self.downloads_dir / local_rel).exists():
                        local_path = self.downloads_dir / local_rel
                    else:
                        raise RuntimeError(f"Local file not found on PC disk: {local_rel}")
                log(f"  reading file directly from local PC disk: {local_path.name} (zero cloud download)")
            else:
                url = self.signed_url(file_path)
                raw_ext = Path(file_name).suffix.lower() if Path(file_name).suffix else Path(file_path).suffix.lower()
                ext = raw_ext or ".pdf"
                local_path = self.tmp_dir / f"{job_id}{ext}"

                # Download file with timeout
                self.download_to_file(url, local_path)

            # Native Print
            self.print_file_native(local_path, job)

            # Mark printed
            self.finish_job(job_id, "printed")
            log(f"printed  #{code}")

        except Exception as e:
            log(f"FAILED   #{code}: {e}")
            try:
                self.finish_job(job_id, "failed", error=str(e))
            except Exception:
                pass
        finally:
            if local_path and local_path.exists() and local_path.parent == self.tmp_dir:
                try:
                    local_path.unlink()
                except Exception:
                    pass

    def process_cloud_file_drop(self, job):
        job_id = job["id"]
        code = job_id.replace("-", "")[:6].upper()
        if not self.claim_job(job_id):
            return

        file_name = job.get("file_name", "dropped_file")
        file_path = job.get("file_path")
        log(f"📥 Cloud File Drop received: #{code} - {file_name}")

        try:
            if not file_path:
                raise RuntimeError("File path missing in record")

            url = self.signed_url(file_path)
            safe_name = re.sub(r'[^\w.\-]+', '_', file_name)
            timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
            target_name = f"{timestamp}_{safe_name}"
            out_path = self.downloads_dir / target_name

            # Download file into agent/downloads with timeout
            self.download_to_file(url, out_path)
            size_kb = round(out_path.stat().st_size / 1024, 1)
            log(f"  saved to downloads/{target_name} ({size_kb} KB)")

            # Windows toast notification & sound
            send_windows_toast("Mobile File Drop 📥", f"{file_name} received via Cloud ({size_kb} KB) and saved to Downloads.")
            if winsound:
                try:
                    winsound.MessageBeep(winsound.MB_ICONASTERISK)
                except Exception:
                    pass

            # Mark job downloaded/completed in Supabase
            self.api_request(
                "PATCH",
                f"/rest/v1/jobs?id=eq.{job_id}",
                body={
                    "status": "printed",
                    "printed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    "note": "FILE_DROP_SAVED"
                }
            )

            # Clean up file from Supabase storage so zero cloud quota is used
            try:
                self.api_request(
                    "DELETE",
                    f"/storage/v1/object/{self.bucket}",
                    body={"prefixes": [file_path]}
                )
            except Exception:
                pass

        except Exception as e:
            log(f"  File Drop download failed #{code}: {e}")
            try:
                self.finish_job(job_id, "failed", error=str(e))
            except Exception:
                pass

    def sweep_expired(self):
        # Format in UTC 'Z' and URL-encode so '+' in '+00:00' is never decoded as a space by PostgREST
        cutoff_dt = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=self.retain_minutes)
        cutoff = urllib.parse.quote(cutoff_dt.strftime("%Y-%m-%dT%H:%M:%SZ"), safe="")
        rows = self.api_request(
            "GET",
            f"/rest/v1/jobs?created_at=lt.{cutoff}&file_path=not.is.null"
            f"&select=id,file_path,status&order=created_at.asc&limit=100") or []
        if not rows:
            return
        ids = urllib.parse.quote(",".join(r["id"] for r in rows), safe=",")
        paths = [r["file_path"] for r in rows
                 if r["file_path"] and not r["file_path"].startswith("local://")]
        if paths:
            try:
                self.api_request("DELETE", f"/storage/v1/object/{self.bucket}",
                                 body={"prefixes": paths})
            except Exception as e:
                log(f"  sweep: storage delete failed: {e}")
        for flt, patch in (
            ("", {"file_path": None, "file_deleted": True}),
            ("&status=eq.pending", {"status": "cancelled"}),
            ("&status=in.(approved,printing)", {"status": "failed",
                                                "print_error": "file expired before printing"}),
        ):
            try:
                self.api_request("PATCH", f"/rest/v1/jobs?id=in.({ids}){flt}", body=patch)
            except Exception as e:
                log(f"  sweep: row update failed: {e}")
        log(f"  sweep: {len(rows)} expired job(s), {len(paths)} cloud file(s) deleted")

    def run(self):
        try:
            with open(PID_FILE, "w", encoding="utf-8") as f:
                f.write(str(os.getpid()))
        except Exception:
            pass

        log(f"config file: {self.config_path}")
        log(f"supabase   : {self.sb_url}   (anon key length {len(self.anon_key)})")
        log(f"agent '{self.agent_id}' running (PID: {os.getpid()}) - printer: '{self.printer_name}'")
        log("Notification mode active: screen popup and Windows Toast notifications will alert on new jobs.")

        self.start_http_server()
        self.sign_in()
        self.check_tables()

        while True:
            try:
                self.heartbeat("idle")
                pending = self.get_pending_jobs()
                if pending:
                    handled_special = False
                    print_candidates = []
                    for row in pending:
                        note = row.get("note") or ""
                        cname = row.get("customer_name") or ""
                        if cname == "COMMAND":
                            if "OPEN_DOWNLOADS" in note:
                                try:
                                    os.startfile(str(self.downloads_dir))
                                    log("📂 Opened downloads folder via remote command")
                                except Exception as ex:
                                    log(f"Error opening downloads folder: {ex}")
                            try:
                                self.api_request("PATCH", f"/rest/v1/jobs?id=eq.{row['id']}", body={"status": "cancelled", "note": "COMMAND_DONE"})
                            except Exception:
                                pass
                            handled_special = True
                        elif "PC_SHARE" in note or cname == "PC_TO_MOBILE":
                            try:
                                self.api_request("PATCH", f"/rest/v1/jobs?id=eq.{row['id']}", body={"status": "cancelled"})
                            except Exception:
                                pass
                            handled_special = True
                        elif "FILE_DROP" in note:
                            self.process_cloud_file_drop(row)
                            handled_special = True
                        else:
                            print_candidates.append(row)

                    if print_candidates:
                        first = print_candidates[0]
                        batch_id = first.get("batch_id")
                        if batch_id:
                            batch_jobs = [j for j in print_candidates if j.get("batch_id") == batch_id]
                        else:
                            batch_jobs = [first]

                        all_approved = all(j.get("status") == "approved" for j in batch_jobs)
                        if all_approved:
                            code = (batch_id.replace("-", "")[:6].upper()) if batch_id else first["id"].replace("-", "")[:6].upper()
                            log(f"job(s) #{code} ({len(batch_jobs)} file(s)) approved via admin panel - printing sequentially...")
                            for j in batch_jobs:
                                self.process_print(j)
                        else:
                            decision = self.notify_job(batch_jobs)
                            if decision == "Y":
                                for j in batch_jobs:
                                    self.process_print(j)
                            elif decision == "N":
                                for j in batch_jobs:
                                    self.reject_job(j["id"])
                                    log(f"rejected #{j['id']}")
                    elif handled_special:
                        time.sleep(0.5)
                        continue

                if time.time() - self.last_sweep > 300:
                    try:
                        self.sweep_expired()
                    except Exception as sweep_err:
                        log(f"sweep error (non-fatal): {sweep_err}")
                    finally:
                        self.last_sweep = time.time()
            except Exception as e:
                log(f"loop error: {e}")

            time.sleep(self.poll_seconds)


if __name__ == "__main__":
    cfg_file = Path(__file__).parent / "config.json"
    agent = PrintAgent(cfg_file)
    agent.run()
