# Orbital NOC

Orbital NOC is a local-first technical knowledge workspace for Markdown notes and editable network topology diagrams.

Current release target: **Beta 1 (local)**. See [ESTADO_PROYECTO.md](ESTADO_PROYECTO.md) for verified flows and remaining hardening items before a stable 1.0.

## Run on Debian 13

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python3 app.py
```

Open `http://127.0.0.1:5000`. Notes and diagrams are stored as files in `~/Orbital-NOC/vaults/Orbital-Vault`; SQLite contains only the rebuildable search index and active-vault setting. The default listener is loopback-only.

Prebuilt frontend assets are included, so Node.js is optional at runtime. To rebuild them after editing the frontend:

```bash
npm install
npm run build
```

Bundled frontend dependency notices are in `app/static/vendor/THIRD_PARTY_LICENSES.txt`.

To run tests, install the requirements and use `python -m unittest discover -s tests`.

The editor bundles CodeMirror and KaTeX locally; the app does not load critical features from a CDN. Notes can be exported as PDF from the editor using the browser's print dialog (choose “Save as PDF”). Network Lab diagrams are JSON files and can be exported as SVG or PNG from the browser.
# Orbital-NOC
