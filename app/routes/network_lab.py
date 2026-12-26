from flask import Blueprint, jsonify, request
from werkzeug.exceptions import BadRequest

from app.services.vault_service import read_diagram, save_diagram

network_lab = Blueprint("network_lab", __name__)


@network_lab.get("/diagrams")
def get_diagram():
    return jsonify(read_diagram(request.args.get("path", "")))


@network_lab.put("/diagrams")
def put_diagram():
    payload = request.get_json(silent=True) or {}
    path = payload.get("path", "")
    diagram = payload.get("diagram")
    if not isinstance(diagram, dict):
        raise BadRequest("Falta el contenido del diagrama.")
    return jsonify(save_diagram(path, diagram))
