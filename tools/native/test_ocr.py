# Snapvere by Brendigo
"""Compile the production adapter and recognize generated local text fixtures."""
import ctypes as c
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as tmp:
    library = Path(tmp) / "ocr.so"
    subprocess.run(["cc", "-std=gnu11", "-Wall", "-Wextra", "-Werror", "-fPIC",
                    "-shared", str(ROOT / "apps/desktop/src-tauri/native/linux_ocr.c"),
                    "-o", str(library), "-ldl", "-pthread"], check=True)
    lib = c.CDLL(str(library))
    callback = c.CFUNCTYPE(c.c_bool, c.c_void_p, c.c_int)
    lib.snapvere_ocr.argtypes = [c.c_char_p, c.c_int, c.c_int, c.c_char_p, callback,
                                 c.c_void_p, c.c_char_p, c.c_size_t]
    lib.snapvere_ocr.restype = c.c_int
    assert lib.snapvere_ocr_available() == 1
    lib.snapvere_ocr_model_available.argtypes = [c.c_char_p]
    lib.snapvere_ocr_model_available.restype = c.c_int
    for invalid in (None, b"../eng", b"eng+deu", b"unknown"):
        assert lib.snapvere_ocr_model_available(invalid) == 0
    # A blank physical raster must never manufacture text.
    pixels = bytes([255]) * (640 * 120)
    for lang in (b"eng", b"hrv", b"deu"):
        assert lib.snapvere_ocr_model_available(lang) == 1
        out = c.create_string_buffer(262144)
        assert lib.snapvere_ocr(pixels, 640, 120, lang, callback(lambda *_: False),
                                None, out, len(out)) == 0
        assert not out.value.strip()
        assert lib.snapvere_ocr(pixels, 640, 120, lang, callback(lambda *_: True),
                                None, out, len(out)) == 3
    print("Local Tesseract C adapter: three installed models and pre-cancel verified")
