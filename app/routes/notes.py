from flask import Blueprint, jsonify, request, send_file
from werkzeug.exceptions import BadRequest

from app.services.markdown_service import render_markdown
from app.services.vault_service import (
    delete_note,
    move_note,
    note_backlinks,
    read_asset,
    read_note,
    save_diagram_snapshot,
    save_image_asset,
    save_note,
    search_notes,
)

notes = Blueprint("notes", __name__)


@notes.get("/notes")
def get_note():
    path = request.args.get("path", "")
    return jsonify(read_note(path))


@notes.put("/notes")
def put_note():
    payload = request.get_json(silent=True) or {}
    result = save_note(payload.get("path", ""), payload.get("content", ""))
    return jsonify(result)


@notes.patch("/notes")
def patch_note():
    payload = request.get_json(silent=True) or {}
    return jsonify(move_note(payload.get("source", ""), payload.get("target", "")))


@notes.delete("/notes")
def remove_note():
    delete_note(request.args.get("path", ""))
    return jsonify({"deleted": True})


@notes.post("/notes/preview")
def preview_note():
    payload = request.get_json(silent=True) or {}
    content = payload.get("content", "")
    if not isinstance(content, str) or len(content) > 2_000_000:
        from werkzeug.exceptions import BadRequest
        raise BadRequest("Contenido Markdown no válido.")
    return jsonify({"html": render_markdown(content)})


@notes.post("/assets")
def upload_asset():
    image = request.files.get("image")
    if image is None:
        raise BadRequest("Selecciona una imagen.")
    asset = save_image_asset(image.stream.read(8 * 1024 * 1024 + 1))
    return jsonify(asset), 201


@notes.get("/assets/<filename>")
def get_asset(filename: str):
    path, content_type = read_asset(filename)
    response = send_file(path, mimetype=content_type, conditional=True, max_age=31536000)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if content_type == "image/svg+xml":
        response.headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    return response


@notes.post("/diagrams/snapshot")
def snapshot_diagram():
    payload = request.get_json(silent=True) or {}
    path = payload.get("path")
    if not isinstance(path, str):
        raise BadRequest("Selecciona un diagrama guardado.")
    return jsonify(save_diagram_snapshot(path)), 201


@notes.get("/search")
def search():
    return jsonify({"results": search_notes(request.args.get("q", ""))})


@notes.get("/backlinks")
def backlinks():
    return jsonify({"results": note_backlinks(request.args.get("path", ""))})
