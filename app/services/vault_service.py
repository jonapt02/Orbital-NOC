import html
import json
import math
import re
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from flask import current_app
from werkzeug.exceptions import BadRequest, NotFound

from app.services.database import get_db

VAULT_CONFIG = ".orbital/vault.json"
SAFE_NAME = re.compile(r"^[^/\\\x00-\x1f]+$")
DEVICE_TYPES = {
    "Router", "Switch", "Multilayer Switch", "Hub", "Bridge", "PC", "Laptop",
    "Server", "Printer", "IP Phone", "Firewall", "IDS/IPS", "Access Point",
    "Wireless Router", "Wireless Client",
}
CABLE_TYPES = {"Ethernet", "Fiber", "Serial", "Wireless"}
NODE_FIELDS = {
    "id", "type", "name", "model", "x", "y", "ip", "mask", "gateway", "vlan",
    "description", "notes", "interfaces", "vlans",
}
EDGE_FIELDS = {"id", "type", "source", "sourceInterface", "target", "targetInterface", "label"}
IMAGE_MAX_BYTES = 8 * 1024 * 1024
ASSET_NAME = re.compile(r"^[a-f0-9]{32}\.(?:png|jpg|webp|svg)$")


def vault_root() -> Path:
    db = get_db()
    active = db.execute("SELECT value FROM settings WHERE key='active_vault'").fetchone()
    if active:
        root = Path(active["value"]).resolve()
        base = Path(current_app.config["VAULTS_DIR"]).resolve()
        if root.parent == base and root.is_dir():
            return root
    return ensure_default_vault()


def ensure_default_vault() -> Path:
    base = Path(current_app.config["VAULTS_DIR"]).resolve()
    base.mkdir(parents=True, exist_ok=True)
    default = base / "Orbital-Vault"
    default.mkdir(exist_ok=True)
    (default / ".orbital").mkdir(exist_ok=True)
    config_path = default / VAULT_CONFIG
    if not config_path.exists():
        config_path.write_text(json.dumps({"name": "Orbital-Vault", "version": 1}, indent=2), encoding="utf-8")
    db = get_db()
    db.execute(
        "INSERT OR IGNORE INTO settings(key, value) VALUES('active_vault', ?)",
        (str(default.resolve()),),
    )
    db.commit()
    return default.resolve()


def list_vaults() -> list[dict[str, str]]:
    base = Path(current_app.config["VAULTS_DIR"]).resolve()
    db = get_db()
    active_row = db.execute("SELECT value FROM settings WHERE key='active_vault'").fetchone()
    active = Path(active_row["value"]).resolve() if active_row else None
    result = []
    for path in sorted(base.iterdir()):
        if not path.is_dir() or path.is_symlink():
            continue
        result.append({"name": path.name, "active": path.resolve() == active})
    return result


def create_vault(name: str) -> dict[str, str]:
    name = _validate_name(name)
    base = Path(current_app.config["VAULTS_DIR"]).resolve()
    path = base / name
    if path.exists():
        raise BadRequest("Ya existe una bóveda con ese nombre.")
    path.mkdir()
    (path / ".orbital").mkdir()
    (path / VAULT_CONFIG).write_text(json.dumps({"name": name, "version": 1}, indent=2), encoding="utf-8")
    set_active_vault(path)
    return {"name": name, "active": True}


def set_active_vault(path: Path) -> None:
    base = Path(current_app.config["VAULTS_DIR"]).resolve()
    candidate = path.resolve()
    if candidate.parent != base or not candidate.is_dir() or candidate.is_symlink():
        raise BadRequest("La bóveda debe estar dentro de la carpeta de bóvedas de Orbital.")
    db = get_db()
    db.execute(
        "INSERT INTO settings(key, value) VALUES('active_vault', ?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (str(candidate),),
    )
    db.commit()


def activate_vault(name: str) -> dict[str, str]:
    name = _validate_name(name)
    base = Path(current_app.config["VAULTS_DIR"]).resolve()
    candidate = base / name
    if not candidate.is_dir() or candidate.is_symlink():
        raise NotFound("No se encontró la bóveda.")
    set_active_vault(candidate)
    return {"name": name, "active": True}


