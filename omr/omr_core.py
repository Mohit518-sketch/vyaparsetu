"""
VyaparSetu OMR core: generate the payment-mode sheet and read it from a photo.

Sheet layout (canonical size 840 x 600 px)
  - 4 black corner squares. The top-left one is LARGER, so the scanner knows the sheet's
    orientation even if the photo is rotated or upside-down.
  - 3 bubbles in a row: UPI, Cash, Card.

Reading pipeline
  1. grayscale + threshold (Otsu, with an adaptive fallback for uneven light)
  2. find the 4 corner squares (square-ish, solid contours)
  3. order them clockwise starting at the big square, perspective-warp to the canonical sheet
  4. flatten the lighting, then measure how much of each bubble's inner disc is dark ink
  5. exactly one bubble above the threshold -> that is the payment mode
"""
from __future__ import annotations

import base64
import itertools
import math
from dataclasses import dataclass, field

import cv2
import numpy as np

SHEET_W, SHEET_H = 840, 600
MODES = ["UPI", "Cash", "Card"]
BUBBLE_Y = 330
BUBBLE_X = {"UPI": 210, "Cash": 420, "Card": 630}
BUBBLE_R = 34
# corner marker centres in canonical order: top-left(big), top-right, bottom-right, bottom-left
MARKERS = [(60, 60, 80), (780, 60, 56), (780, 540, 56), (60, 540, 56)]

FILL_THRESHOLD = 0.40      # share of dark pixels in the inner disc that counts as "filled"
INNER = 0.70               # inner-disc radius as a share of the bubble radius (ignores the printed ring)
DARK = 0.65                # a pixel is "ink" if it is darker than 65 % of the local paper brightness
MAX_SIDE = 1400            # photos are down-scaled to this before processing


class OmrError(Exception):
    def __init__(self, code: str, message: str, **extra):
        super().__init__(message)
        self.code, self.message, self.extra = code, message, extra


@dataclass
class OmrResult:
    pay_mode: str
    confidence: float
    fills: dict
    warnings: list = field(default_factory=list)
    preview: str = ""

    def to_json(self):
        return {"ok": True, "payMode": self.pay_mode, "confidence": self.confidence, "fills": self.fills,
                "warnings": self.warnings, "preview": self.preview}


