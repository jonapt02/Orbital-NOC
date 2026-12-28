# Orbital NOC

Orbital NOC es un espacio de trabajo de conocimiento técnico con prioridad en el almacenamiento local (*local-first*), diseñado para gestionar notas en Markdown y diagramas editables de topologías de red.

Objetivo de la versión actual: **Beta 1 (local)**. Consulta [ESTADO_PROYECTO.md](ESTADO_PROYECTO.md) para conocer los flujos de trabajo verificados y los aspectos pendientes de reforzar antes de alcanzar una versión estable 1.0.

## Instalar y dejar ejecutándose en un contenedor (Debian 13)

Desde la raíz del repositorio, ejecuta este comando una sola vez. Instala Docker/Compose si es necesario, construye la aplicación con sus dependencias y la deja ejecutándose en segundo plano:

```bash
sudo ./scripts/install-container.sh
```

Abre [http://127.0.0.1:5000](http://127.0.0.1:5000). El contenedor se reinicia automáticamente después de reiniciar el equipo, a menos que lo detengas.

La bóveda y la configuración se conservan en volúmenes de Docker. La nota de bienvenida se instala automáticamente en una bóveda nueva.

Si tienes la aplicación ejecutándose localmente en el puerto 5000, detenla antes de iniciar el contenedor.

Para detener el contenedor sin eliminar tus datos:

```bash
sudo docker compose down
```

**No utilices `docker compose down -v` si deseas conservar tus notas.**

Para actualizar la aplicación después de realizar cambios:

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

Abre `http://127.0.0.1:5000`.

Cuando la aplicación se ejecuta localmente, las notas y los diagramas se almacenan como archivos en:

`~/Orbital-NOC/vaults/Orbital-Vault`

SQLite contiene únicamente el índice de búsqueda, que puede reconstruirse, y la configuración de la bóveda activa.

De forma predeterminada, el servidor solo escucha conexiones locales (*loopback*).

Los recursos del frontend previamente compilados están incluidos, por lo que Node.js es opcional durante la ejecución.

Para reconstruirlos después de modificar el frontend:

```bash
npm install
npm run build
```

[![Diagrama de arquitectura de jonapt02/orbital-noc](https://gitdiagram.com/jonapt02/orbital-noc/diagram.png)](https://gitdiagram.com/jonapt02/orbital-noc?utm_source=readme&utm_medium=picture)

Los avisos de licencias de las dependencias del frontend incluidas se encuentran en:

`app/static/vendor/THIRD_PARTY_LICENSES.txt`

Para ejecutar las pruebas, instala las dependencias y utiliza:

```bash
python -m unittest discover -s tests
```

El editor incluye CodeMirror y KaTeX de forma local; la aplicación no carga funcionalidades críticas desde una CDN.

Las notas se pueden exportar a PDF desde el editor mediante el cuadro de diálogo de impresión del navegador (selecciona «Guardar como PDF»).

Los diagramas de Network Lab son archivos JSON y se pueden exportar como SVG o PNG directamente desde el navegador.

# Orbital-NOC