def resolve_path(relative: str, *, must_exist: bool = False) -> Path:
    root = vault_root()
    if not relative or "\\" in relative or "\x00" in relative:
        raise BadRequest("Ruta de bóveda no válida.")
    parts = relative.split("/")
    if any(not part or part in {".", ".."} or part.startswith(".") for part in parts):
        raise BadRequest("Ruta de bóveda no válida.")
    candidate = (root / relative).resolve()
    if candidate == root or root not in candidate.parents:
        raise BadRequest("La ruta sale de la bóveda.")
    if must_exist and not candidate.is_file() and not candidate.is_dir():
        raise NotFound("No se encontró el archivo.")
    return candidate


def tree() -> list[dict[str, Any]]:
    root = vault_root()

    def walk(folder: Path) -> list[dict[str, Any]]:
        entries = []
        for path in sorted(folder.iterdir(), key=lambda item: (not item.is_dir(), item.name.casefold())):
            if path.is_symlink() or path.name.startswith("."):
                continue
            relative = path.relative_to(root).as_posix()
            if path.is_dir():
                entries.append({"name": path.name, "path": relative, "kind": "folder", "children": walk(path)})
            elif path.suffix.lower() in {".md", ".json"}:
                entries.append({"name": path.name, "path": relative, "kind": "diagram" if path.suffix == ".json" else "note"})
        return entries

    return walk(root)


def read_note(relative: str) -> dict[str, str]:
    path = resolve_path(relative, must_exist=True)
    if path.suffix.lower() != ".md":
        raise BadRequest("El archivo solicitado no es una nota Markdown.")
    return {"path": relative, "title": path.stem, "content": path.read_text(encoding="utf-8")}


