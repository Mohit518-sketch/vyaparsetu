"""VyaparSetu OMR microservice (Flask). Run: python app.py  (port 8001) or gunicorn -b 0.0.0.0:8001 app:app"""
import base64
import os
import re

from flask import Flask, Response, jsonify, request

import omr_core as core

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024


@app.get("/health")
def health():
    return jsonify(ok=True, service="vyaparsetu-omr")


@app.get("/sheet.png")
def sheet():
    ref = re.sub(r"[^A-Za-z0-9\-]", "", request.args.get("ref", ""))[:24]
    amount = re.sub(r"[^0-9.]", "", request.args.get("amount", ""))[:12]
    return Response(core.encode_png(core.generate_sheet(ref, amount)), mimetype="image/png",
                    headers={"Content-Disposition": 'inline; filename="vyaparsetu-payment-sheet.png"'})


def _read_payload() -> bytes:
    if request.files.get("image"):
        return request.files["image"].read()
    data = (request.get_json(silent=True) or {}).get("image", "")
    if not isinstance(data, str) or not data:
        raise core.OmrError("bad_request", "Send the photo as JSON {image: <base64 or data-URL>} or as a multipart file named 'image'")
    data = data.split(",", 1)[1] if data.startswith("data:") else data
    try:
        return base64.b64decode(data, validate=False)
    except Exception:
        raise core.OmrError("bad_request", "Image is not valid base64")


@app.post("/scan")
def scan():
    try:
        result = core.scan(core.decode_image(_read_payload()))
        return jsonify(result.to_json())
    except core.OmrError as e:
        status = 400 if e.code in ("bad_request", "bad_image") else 422
        return jsonify(ok=False, error=e.message, code=e.code, **e.extra), status


@app.errorhandler(413)
def too_big(_):
    return jsonify(ok=False, error="Image is too large (max 8 MB)", code="too_large"), 413


if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", "8001")))
