# Snapvere by Brendigo
"""Compile the production adapter and recognize generated local text fixtures."""
import ctypes as c
from pathlib import Path
import subprocess
import tempfile
import time
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = (
    (b"eng", "Invoice number 12345"),
    (b"hrv", "Račun broj 12345"),
    (b"deu", "Rechnung Nummer 12345"),
)
with tempfile.TemporaryDirectory() as tmp:
    library = Path(tmp) / "ocr.so"
    subprocess.run(["cc", "-std=gnu11", "-Wall", "-Wextra", "-Werror", "-fPIC",
                    "-shared", str(ROOT / "apps/desktop/src-tauri/native/linux_ocr.c"),
                    "-o", str(library), "-ldl", "-pthread"], check=True)
    lib = c.CDLL(str(library))
    callback = c.CFUNCTYPE(c.c_bool, c.c_void_p, c.c_int)
    lib.snapvere_ocr.argtypes = [c.c_char_p, c.c_int, c.c_int, c.c_char_p, callback,
                                 c.c_void_p, c.c_char_p, c.c_size_t, c.POINTER(c.c_int)]
    lib.snapvere_ocr.restype = c.c_int
    assert lib.snapvere_ocr_available() == 1
    lib.snapvere_ocr_model_available.argtypes = [c.c_char_p]
    lib.snapvere_ocr_model_available.restype = c.c_int
    for invalid in (None, b"../eng", b"eng+deu", b"unknown"):
        assert lib.snapvere_ocr_model_available(invalid) == 0
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 40)
    width, height = 800, 140
    blank = bytes([255]) * (width * height)
    for lang, expected in FIXTURES:
        assert lib.snapvere_ocr_model_available(lang) == 1
        out = c.create_string_buffer(262144)
        score = c.c_int(999)
        assert lib.snapvere_ocr(blank, width, height, lang, callback(lambda *_: False),
                                None, out, len(out), c.byref(score)) == 0
        assert not out.value.strip() and score.value == -1
        image = Image.new("L", (width, height), 255)
        ImageDraw.Draw(image).text((32, 40), expected, font=font, fill=0)
        start = time.monotonic()
        assert lib.snapvere_ocr(image.tobytes(), width, height, lang, callback(lambda *_: False),
                                None, out, len(out), c.byref(score)) == 0
        elapsed = (time.monotonic() - start) * 1000
        recognized = out.value.decode("utf-8").strip()
        assert recognized == expected, (lang, expected, recognized)
        assert 0 <= score.value <= 100, score.value
        print(f"{lang.decode()}: {recognized!r}; mean confidence={score.value}; {elapsed:.1f} ms")
        assert lib.snapvere_ocr(blank, width, height, lang, callback(lambda *_: True),
                                None, out, len(out), c.byref(score)) == 3
        assert score.value == -1 and not out.value
        assert lib.snapvere_ocr(blank, width, height, lang, callback(lambda *_: False),
                                None, out, 1, c.byref(score)) == 4
        assert score.value == -1 and not out.value
    print("Local Tesseract C adapter: three real text fixtures, blank input, confidence, pre-cancel and invalid capacity verified")
