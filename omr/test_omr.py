"""Run: python -m unittest -v test_omr   (simulates real phone photos of the sheet)"""
import unittest

import cv2
import numpy as np

import omr_core as core
from app import app


def fill(img, mode, radius=29, color=(60, 30, 20), jitter=(2, -3)):
    out = img.copy()
    x = core.BUBBLE_X[mode] + jitter[0]
    cv2.circle(out, (x, core.BUBBLE_Y + jitter[1]), radius, color, -1, cv2.LINE_AA)
    return out


def photo(sheet, angle=0.0, persp=0.0, shade=0.0, noise=0.0, scale=1.0, flip180=False, bg=(90, 120, 150), jpeg=85, seed=1):
    """Put the sheet on a table and 'photograph' it."""
    rng = np.random.default_rng(seed)
    if flip180:
        sheet = cv2.rotate(sheet, cv2.ROTATE_180)
    H, W = 1000, 1300
    canvas = np.full((H, W, 3), bg, np.uint8)
    canvas = cv2.add(canvas, rng.integers(0, 12, canvas.shape, dtype=np.uint8))
    h, w = sheet.shape[:2]
    s = scale
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    c = np.array([W / 2, H / 2])
    a = np.deg2rad(angle)
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    pts = []
    for i, (x, y) in enumerate(src):
        p = R @ (np.array([x - w / 2, y - h / 2]) * s) + c
        p += np.array([[1, 1], [-1, 1], [-1, -1], [1, -1]][i]) * persp * np.array([w, h]) * s * np.array([[0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1]][i] * np.array([1, 1])) * 0.2
        pts.append(p)
    M = cv2.getPerspectiveTransform(src, np.float32(pts))
    warped = cv2.warpPerspective(sheet, M, (W, H), dst=canvas, borderMode=cv2.BORDER_TRANSPARENT)
    img = warped.astype(np.float32)
    if shade:
        grad = np.linspace(1 - shade, 1 + shade * 0.3, W)[None, :, None]
        img = img * grad
    if noise:
        img += rng.normal(0, noise, img.shape)
    img = np.clip(img, 0, 255).astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, jpeg])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


class OmrTests(unittest.TestCase):
    def setUp(self):
        self.sheet = core.generate_sheet("VS260101-AB12", "204")

    def read(self, img):
        return core.scan(img)

    def test_clean_sheet_each_mode(self):
        for m in core.MODES:
            r = self.read(fill(self.sheet, m))
            self.assertEqual(r.pay_mode, m)
            self.assertGreater(r.confidence, 0.5)

    def test_rotated_and_tilted_photo(self):
        for m in core.MODES:
            for angle, persp in [(7, 0.0), (-12, 0.05), (4, -0.06)]:
                r = self.read(photo(fill(self.sheet, m), angle=angle, persp=persp, scale=1.1))
                self.assertEqual(r.pay_mode, m, f"{m} angle={angle} persp={persp}")

    def test_upside_down_and_sideways_does_not_swap_bubbles(self):
        for m in core.MODES:
            self.assertEqual(self.read(photo(fill(self.sheet, m), flip180=True, scale=1.1)).pay_mode, m)
            for ang in (90, -90):
                self.assertEqual(self.read(photo(fill(self.sheet, m), angle=ang, scale=1.0)).pay_mode, m, f"{m} rot {ang}")

    def test_uneven_light_noise_and_jpeg(self):
        for m in core.MODES:
            r = self.read(photo(fill(self.sheet, m), angle=5, shade=0.45, noise=10, jpeg=55, scale=1.05, seed=3))
            self.assertEqual(r.pay_mode, m)

    def test_light_pencil_mark(self):
        r = self.read(photo(fill(self.sheet, "Cash", color=(95, 95, 95)), angle=3))
        self.assertEqual(r.pay_mode, "Cash")

    def test_blank_sheet_is_rejected(self):
        with self.assertRaises(core.OmrError) as cm:
            self.read(photo(self.sheet, angle=3))
        self.assertEqual(cm.exception.code, "no_mark")

    def test_two_bubbles_is_rejected(self):
        img = fill(fill(self.sheet, "UPI"), "Card")
        with self.assertRaises(core.OmrError) as cm:
            self.read(photo(img))
        self.assertEqual(cm.exception.code, "multiple_marks")

    def test_small_stray_dot_is_not_a_mark(self):
        img = fill(self.sheet, "UPI", radius=8)
        with self.assertRaises(core.OmrError) as cm:
            self.read(photo(img))
        self.assertEqual(cm.exception.code, "no_mark")

    def test_not_a_sheet(self):
        noise = np.random.default_rng(0).integers(0, 255, (600, 800, 3), dtype=np.uint8)
        with self.assertRaises(core.OmrError) as cm:
            self.read(noise)
        self.assertEqual(cm.exception.code, "no_sheet")

    def test_hidden_corner_is_rejected(self):
        img = fill(self.sheet, "UPI").copy()
        cv2.rectangle(img, (700, 480), (840, 600), (255, 255, 255), -1)
        with self.assertRaises(core.OmrError):
            self.read(photo(img))


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.c = app.test_client()

    def test_health_and_sheet(self):
        self.assertEqual(self.c.get("/health").json["ok"], True)
        r = self.c.get("/sheet.png?ref=VS1&amount=99")
        self.assertEqual(r.mimetype, "image/png")
        img = cv2.imdecode(np.frombuffer(r.data, np.uint8), cv2.IMREAD_COLOR)
        self.assertEqual(img.shape[:2], (core.SHEET_H, core.SHEET_W))

    def test_scan_json_and_multipart(self):
        import base64
        ok, buf = cv2.imencode(".jpg", photo(fill(core.generate_sheet(), "Card"), angle=6))
        b64 = base64.b64encode(buf.tobytes()).decode()
        r = self.c.post("/scan", json={"image": "data:image/jpeg;base64," + b64})
        self.assertEqual((r.status_code, r.json["payMode"]), (200, "Card"))
        self.assertTrue(r.json["preview"].startswith("data:image/jpeg"))
        import io
        r2 = self.c.post("/scan", data={"image": (io.BytesIO(buf.tobytes()), "p.jpg")}, content_type="multipart/form-data")
        self.assertEqual(r2.json["payMode"], "Card")

    def test_scan_errors(self):
        self.assertEqual(self.c.post("/scan", json={}).status_code, 400)
        self.assertEqual(self.c.post("/scan", json={"image": "QUJD"}).status_code, 400)
        import base64
        ok, buf = cv2.imencode(".png", photo(core.generate_sheet()))
        r = self.c.post("/scan", json={"image": base64.b64encode(buf.tobytes()).decode()})
        self.assertEqual((r.status_code, r.json["code"]), (422, "no_mark"))


if __name__ == "__main__":
    unittest.main()
