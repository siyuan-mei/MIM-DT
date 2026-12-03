"""Extract an archive (e.g. RAR v4) with the system libarchive via ctypes.

Used because no unrar/7z binary exists on Helma login nodes. Usage:
    python3 -I extract_archive_libarchive.py <archive> <dest_dir>
"""
import ctypes, os, sys

lib = ctypes.CDLL("libarchive.so.13")
lib.archive_read_new.restype = ctypes.c_void_p
lib.archive_entry_pathname.restype = ctypes.c_char_p
lib.archive_entry_pathname.argtypes = [ctypes.c_void_p]
lib.archive_entry_set_pathname.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
lib.archive_error_string.restype = ctypes.c_char_p
for f in ("archive_read_support_format_all", "archive_read_support_filter_all", "archive_read_free"):
    getattr(lib, f).argtypes = [ctypes.c_void_p]
lib.archive_read_open_filename.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t]
lib.archive_read_next_header.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
lib.archive_read_extract.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int]
lib.archive_error_string.argtypes = [ctypes.c_void_p]


def main(src, dst):
    src = os.path.abspath(src)
    os.makedirs(dst, exist_ok=True)
    os.chdir(dst)
    a = lib.archive_read_new()
    lib.archive_read_support_format_all(a)
    lib.archive_read_support_filter_all(a)
    if lib.archive_read_open_filename(a, src.encode(), 10240) != 0:
        sys.exit(lib.archive_error_string(a))
    entry = ctypes.c_void_p()
    n = 0
    while lib.archive_read_next_header(a, ctypes.byref(entry)) == 0:
        name = lib.archive_entry_pathname(entry).decode("utf-8", "replace").replace("\\", "/")
        if name.startswith("/") or ".." in name.split("/"):
            raise RuntimeError(f"unsafe path in archive: {name}")
        lib.archive_entry_set_pathname(entry, name.encode())
        if lib.archive_read_extract(a, entry, 0) != 0:
            print("WARN", name, lib.archive_error_string(a))
        n += 1
    lib.archive_read_free(a)
    print(f"extracted {n} entries to {dst}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
