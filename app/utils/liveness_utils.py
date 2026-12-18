import base64
import hmac
import hashlib
import json
import logging
import os
import secrets
import threading
import time
import urllib.request
from collections import OrderedDict

import numpy as np

try:
    import cv2
except ImportError:
    cv2 = None

from app.utils.face_utils import get_face_pipeline, get_models_dir

logger = logging.getLogger(__name__)

MINIFASNET_V2_URL = (
    "https://github.com/yakhyo/face-anti-spoofing/releases/download/weights/MiniFASNetV2.onnx"
)
MINIFASNET_V2_FILENAME = "MiniFASNetV2.onnx"

# Gentle high-contrast screen glow tints used for sub-second chromatic liveness
FLASH_COLOR_PALETTE = {
    "cyan": {"rgb": (0, 225, 255), "glow_css": "rgba(0, 225, 255, 0.36)"},
    "amber": {"rgb": (255, 185, 35), "glow_css": "rgba(255, 185, 35, 0.36)"},
    "magenta": {"rgb": (240, 65, 255), "glow_css": "rgba(240, 65, 255, 0.34)"},
    "emerald": {"rgb": (35, 235, 145), "glow_css": "rgba(35, 235, 145, 0.34)"},
}

_antispoof_net = None
_net_lock = threading.Lock()
_used_nonces = OrderedDict()
_nonce_lock = threading.Lock()
MAX_NONCE_CACHE = 2500
CHALLENGE_TTL_SECONDS = 45


def ensure_antispoof_model():
    """Ensure MiniFASNetV2.onnx exists locally in app/models/ and return its path."""
    models_dir = get_models_dir()
    model_path = os.path.join(models_dir, MINIFASNET_V2_FILENAME)
    if os.path.exists(model_path) and os.path.getsize(model_path) > 500000:
        return model_path

    headers = {"User-Agent": "Mozilla/5.0"}
    logger.info(f"Downloading MiniFASNetV2 anti-spoof model from {MINIFASNET_V2_URL}...")
    try:
        req = urllib.request.Request(MINIFASNET_V2_URL, headers=headers)
        with urllib.request.urlopen(req, timeout=30) as resp, open(model_path, "wb") as out_f:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                out_f.write(chunk)
        logger.info(f"Saved {MINIFASNET_V2_FILENAME} ({os.path.getsize(model_path)} bytes)")
    except Exception as e:
        logger.warning(f"Could not download {MINIFASNET_V2_FILENAME}: {e}")
    return model_path


def get_antispoof_net():
    """Return cached OpenCV DNN net for MiniFASNetV2, or None if unavailable."""
    global _antispoof_net
    if _antispoof_net is not None:
        return _antispoof_net

    if cv2 is None or not hasattr(cv2, "dnn"):
        return None

    with _net_lock:
        if _antispoof_net is not None:
            return _antispoof_net
        try:
            model_path = ensure_antispoof_model()
            if os.path.exists(model_path) and os.path.getsize(model_path) > 500000:
                net = cv2.dnn.readNetFromONNX(model_path)
                net.setPreferableBackend(cv2.dnn.DNN_BACKEND_DEFAULT)
                net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
                _antispoof_net = net
                logger.info("Initialized MiniFASNetV2 OpenCV DNN anti-spoofing pipeline.")
        except Exception as e:
            logger.warning(f"Failed to initialize MiniFASNetV2 ONNX: {e}")
    return _antispoof_net


def _b64url_encode(raw_bytes):
    return base64.urlsafe_b64encode(raw_bytes).rstrip(b"=").decode("ascii")


def _b64url_decode(val):
    padded = val + "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(padded.encode("ascii"))