# --------------------------------------------------------------------------- sheet
def generate_sheet(ref: str = "", amount: str = "") -> np.ndarray:
    img = np.full((SHEET_H, SHEET_W, 3), 255, np.uint8)
    for cx, cy, size in MARKERS:
        h = size // 2
        cv2.rectangle(img, (cx - h, cy - h), (cx + h, cy + h), (0, 0, 0), -1)
    ink = (40, 40, 40)
    cv2.putText(img, "VYAPARSETU  PAYMENT SHEET", (150, 72), cv2.FONT_HERSHEY_DUPLEX, 0.95, ink, 2, cv2.LINE_AA)
    cv2.putText(img, "Fill ONE bubble completely with a dark pen", (150, 140), cv2.FONT_HERSHEY_SIMPLEX, 0.8, ink, 2, cv2.LINE_AA)
    line = " ".join(p for p in [f"Bill {ref}" if ref else "", f"   Amount Rs {amount}" if amount else ""] if p)
    if line:
        cv2.putText(img, line, (150, 190), cv2.FONT_HERSHEY_SIMPLEX, 0.75, ink, 2, cv2.LINE_AA)
    for m, x in BUBBLE_X.items():
        cv2.circle(img, (x, BUBBLE_Y), BUBBLE_R, ink, 3, cv2.LINE_AA)
        (tw, _), _ = cv2.getTextSize(m, cv2.FONT_HERSHEY_DUPLEX, 1.0, 2)
        cv2.putText(img, m, (x - tw // 2, BUBBLE_Y + 85), cv2.FONT_HERSHEY_DUPLEX, 1.0, ink, 2, cv2.LINE_AA)
    cv2.putText(img, "Keep all 4 black corner squares inside the photo", (180, 500), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (110, 110, 110), 1, cv2.LINE_AA)
    return img


def encode_png(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", img)
    return buf.tobytes()


# --------------------------------------------------------------------------- reading
def decode_image(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise OmrError("bad_image", "That file is not a readable image")
    h, w = img.shape[:2]
    if max(h, w) > MAX_SIDE:
        s = MAX_SIDE / max(h, w)
        img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    return img


def _odd(n: int) -> int:
    n = int(n)
    return n if n % 2 else n + 1


def _candidates(binary: np.ndarray, img_area: float):
    cnts, _ = cv2.findContours(binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in cnts:
        a = cv2.contourArea(c)
        if a < img_area * 0.0004 or a > img_area * 0.06:
            continue
        approx = cv2.approxPolyDP(c, 0.05 * cv2.arcLength(c, True), True)
        if len(approx) != 4 or not cv2.isContourConvex(approx):
            continue
        (cx, cy), (rw, rh), _ = cv2.minAreaRect(c)
        if min(rw, rh) < 1 or min(rw, rh) / max(rw, rh) < 0.6:
            continue
        if a / (rw * rh) < 0.88:        # squares fill their bounding box; circles (0.785) do not
            continue
        out.append((cx, cy, a))
    return out


def _poly_area(pts) -> float:
    x, y = zip(*pts)
    return 0.5 * abs(sum(x[i] * y[(i + 1) % 4] - x[(i + 1) % 4] * y[i] for i in range(4)))


def _order_clockwise(pts):
    cx = sum(p[0] for p in pts) / len(pts)
    cy = sum(p[1] for p in pts) / len(pts)
    return sorted(pts, key=lambda p: math.atan2(p[1] - cy, p[0] - cx))   # y grows downwards -> clockwise


def find_corners(gray: np.ndarray):
    """Return the 4 corner centres, clockwise, starting with the big (top-left) marker."""
    h, w = gray.shape
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    attempts = []
    _, otsu = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    attempts.append(otsu)
    attempts.append(cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, _odd(min(h, w) // 5), 14))
    for binary in attempts:
        cands = sorted(_candidates(binary, float(h * w)), key=lambda c: -c[2])[:10]
        if len(cands) < 4:
            continue
        best, best_area = None, 0.0
        for combo in itertools.combinations(cands, 4):
            ordered = _order_clockwise([(c[0], c[1], c[2]) for c in combo])
            area = _poly_area([(p[0], p[1]) for p in ordered])
            areas = sorted(c[2] for c in combo)
            # three markers have the same size; the fourth is the big one
            if areas[2] > 0 and areas[2] / max(areas[0], 1) > 1.8:
                continue
            if area > best_area:
                best, best_area = ordered, area
        if best is None or best_area < 0.08 * h * w:
            continue
        big = max(range(4), key=lambda i: best[i][2])
        others = sorted(p[2] for i, p in enumerate(best) if i != big)
        if best[big][2] < 1.25 * others[1]:
            big = min(range(4), key=lambda i: best[i][0] + best[i][1])   # orientation marker unclear: assume upright
        seq = best[big:] + best[:big]
        return [(p[0], p[1]) for p in seq]
    raise OmrError("no_sheet", "Could not find the 4 black corner squares. Lay the sheet flat, keep all corners in the photo and use good light.")


def warp_sheet(img: np.ndarray):
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    src = np.array(find_corners(gray), np.float32)
    dst = np.array([(m[0], m[1]) for m in MARKERS], np.float32)
    M = cv2.getPerspectiveTransform(src, dst)
    warped = cv2.warpPerspective(gray, M, (SHEET_W, SHEET_H), flags=cv2.INTER_CUBIC, borderValue=255)
    color = cv2.warpPerspective(img, M, (SHEET_W, SHEET_H), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))
    return warped, color


def flatten_lighting(gray: np.ndarray) -> np.ndarray:
    """Divide by an estimate of the paper brightness so shadows/gradients disappear (1.0 = clean paper)."""
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (91, 91))     # larger than a bubble, so ink is removed from the estimate
    bg = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, k)
    bg = cv2.GaussianBlur(bg, (0, 0), 15).astype(np.float32)
    return np.clip(gray.astype(np.float32) / np.maximum(bg, 1.0), 0, 1.2)


def bubble_fills(norm: np.ndarray) -> dict:
    fills = {}
    yy, xx = np.ogrid[:SHEET_H, :SHEET_W]
    for m, cx in BUBBLE_X.items():
        mask = (xx - cx) ** 2 + (yy - BUBBLE_Y) ** 2 <= (BUBBLE_R * INNER) ** 2
        fills[m] = round(float((norm[mask] < DARK).mean()), 3)
    return fills


def _preview(color: np.ndarray, fills: dict, chosen: str | None) -> str:
    vis = color.copy()
    for m, x in BUBBLE_X.items():
        on = fills[m] >= FILL_THRESHOLD
        col = (0, 160, 0) if m == chosen else (0, 0, 220) if on else (170, 170, 170)
        cv2.circle(vis, (x, BUBBLE_Y), BUBBLE_R + 10, col, 4, cv2.LINE_AA)
        cv2.putText(vis, f"{int(fills[m] * 100)}%", (x - 28, BUBBLE_Y - 55), cv2.FONT_HERSHEY_SIMPLEX, 0.9, col, 2, cv2.LINE_AA)
    vis = cv2.resize(vis, (420, 300), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", vis, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


def scan(img: np.ndarray) -> OmrResult:
    gray, color = warp_sheet(img)
    warnings = []
    if cv2.Laplacian(gray, cv2.CV_64F).var() < 60:
        warnings.append("The photo looks blurry. Hold the phone steady and retake it if the result looks wrong.")
    fills = bubble_fills(flatten_lighting(gray))
    marked = [m for m in MODES if fills[m] >= FILL_THRESHOLD]
    if not marked:
        raise OmrError("no_mark", "No bubble is filled. Fill exactly one bubble completely.", fills=fills, preview=_preview(color, fills, None))
    if len(marked) > 1:
        raise OmrError("multiple_marks", f"More than one bubble is filled ({', '.join(marked)}). Use a fresh sheet and fill only one.", fills=fills, preview=_preview(color, fills, None))
    mode = marked[0]
    second = max(v for k, v in fills.items() if k != mode)
    conf = round(max(0.0, min(1.0, fills[mode] - second)), 2)
    return OmrResult(mode, conf, fills, warnings, _preview(color, fills, mode))