def save_note(relative: str, content: str) -> dict[str, str]:
    relative = _validate_relative_file(relative, ".md")
    if not isinstance(content, str) or len(content) > 2_000_000:
        raise BadRequest("La nota excede el tamaño permitido.")
    path = resolve_path(relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    _index_note(relative, content)
    return {"path": relative, "title": path.stem, "updated_at": _now()}


def move_note(source_relative: str, target_relative: str) -> dict[str, str]:
    source_relative = _validate_relative_file(source_relative, ".md")
    target_relative = _validate_relative_file(target_relative, ".md")
    source = resolve_path(source_relative, must_exist=True)
    target = resolve_path(target_relative)
    if target.exists():
        raise BadRequest("Ya existe una nota con ese nombre.")
    target.parent.mkdir(parents=True, exist_ok=True)
    source.rename(target)
    db = get_db()
    db.execute("DELETE FROM notes WHERE vault=? AND path=?", (str(vault_root()), source_relative))
    db.execute("DELETE FROM note_search WHERE vault=? AND path=?", (str(vault_root()), source_relative))
    _index_note_db(db, str(vault_root()), target_relative, target.stem, target.read_text(encoding="utf-8"))
    db.commit()
    return {"path": target_relative, "title": target.stem}


def delete_note(relative: str) -> None:
    path = resolve_path(relative, must_exist=True)
    if path.suffix.lower() != ".md":
        raise BadRequest("El archivo solicitado no es una nota Markdown.")
    path.unlink()
    db = get_db()
    db.execute("DELETE FROM notes WHERE vault=? AND path=?", (str(vault_root()), relative))
    db.execute("DELETE FROM note_search WHERE vault=? AND path=?", (str(vault_root()), relative))
    db.commit()


def create_folder(relative: str) -> dict[str, str]:
    if not isinstance(relative, str) or "\\" in relative or not relative:
        raise BadRequest("Nombre de carpeta no válido.")
    parts = relative.split("/")
    if any(not part or part in {".", ".."} or part.startswith(".") or not SAFE_NAME.fullmatch(part) for part in parts):
        raise BadRequest("Nombre de carpeta no válido.")
    path = resolve_path(relative)
    path.mkdir(parents=True, exist_ok=False)
    return {"path": relative}


def save_diagram(relative: str, data: dict[str, Any]) -> dict[str, str]:
    relative = _validate_relative_file(relative, ".json")
    _validate_diagram(data)
    path = resolve_path(relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    return {"path": relative, "name": data.get("name", path.stem)}


def read_diagram(relative: str) -> dict[str, Any]:
    path = resolve_path(relative, must_exist=True)
    if path.suffix.lower() != ".json":
        raise BadRequest("El archivo solicitado no es un diagrama JSON.")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise BadRequest("El JSON del diagrama no es válido.") from error
    _validate_diagram(data)
    return data


def save_image_asset(content: bytes) -> dict[str, str]:
    if not content or len(content) > IMAGE_MAX_BYTES:
        raise BadRequest("La imagen está vacía o supera el límite de 8 MB.")
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        extension = "png"
    elif content.startswith(b"\xff\xd8\xff"):
        extension = "jpg"
    elif len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        extension = "webp"
    else:
        raise BadRequest("Formato de imagen no válido. Usa PNG, JPG o WebP.")
    filename = f"{secrets.token_hex(16)}.{extension}"
    assets = _assets_directory()
    with (assets / filename).open("xb") as image_file:
        image_file.write(content)
    return {"filename": filename}


def save_diagram_snapshot(relative: str) -> dict[str, str]:
    data = read_diagram(relative)
    filename = f"{secrets.token_hex(16)}.svg"
    assets = _assets_directory()
    with (assets / filename).open("x", encoding="utf-8") as snapshot_file:
        snapshot_file.write(_render_diagram_svg(data))
    return {"filename": filename, "name": data["name"]}


def read_asset(filename: str) -> tuple[Path, str]:
    if not ASSET_NAME.fullmatch(filename):
        raise NotFound("No se encontró el recurso.")
    path = resolve_path(f"assets/{filename}", must_exist=True)
    content_types = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
    }
    return path, content_types[path.suffix]


def _assets_directory() -> Path:
    assets = vault_root() / "assets"
    if assets.is_symlink() or (assets.exists() and not assets.is_dir()):
        raise BadRequest("No se puede utilizar la ruta de recursos de esta bóveda.")
    assets.mkdir(exist_ok=True)
    return assets


def _render_diagram_svg(data: dict[str, Any]) -> str:
    nodes = data["nodes"]
    nodes_by_id = {node["id"]: node for node in nodes}
    min_x = min((node["x"] for node in nodes), default=0)
    min_y = min((node["y"] for node in nodes), default=0)
    width = max(200, max((node["x"] for node in nodes), default=0) - min_x + 200)
    height = max(140, max((node["y"] for node in nodes), default=0) - min_y + 140)
    edges = []
    for edge in data["edges"]:
        source = nodes_by_id[edge["source"]]
        target = nodes_by_id[edge["target"]]
        x1, y1 = source["x"] - min_x + 100, source["y"] - min_y + 80
        x2, y2 = target["x"] - min_x + 100, target["y"] - min_y + 80
        label = f"{edge.get('sourceInterface', '?')} ↔ {edge.get('targetInterface', '?')}"
        if edge.get("label"):
            label = f"{edge['label']} · {label}"
        port_vlans = []
        for node, interface_name in (
            (source, edge.get("sourceInterface", "")),
            (target, edge.get("targetInterface", "")),
        ):
            port = next((item for item in node.get("interfaces", []) if item["name"] == interface_name), {})
            if port.get("vlan") is not None:
                port_vlans.append(f"VLAN {port['vlan']}")
        label += f" · {' ↔ '.join(port_vlans) if port_vlans else edge.get('type', '')}"
        edges.append(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#64748b" stroke-width="2"/>'
            f'<text x="{(x1 + x2) / 2}" y="{(y1 + y2) / 2 - 7}" text-anchor="middle" '
            f'font-size="12" fill="#334155">{html.escape(label)}</text>'
        )
    cards = []
    for node in nodes:
        x, y = node["x"] - min_x + 20, node["y"] - min_y + 40
        cards.append(
            f'<g transform="translate({x},{y})">'
            '<rect width="160" height="80" rx="5" fill="#fff" stroke="#cbd5e1" stroke-width="2"/>'
            f'<text x="80" y="36" text-anchor="middle" font-size="15" font-weight="600" '
            f'fill="#111">{html.escape(node["name"])}</text>'
            f'<text x="80" y="60" text-anchor="middle" font-size="12" '
            f'fill="#64748b">{html.escape(node["type"])}</text></g>'
        )
    title = html.escape(data["name"])
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        'font-family="Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', sans-serif" '
        f'viewBox="0 0 {width} {height}" role="img" aria-label="{title}">'
        '<rect width="100%" height="100%" fill="#f8fafc"/>'
        f'<text x="18" y="28" font-size="16" font-weight="600" fill="#111">{title}</text>'
        f'<g transform="translate(0,40)">{"".join(edges)}{"".join(cards)}</g></svg>'
    )