def issue_liveness_challenge(company_id, secret_key):
    """Create a short-lived HMAC-signed anti-spoofing challenge for micro-burst capture."""
    color_name = secrets.choice(list(FLASH_COLOR_PALETTE.keys()))
    color_meta = FLASH_COLOR_PALETTE[color_name]
    payload = {
        "n": secrets.token_hex(12),
        "c": color_name,
        "cid": str(company_id or ""),
        "iat": int(time.time()),
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    sig = hmac.new(str(secret_key).encode("utf-8"), raw, hashlib.sha256).digest()
    token = f"{_b64url_encode(raw)}.{_b64url_encode(sig)}"
    return {
        "challenge_token": token,
        "flash_color": color_name,
        "glow_css": color_meta["glow_css"],
        "rgb": list(color_meta["rgb"]),
        "ttl_seconds": CHALLENGE_TTL_SECONDS,
    }


def verify_and_consume_challenge(token, company_id, secret_key):
    """Validate challenge signature, expiry, tenant scope, and single-use nonce."""
    if not token or not isinstance(token, str) or "." not in token:
        return False, None, "Missing liveness challenge token."

    try:
        raw_part, sig_part = token.split(".", 1)
        raw = _b64url_decode(raw_part)
        sig = _b64url_decode(sig_part)
        expected = hmac.new(str(secret_key).encode("utf-8"), raw, hashlib.sha256).digest()
        if not hmac.compare_digest(sig, expected):
            return False, None, "Invalid liveness challenge signature."

        payload = json.loads(raw.decode("utf-8"))
        iat = int(payload.get("iat") or 0)
        now = int(time.time())
        if now - iat > CHALLENGE_TTL_SECONDS or iat - now > 10:
            return False, None, "Liveness challenge expired. Please try scanning again."

        if str(payload.get("cid") or "") != str(company_id or ""):
            return False, None, "Challenge scope mismatch."

        nonce = str(payload.get("n") or "")
        color_name = str(payload.get("c") or "")
        if not nonce or color_name not in FLASH_COLOR_PALETTE:
            return False, None, "Malformed liveness challenge payload."

        with _nonce_lock:
            if nonce in _used_nonces:
                return False, None, "Liveness challenge already used."
            _used_nonces[nonce] = now
            while len(_used_nonces) > MAX_NONCE_CACHE:
                _used_nonces.popitem(last=False)

        return True, FLASH_COLOR_PALETTE[color_name]["rgb"], None
    except Exception:
        return False, None, "Invalid liveness challenge format."


def decode_base64_bgr(b64_str):
    """Decode base64 JPEG/PNG string into an OpenCV BGR ndarray."""
    if cv2 is None or not b64_str or not isinstance(b64_str, str):
        return None
    try:
        raw = b64_str.split(",", 1)[1] if "," in b64_str else b64_str
        raw += "=" * (-len(raw) % 4)
        img_bytes = base64.b64decode(raw)
        nparr = np.frombuffer(img_bytes, np.uint8)
        return cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    except Exception:
        return None


def _detect_primary_face(bgr):
    """Detect highest-confidence face using cached YuNet detector. Returns [x,y,w,h,...] or None."""
    if bgr is None or bgr.size == 0:
        return None
    detector, _ = get_face_pipeline()
    if detector is None:
        return None

    h, w = bgr.shape[:2]
    detector.setInputSize((w, h))
    _, faces = detector.detect(bgr)
    if (faces is None or len(faces) == 0) and hasattr(detector, "setScoreThreshold"):
        try:
            detector.setScoreThreshold(0.32)
            _, faces = detector.detect(bgr)
            detector.setScoreThreshold(0.50)
        except Exception:
            pass

    if faces is None or len(faces) == 0:
        return None
    return max(faces, key=lambda f: float(f[-1]))


def _crop_face_for_fas(image_bgr, bbox_xywh, scale=2.7, out_w=80, out_h=80):
    """Expand bounding box by Silent-Face scale factor while clamping inside image bounds."""
    src_h, src_w = image_bgr.shape[:2]
    x, y, box_w, box_h = [float(v) for v in bbox_xywh[:4]]
    box_w = max(8.0, box_w)
    box_h = max(8.0, box_h)
    eff_scale = min((src_h - 1) / box_h, (src_w - 1) / box_w, scale)
    new_w = box_w * eff_scale
    new_h = box_h * eff_scale
    cx = x + box_w / 2.0
    cy = y + box_h / 2.0
    x1 = max(0, int(cx - new_w / 2.0))
    y1 = max(0, int(cy - new_h / 2.0))
    x2 = min(src_w - 1, int(cx + new_w / 2.0))
    y2 = min(src_h - 1, int(cy + new_h / 2.0))
    crop = image_bgr[y1 : y2 + 1, x1 : x2 + 1]
    if crop.size == 0:
        return None
    return cv2.resize(crop, (out_w, out_h))


def _score_minifasnet(image_bgr, bbox_xywh):
    """Run MiniFASNetV2 ONNX forward pass (~10-25ms CPU). Returns real probability [0..1] or None."""
    net = get_antispoof_net()
    if net is None or image_bgr is None or bbox_xywh is None:
        return None

    face_80 = _crop_face_for_fas(image_bgr, bbox_xywh, scale=2.7, out_w=80, out_h=80)
    if face_80 is None:
        return None

    # Upstream yakhyo/face-anti-spoofing passes raw float32 BGR [0..255] with index 1 == Real
    blob = cv2.dnn.blobFromImage(
        face_80,
        scalefactor=1.0,
        size=(80, 80),
        mean=(0.0, 0.0, 0.0),
        swapRB=False,
        crop=False,
    )
    with _net_lock:
        net.setInput(blob)
        logits = net.forward()[0]
    exp_l = np.exp(logits - np.max(logits))
    probs = exp_l / np.sum(exp_l)
    return float(probs[1])


def _analyze_screen_and_texture(image_bgr, bbox_xywh):
    """Fast OpenCV screen moiré, specular glare, and focus-plane checks (~10-15ms)."""
    h, w = image_bgr.shape[:2]
    x, y, bw, bh = [int(round(v)) for v in bbox_xywh[:4]]
    x1 = max(0, x)
    y1 = max(0, y)
    x2 = min(w, x + max(16, bw))
    y2 = min(h, y + max(16, bh))
    face_roi = image_bgr[y1:y2, x1:x2]
    if face_roi.size == 0 or face_roi.shape[0] < 24 or face_roi.shape[1] < 24:
        return {"moire_peak": 0.0, "glare_ratio": 0.0, "sharpness": 0.0}

    gray = cv2.resize(cv2.cvtColor(face_roi, cv2.COLOR_BGR2GRAY), (128, 128)).astype(np.float32)

    # 1. 2D FFT high-frequency periodic grid peak ratio (catches LCD/OLED subpixel moiré)
    f = np.fft.fftshift(np.fft.fft2(gray - np.mean(gray)))
    mag = np.log1p(np.abs(f))
    cy, cx = 64, 64
    yy, xx = np.ogrid[:128, :128]
    dist = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2)
    ring_mask = (dist >= 18) & (dist <= 58)
    ring_vals = mag[ring_mask]
    median_ring = float(np.median(ring_vals)) if ring_vals.size else 1.0
    p995_ring = float(np.percentile(ring_vals, 99.6)) if ring_vals.size else 0.0
    moire_peak = float(p995_ring / max(0.5, median_ring))

    # 2. Specular screen/glossy-photo glare ratio inside slightly wider ROI
    pad_x = int(bw * 0.25)
    pad_y = int(bh * 0.25)
    wx1, wy1 = max(0, x1 - pad_x), max(0, y1 - pad_y)
    wx2, wy2 = min(w, x2 + pad_x), min(h, y2 + pad_y)
    wide_roi = image_bgr[wy1:wy2, wx1:wx2]
    hsv = cv2.cvtColor(wide_roi, cv2.COLOR_BGR2HSV)
    glare_mask = (hsv[:, :, 2] >= 246) & (hsv[:, :, 1] <= 24)
    glare_ratio = float(np.mean(glare_mask))

    # 3. Micro-texture Laplacian sharpness inside inner face
    lap_var = float(cv2.Laplacian(gray, cv2.CV_32F).var())

    return {
        "moire_peak": round(moire_peak, 3),
        "glare_ratio": round(glare_ratio, 4),
        "sharpness": round(lap_var, 2),
    }


