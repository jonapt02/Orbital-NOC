from flask import Blueprint, jsonify, request
from werkzeug.exceptions import BadRequest

from app.services import vault_service

vault = Blueprint("vault", __name__)


@vault.get("/vaults")
def get_vaults():
    return jsonify({"vaults": vault_service.list_vaults(), "active": vault_service.vault_root().name})


@vault.post("/vaults")
def post_vault():
    payload = request.get_json(silent=True) or {}
    return jsonify(vault_service.create_vault(payload.get("name", ""))), 201


@vault.post("/vaults/active")
def switch_vault():
    payload = request.get_json(silent=True) or {}
    return jsonify(vault_service.activate_vault(payload.get("name", "")))


@vault.get("/tree")
def get_tree():
    return jsonify({"tree": vault_service.tree()})


@vault.post("/folders")
def post_folder():
    payload = request.get_json(silent=True) or {}
    path = payload.get("path")
    if not path:
        raise BadRequest("Falta la ruta de carpeta.")
    return jsonify(vault_service.create_folder(path)), 201
