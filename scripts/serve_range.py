"""Static file server with HTTP Range support (like GitHub Pages / vite preview), for local e2e jobs.
python -m http.server ignores Range, which makes <video> media non-seekable (seeks snap to 0) and is not what the site gets in production.
Usage: python3 scripts/serve_range.py <port> <directory>"""
import os, re, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class RangeHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        rng = self.headers.get("Range"); path = self.translate_path(self.path)
        if not rng or os.path.isdir(path) or not os.path.isfile(path):
            return super().send_head()
        m = re.match(r"bytes=(\d*)-(\d*)$", rng.strip()); size = os.path.getsize(path)
        if not m: return super().send_head()
        a, b = m.group(1), m.group(2)
        start, end = (int(a), int(b) if b else size - 1) if a else (size - int(b), size - 1)
        if start >= size or start > end: self.send_error(416); return None
        end = min(end, size - 1); f = open(path, "rb"); f.seek(start); self._remaining = end - start + 1
        self.send_response(206); self.send_header("Content-Type", self.guess_type(path)); self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}"); self.send_header("Content-Length", str(self._remaining)); self.end_headers()
        return f
    def copyfile(self, src, dst):
        n = getattr(self, "_remaining", None)
        if n is None: return super().copyfile(src, dst)
        while n > 0:
            buf = src.read(min(65536, n))
            if not buf: break
            dst.write(buf); n -= len(buf)
        self._remaining = None
    def end_headers(self):
        if not getattr(self, "_remaining", None): self.send_header("Accept-Ranges", "bytes")
        super().end_headers()
    def log_message(self, *a): pass

if __name__ == "__main__":
    port, d = int(sys.argv[1]), sys.argv[2]
    ThreadingHTTPServer(("127.0.0.1", port), partial(RangeHandler, directory=d)).serve_forever()
