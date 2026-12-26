from flask import Blueprint, jsonify, render_template

from app.services.vault_service import list_vaults, recent_notes, rebuild_index, vault_root

dashboard = Blueprint("dashboard", __name__)


@dashboard.get("/")
def home():
    return render_template("dashboard.html")


@dashboard.get("/health")
def health():
    return jsonify({"status": "ok"})


@dashboard.get("/api/dashboard")
def dashboard_data():
    return jsonify({
        "vault": vault_root().name,
        "vaults": list_vaults(),
        "recent": recent_notes(),
    })


@dashboard.post("/api/index/rebuild")
def index_rebuild():
    return jsonify({"indexed": rebuild_index()})
