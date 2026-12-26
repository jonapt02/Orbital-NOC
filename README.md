# Orbital NOC

Orbital NOC is a local-first technical knowledge workspace for Markdown notes and editable network topology diagrams.

Current release target: **Beta 1 (local)**. See [ESTADO_PROYECTO.md](ESTADO_PROYECTO.md) for verified flows and remaining hardening items before a stable 1.0.

## Instalar y dejar ejecutándose en un contenedor (Debian 13)

Desde la raíz del repositorio, ejecuta este comando una sola vez. Instala Docker/Compose si hacen falta, construye la aplicación con sus dependencias y la deja ejecutándose en segundo plano:

```bash
sudo ./scripts/install-container.sh
```

Abre [http://127.0.0.1:5000](http://127.0.0.1:5000). El contenedor se reinicia automáticamente después de reiniciar el equipo, salvo que lo detengas. La bóveda y la configuración se conservan en volúmenes Docker; la nota de bienvenida se instala en una bóveda nueva. Si tienes la app local abierta en el puerto 5000, detenla antes de iniciar el contenedor.

Para detener el contenedor sin borrar tus datos:

```bash
sudo docker compose down
```

**No uses `docker compose down -v` si quieres conservar las notas.** Para actualizar la app después de cambios:

```bash
sudo docker compose up -d --build
```

## Ejecutar localmente sin Docker (Debian 13)

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python3 app.py
```

Open `http://127.0.0.1:5000`. In a local run, notes and diagrams are stored as files in `~/Orbital-NOC/vaults/Orbital-Vault`; SQLite contains only the rebuildable search index and active-vault setting. The default listener is loopback-only.

Prebuilt frontend assets are included, so Node.js is optional at runtime. To rebuild them after editing the frontend:

```bash
npm install
npm run build
```

[![Architecture diagram of jonapt02/orbital-noc](https://gitdiagram.com/jonapt02/orbital-noc/diagram.png)](https://gitdiagram.com/jonapt02/orbital-noc?utm_source=readme&utm_medium=picture)

Bundled frontend dependency notices are in `app/static/vendor/THIRD_PARTY_LICENSES.txt`.

To run tests, install the requirements and use `python -m unittest discover -s tests`.

The editor bundles CodeMirror and KaTeX locally; the app does not load critical features from a CDN. Notes can be exported as PDF from the editor using the browser's print dialog (choose “Save as PDF”). Network Lab diagrams are JSON files and can be exported as SVG or PNG from the browser.
# Orbital-NOC