def _validate_diagram(data: Any) -> None:
    if (not isinstance(data, dict) or set(data) - {"name", "version", "nodes", "edges"}
            or not isinstance(data.get("name"), str) or not isinstance(data.get("version"), int)
            or isinstance(data.get("version"), bool) or data["version"] != 1
            or not isinstance(data.get("nodes"), list) or not isinstance(data.get("edges"), list)):
        raise BadRequest("El diagrama debe incluir nombre, versión 1 y listas válidas de dispositivos y enlaces.")
    nodes, edges = data["nodes"], data["edges"]
    if len(nodes) > 500 or len(edges) > 1500:
        raise BadRequest("El diagrama supera los límites permitidos.")
    by_id = {}
    for node in nodes:
        if not isinstance(node, dict) or set(node) - NODE_FIELDS:
            raise BadRequest("Un dispositivo contiene campos no válidos.")
        node_id = node.get("id")
        if not isinstance(node_id, str) or not node_id or node_id in by_id:
            raise BadRequest("Cada dispositivo debe tener un identificador único.")
        node_type = node.get("type")
        if not isinstance(node_type, str) or node_type not in DEVICE_TYPES:
            raise BadRequest("El tipo de dispositivo no es válido.")
        for field in ("name", "model", "ip", "mask", "gateway", "vlan", "description", "notes"):
            if not isinstance(node.get(field, ""), str):
                raise BadRequest("Las propiedades del dispositivo deben ser texto.")
        for field in ("x", "y"):
            coordinate = node.get(field)
            if (isinstance(coordinate, bool) or not isinstance(coordinate, (int, float))
                    or not math.isfinite(coordinate) or coordinate < 0 or coordinate > 100_000):
                raise BadRequest("La posición del dispositivo no es válida.")
        interfaces = node.get("interfaces")
        if not isinstance(interfaces, list) or len(interfaces) > 128:
            raise BadRequest("La lista de interfaces no es válida.")
        vlans = node.get("vlans", [{"id": 1, "name": "Default"}] if node_type in {"Switch", "Multilayer Switch"} else [])
        if not isinstance(vlans, list) or len(vlans) > 256:
            raise BadRequest("La lista de VLAN no es válida.")
        vlan_ids = set()
        vlan_names = set()
        for vlan in vlans:
            if not isinstance(vlan, dict) or set(vlan) != {"id", "name"}:
                raise BadRequest("Cada VLAN debe tener identificador y nombre.")
            vlan_id, vlan_name = vlan.get("id"), vlan.get("name")
            if (isinstance(vlan_id, bool) or not isinstance(vlan_id, int) or not 1 <= vlan_id <= 4094
                    or vlan_id in vlan_ids or not isinstance(vlan_name, str) or not vlan_name.strip()
                    or len(vlan_name) > 32 or vlan_name.casefold() in vlan_names):
                raise BadRequest("El identificador o nombre de VLAN no es válido.")
            vlan_ids.add(vlan_id)
            vlan_names.add(vlan_name.casefold())
        if node_type in {"Switch", "Multilayer Switch"} and "vlans" in node and 1 not in vlan_ids:
            raise BadRequest("Los switches deben conservar la VLAN 1 predeterminada.")
        names = set()
        for interface in interfaces:
            if not isinstance(interface, dict) or set(interface) - {"name", "ip", "status", "vlan"}:
                raise BadRequest("Una interfaz contiene campos no válidos.")
            name = interface.get("name")
            if not isinstance(name, str) or not name or name in names:
                raise BadRequest("Cada interfaz debe tener un nombre único.")
            if not isinstance(interface.get("ip", ""), str) or not isinstance(interface.get("status", "up"), str):
                raise BadRequest("Las propiedades de interfaz deben ser texto.")
            interface_vlan = interface.get("vlan")
            if interface_vlan is not None and (
                isinstance(interface_vlan, bool) or not isinstance(interface_vlan, int)
                or interface_vlan not in vlan_ids
            ):
                raise BadRequest("El puerto está asignado a una VLAN inexistente.")
            names.add(name)
        by_id[node_id] = names

    edge_ids = set()
    for edge in edges:
        if not isinstance(edge, dict) or set(edge) - EDGE_FIELDS:
            raise BadRequest("Un enlace contiene campos no válidos.")
        edge_id = edge.get("id")
        source, target = edge.get("source"), edge.get("target")
        if not isinstance(edge_id, str) or not edge_id or edge_id in edge_ids:
            raise BadRequest("Cada enlace debe tener un identificador único.")
        if not isinstance(source, str) or not isinstance(target, str) or source not in by_id or target not in by_id:
            raise BadRequest("Cada enlace debe referenciar dispositivos existentes.")
        if source == target:
            raise BadRequest("No se permiten enlaces de un dispositivo consigo mismo.")
        cable_type = edge.get("type")
        if not isinstance(cable_type, str) or cable_type not in CABLE_TYPES:
            raise BadRequest("El tipo de cable no es válido.")
        for field in ("sourceInterface", "targetInterface", "label"):
            if not isinstance(edge.get(field, ""), str):
                raise BadRequest("Las propiedades del enlace deben ser texto.")
        if edge.get("sourceInterface", "") not in by_id[source] or edge.get("targetInterface", "") not in by_id[target]:
            raise BadRequest("El enlace referencia una interfaz inexistente.")
        edge_ids.add(edge_id)