def _evaluate_burst_dynamics(burst_bgrs, primary_bbox, expected_flash_rgb=None):
    """
    Compare micro-burst frames (~300ms span) for frozen/injected images and
    live screen-glow reflection delta against the server-issued RGB tint.
    """
    if not burst_bgrs or len(burst_bgrs) < 2 or primary_bbox is None:
        return {"has_burst": False}

    f0 = burst_bgrs[0]
    h, w = f0.shape[:2]
    f_mid = burst_bgrs[1] if burst_bgrs[1].shape[:2] == (h, w) else cv2.resize(burst_bgrs[1], (w, h))
    f_last = burst_bgrs[-1] if burst_bgrs[-1].shape[:2] == (h, w) else cv2.resize(burst_bgrs[-1], (w, h))

    x, y, bw, bh = [int(round(v)) for v in primary_bbox[:4]]
    x1, y1 = max(0, x), max(0, y)
    x2, y2 = min(w, x + max(16, bw)), min(h, y + max(16, bh))

    roi0 = f0[y1:y2, x1:x2]
    roi1 = f_mid[y1:y2, x1:x2]
    roi_end = f_last[y1:y2, x1:x2]
    if roi0.size == 0 or roi1.size == 0 or roi_end.size == 0:
        return {"has_burst": False}

    mad_01 = float(np.mean(np.abs(roi1.astype(np.float32) - roi0.astype(np.float32))))
    mad_12 = float(np.mean(np.abs(roi_end.astype(np.float32) - roi1.astype(np.float32))))
    mad_max = max(mad_01, mad_12)

    # Chromatic Screen-Glow Reflection Score (compares face skin RGB shift vs ambient corner shift)
    reflection_corr = None
    if expected_flash_rgb is not None:
        # Center skin zone (forehead/nose/cheeks): avoid hair/outer edges
        ix1 = x1 + int((x2 - x1) * 0.22)
        ix2 = x1 + int((x2 - x1) * 0.78)
        iy1 = y1 + int((y2 - y1) * 0.20)
        iy2 = y1 + int((y2 - y1) * 0.78)
        inner0 = f0[iy1:iy2, ix1:ix2]
        inner1 = f_mid[iy1:iy2, ix1:ix2]
        if inner0.size > 0 and inner1.size > 0:
            # OpenCV BGR -> RGB
            mean0_rgb = np.mean(inner0, axis=(0, 1))[::-1]
            mean1_rgb = np.mean(inner1, axis=(0, 1))[::-1]
            face_delta = mean1_rgb - mean0_rgb

            # Subtract ambient auto-exposure drift using top corners outside face
            bg_top0 = f0[0 : max(8, h // 10), 0 : max(8, w // 10)]
            bg_top1 = f_mid[0 : max(8, h // 10), 0 : max(8, w // 10)]
            bg_delta = np.mean(bg_top1, axis=(0, 1))[::-1] - np.mean(bg_top0, axis=(0, 1))[::-1]
            net_delta = face_delta - (0.35 * bg_delta)

            # Remove pure luminance scalar shift so we isolate hue tint alignment
            net_centered = net_delta - np.mean(net_delta)
            target = np.array(expected_flash_rgb, dtype=np.float32)
            target_centered = target - np.mean(target)
            denom = float(np.linalg.norm(net_centered) * np.linalg.norm(target_centered))
            if denom > 0.25:
                reflection_corr = round(float(np.dot(net_centered, target_centered) / denom), 3)
            else:
                reflection_corr = 0.0

    return {
        "has_burst": True,
        "mad_max": round(mad_max, 3),
        "reflection_corr": reflection_corr,
    }


def evaluate_liveness(primary_bgr, burst_bgrs=None, expected_flash_rgb=None):
    """
    Sub-second multi-signal face anti-spoofing gate.
    Returns dict:
      {
        has_face: bool,
        is_live: bool,
        real_prob: float | None,
        spoof_reason: str | None,
        checks: dict,
        latency_ms: float
      }
    """
    t0 = time.perf_counter()

    if cv2 is None or primary_bgr is None:
        return {
            "has_face": False,
            "is_live": True,
            "real_prob": None,
            "spoof_reason": None,
            "checks": {"skipped": "opencv_unavailable"},
            "latency_ms": 0.0,
        }

    bbox = _detect_primary_face(primary_bgr)
    if bbox is None:
        return {
            "has_face": False,
            "is_live": False,
            "real_prob": None,
            "spoof_reason": None,
            "checks": {},
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    # 1. Deep MiniFASNetV2 inference (~12-25ms total for 1-2 frames)
    fas_scores = []
    s0 = _score_minifasnet(primary_bgr, bbox)
    if s0 is not None:
        fas_scores.append(s0)
    if burst_bgrs and len(burst_bgrs) >= 2:
        # Score last frame as well (baseline or post-glow) for temporal stability
        last_bbox = _detect_primary_face(burst_bgrs[-1])
        if last_bbox is None:
            return {
                "has_face": True,
                "is_live": False,
                "real_prob": s0,
                "spoof_reason": "Face disappeared during scan. Keep your live face centered.",
                "checks": {"face_continuity": False},
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            }
        s_last = _score_minifasnet(burst_bgrs[-1], last_bbox)
        if s_last is not None:
            fas_scores.append(s_last)

    avg_real_prob = round(float(np.mean(fas_scores)), 4) if fas_scores else None
    min_real_prob = round(float(np.min(fas_scores)), 4) if fas_scores else None

    # 2. Screen moiré, glare & focus checks
    sig = _analyze_screen_and_texture(primary_bgr, bbox)

    # 3. Micro-burst static-frame & chromatic screen-glow check
    burst_info = _evaluate_burst_dynamics(burst_bgrs, bbox, expected_flash_rgb=expected_flash_rgb)

    is_live = True
    spoof_reason = None

    # Rule A: Identical / zero-noise injected frames (photo/MP4 loop hack)
    if burst_info.get("has_burst") and burst_info.get("mad_max", 99.0) < 0.30:
        is_live = False
        spoof_reason = "Static or injected frame detected. Please use a live camera feed."

    # Rule B: Deep MiniFASNetV2 clearly classifies Print / Screen Replay
    elif avg_real_prob is not None and (avg_real_prob < 0.38 or (min_real_prob is not None and min_real_prob < 0.22)):
        is_live = False
        spoof_reason = "Spoof attempt detected: Printed photo or screen replay is not allowed."

    # Rule C: Borderline MiniFASNetV2 corroborated by LCD moiré, heavy glare, or anti-correlated flash
    elif avg_real_prob is not None and avg_real_prob < 0.58:
        suspicious_signals = 0
        if sig["moire_peak"] >= 1.95:
            suspicious_signals += 1
        if sig["glare_ratio"] >= 0.08:
            suspicious_signals += 1
        if burst_info.get("reflection_corr") is not None and burst_info["reflection_corr"] < -0.25:
            suspicious_signals += 1
        if suspicious_signals >= 1:
            is_live = False
            spoof_reason = "Spoof attempt detected: Screen glare or photo texture rejected."

    # Rule D: Even if MiniFASNet ONNX could not load, enforce strong moiré/glare & static-frame checks
    elif avg_real_prob is None:
        if sig["moire_peak"] >= 2.25 and sig["glare_ratio"] >= 0.10:
            is_live = False
            spoof_reason = "Screen display pattern detected. Please use your live face directly."

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    checks = {
        "real_prob": avg_real_prob,
        "min_real_prob": min_real_prob,
        **sig,
        **burst_info,
    }
    logger.info(f"Liveness check: is_live={is_live}, latency={latency_ms}ms, checks={checks}")

    return {
        "has_face": True,
        "is_live": is_live,
        "real_prob": avg_real_prob,
        "spoof_reason": spoof_reason,
        "checks": checks,
        "latency_ms": latency_ms,
        "primary_bbox": bbox,
    }
