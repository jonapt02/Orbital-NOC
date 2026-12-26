from app.routes.dashboard import dashboard
from app.routes.network_lab import network_lab
from app.routes.notes import notes
from app.routes.vault import vault


def register_routes(app):
    app.register_blueprint(dashboard)
    app.register_blueprint(vault, url_prefix="/api")
    app.register_blueprint(notes, url_prefix="/api")
    app.register_blueprint(network_lab, url_prefix="/api")
