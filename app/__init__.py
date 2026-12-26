import secrets
from pathlib import Path

from flask import Flask, jsonify, request
from flask_wtf.csrf import CSRFProtect
from werkzeug.exceptions import HTTPException

from config import DATABASE_PATH, INSTANCE_DIR, VAULTS_DIR
from app.services import database, vault_service

csrf = CSRFProtect()


def _secret_key() -> str:
    key_path = INSTANCE_DIR / "secret_key"
    if key_path.exists():
        return key_path.read_text(encoding="utf-8").strip()
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key = secrets.token_hex(32)
    key_path.write_text(key, encoding="utf-8")
    key_path.chmod(0o600)
    return key


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__, instance_path=str(INSTANCE_DIR), instance_relative_config=True)
    app.config.from_mapping(
        SECRET_KEY=test_config.get("SECRET_KEY") if test_config and "SECRET_KEY" in test_config else _secret_key(),
        MAX_CONTENT_LENGTH=10 * 1024 * 1024,
        DATABASE=str(DATABASE_PATH),
        VAULTS_DIR=str(VAULTS_DIR),
        WTF_CSRF_TIME_LIMIT=None,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
    )
    if test_config:
        app.config.update(test_config)
        if "DATABASE" not in test_config:
            app.config["DATABASE"] = str(Path(app.config["INSTANCE_PATH"]) / "test.db")
    Path(app.config["DATABASE"]).parent.mkdir(parents=True, exist_ok=True)
    Path(app.config["VAULTS_DIR"]).mkdir(parents=True, exist_ok=True)

    csrf.init_app(app)
    with app.app_context():
        database.init_db()
        vault_service.ensure_default_vault()
        vault_service.rebuild_index()

    from app.routes import register_routes

    register_routes(app)

    @app.errorhandler(HTTPException)
    def handle_http_error(error):
        if request.path.startswith("/api/"):
            return jsonify({"description": error.description}), error.code
        return error

    return app