def search_notes(query: str) -> list[dict[str, str]]:
    terms = re.findall(r"[\w-]+", query, flags=re.UNICODE)
    if not terms:
        return []
    db = get_db()
    vault = str(vault_root())
    match_query = " AND ".join(f'"{term}"' for term in terms)
    rows = db.execute(
        "SELECT path, title, snippet(note_search, 3, '', '…', ' ', 12) AS excerpt "
        "FROM note_search WHERE note_search MATCH ? AND vault=? LIMIT 30",
        (match_query, vault),
    ).fetchall()
    return [dict(row) for row in rows]


def note_backlinks(relative: str) -> list[dict[str, str]]:
    target = resolve_path(relative, must_exist=True)
    if target.suffix.lower() != ".md":
        raise BadRequest("El destino no es una nota Markdown.")
    title = target.stem.casefold()
    rows = get_db().execute(
        "SELECT path, content FROM note_search WHERE vault=? AND path<>?",
        (str(vault_root()), relative),
    ).fetchall()
    result = []
    for row in rows:
        links = re.findall(r"\[\[([^\]]+)\]\]", row["content"])
        if any(link.strip().removesuffix(".md").casefold() == title for link in links):
            result.append({"path": row["path"], "title": Path(row["path"]).stem})
    return result


def rebuild_index() -> int:
    root = vault_root()
    db = get_db()
    db.execute("DELETE FROM notes WHERE vault=?", (str(root),))
    db.execute("DELETE FROM note_search WHERE vault=?", (str(root),))
    count = 0
    for path in root.rglob("*.md"):
        if any(part.startswith(".") for part in path.relative_to(root).parts) or path.is_symlink():
            continue
        relative = path.relative_to(root).as_posix()
        content = path.read_text(encoding="utf-8")
        _index_note_db(db, str(root), relative, path.stem, content)
        count += 1
    db.commit()
    return count


def _index_note(relative: str, content: str) -> None:
    db = get_db()
    root = str(vault_root())
    _index_note_db(db, root, relative, Path(relative).stem, content)
    db.commit()


def _index_note_db(db: Any, root: str, relative: str, title: str, content: str) -> None:
    updated = _now()
    db.execute(
        "INSERT INTO notes(vault,path,title,updated_at) VALUES(?,?,?,?) "
        "ON CONFLICT(vault,path) DO UPDATE SET title=excluded.title,updated_at=excluded.updated_at",
        (root, relative, title, updated),
    )
    db.execute("DELETE FROM note_search WHERE vault=? AND path=?", (root, relative))
    db.execute("INSERT INTO note_search(vault,path,title,content) VALUES(?,?,?,?)",
               (root, relative, title, content))


def recent_notes(limit: int = 8) -> list[dict[str, str]]:
    rows = get_db().execute(
        "SELECT path,title,updated_at FROM notes WHERE vault=? ORDER BY updated_at DESC LIMIT ?",
        (str(vault_root()), limit),
    ).fetchall()
    return [dict(row) for row in rows]


def _validate_relative_file(relative: str, suffix: str) -> str:
    if not isinstance(relative, str) or not relative.endswith(suffix):
        raise BadRequest(f"El archivo debe tener extensión {suffix}.")
    parts = relative.split("/")
    if any(not part or part in {".", ".."} or part.startswith(".") or not SAFE_NAME.fullmatch(part) for part in parts):
        raise BadRequest("Nombre de archivo no válido.")
    return relative


def _validate_name(value: str) -> str:
    if not isinstance(value, str):
        raise BadRequest("Nombre no válido.")
    value = value.strip()
    if not value or not SAFE_NAME.fullmatch(value) or value in {".", ".."}:
        raise BadRequest("Nombre no válido.")
    return value


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
