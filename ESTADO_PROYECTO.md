# Orbital NOC — estado del proyecto

> Actualizado: 2026-12-26  
> Etapa: Beta 1 local candidata; los flujos principales funcionan y el hardening pendiente está listado abajo. Aún no se presenta como versión estable 1.

Este archivo es el punto de referencia para saber qué funciona hoy y qué falta. Actualizarlo cuando cambie el alcance, se complete una tarea o se detecte un bloqueo.

## Qué está implementado

- Aplicación Flask local, con escucha predeterminada en `127.0.0.1:5000`.
- Identidad visual Orbital aplicada con variantes claras/oscuras y favicon desde `orbital-noc-imagen/`.
- Barra lateral fija al viewport, con desplazamiento propio si sus controles no caben en la altura disponible.
- Editor de notas responsive: limita el editor al espacio disponible, envuelve líneas de texto largas y apila lista, editor y vista previa en pantallas estrechas; bordes suaves y redondeados.
- Acciones Mover/Eliminar en la barra de notas con iconos SVG neutros, botones accesibles y controles de vista previa/lectura sin azul llamativo.
- Bóvedas sin carpetas ni notas impuestas; el usuario puede empezar en la raíz y crear carpetas cuando las necesite.
- Notas Markdown como archivos; explorador, crear, editar, guardar automático/manual, eliminar y mover/renombrar.
- Editor CodeMirror local sin numeración de líneas; vista previa Markdown sanitizada, modo lectura, LaTeX con KaTeX, resaltado de bloques comunes y enlaces `[[nota]]`.
- Plantillas opcionales para incidentes NOC, alertas SOC y runbooks, más filtro del explorador de notas.
- Vista previa dividida que se actualiza al escribir; admite imágenes PNG/JPG/WebP locales, pegadas o arrastradas, con límite de 8 MB.
- Inserción de diagramas guardados de Network Lab como SVG estático con la misma tipografía sans-serif de la app y enlace a su JSON editable; los recursos se guardan en `assets/` solo cuando se usan.
- Búsqueda indexada en SQLite, reconstrucción del índice y backlinks. El contenido original sigue en archivos Markdown.
- Network Lab con switches de 8/16/24/48 puertos más dos uplinks y multilayer switches de 24/48 puertos más dos uplinks.
- Interfaces Ethernet/Wi-Fi/fibra añadibles y eliminables en PCs y portátiles; no permite eliminar una interfaz conectada ni dejar el equipo sin interfaces.
- VLAN configurables en switches: VLAN 1 predeterminada, creación/eliminación y asignación por puerto. La conexión visual muestra puertos y VLAN; advierte si los extremos tienen VLAN distintas.
- Flujo de conexión guiado con selección visual del equipo de origen, destino y puertos; el mismo dispositivo no puede conectarse a sí mismo.
- Network Lab permite colocar y mover dispositivos, editar propiedades, ajustar cuadrícula, zoom y guardar/cargar JSON.
- Autoguardado configurable desde la barra lateral, activado por defecto para notas y diagramas; la preferencia queda guardada en el navegador. El guardado manual sigue disponible.
- Exportación de notas a PDF desde el editor, usando la vista Markdown renderizada y el diálogo de impresión del navegador (Guardar como PDF); incluye soporte de fórmulas, código, tablas e imágenes locales.
- Exportación de topologías a SVG y PNG.
- Protección CSRF, validación de rutas y validación de diagramas JSON.
- JavaScript, CSS, fuentes y dependencias frontend servidos localmente; sin CDN para estas funciones.
- Autoguardado comprobado manualmente en notas y Network Lab: activado guarda tras una pausa breve; desactivado deja los cambios pendientes hasta guardar manualmente o reactivarlo.
- Despliegue Debian con Docker Compose: instalador de un comando, contenedor no-root con Waitress, reinicio automático y volúmenes persistentes para la bóveda y la configuración.
- La nota de bienvenida se incluye en el repositorio y se copia a una bóveda nueva sin sobrescribir las ediciones existentes.

## Comprobaciones realizadas

- `python -m unittest discover -s tests -v`: **16 pruebas pasan**.
- `python -m compileall -q app app.py config.py`: correcto.
- `npm run build`, `node --check app/frontend/main.js` y `node --check app/static/vendor/app.js`: correctos.
- `npm audit --omit=dev`: **0 vulnerabilidades**.
- Comprobación manual Chromium: con autoguardado desactivado, editar una propiedad del diagrama mantiene el estado «Cambios pendientes»; al reactivarlo cambia a «Autoguardado».
- Vista de impresión probada en Chromium: el PDF conserva Markdown renderizado, código y LaTeX; la interfaz de la app se oculta en la página impresa.
- `sh -n scripts/install-container.sh` y validación de sintaxis YAML de Compose: correctos. La imagen y el arranque real de Docker Compose siguen sin verificarse porque Docker no está instalado en este entorno.
- Chromium: barra lateral fija durante scroll largo; sin desbordamiento horizontal en nota extensa a 375 px y 320 px; logotipos claros/oscuros correctos y botones primarios legibles en ambos temas.
- Chromium: editor y vista previa probados a 320, 375, 680, 768, 800 y 1024 px; sin desbordamiento horizontal, paneles dentro de la tarjeta y texto sin espacios largos envuelto dentro del editor y la vista previa.
- Pruebas manuales en Chromium: vista previa LaTeX y en vivo, carga de imagen, inserción de snapshot y enlace al diagrama editable, guardado/reapertura de topología, conexión con VLAN, variantes de switch de 8/48 puertos, nuevas interfaces de laptop y exportación SVG/PNG. También se verificaron plantillas NOC/SOC, filtro y edición sin números de línea.

## Pendiente

### Prioridad alta

- [ ] Completar el selector de bóvedas para abrir una carpeta existente elegida por el usuario, con autorización y validación explícitas; hoy solo lista/crea bóvedas bajo la carpeta administrada.
- [ ] Revisar accesibilidad y experiencia en pantallas pequeñas.
- [ ] Automatizar en navegador los flujos de notas, conexiones y VLAN.
- [ ] Añadir pruebas de navegador automatizadas para notas y topologías, incluyendo reabrir, mover equipos y exportaciones.
- [ ] Construir y probar el contenedor en un equipo Debian con Docker disponible, incluida la comprobación de salud y persistencia tras reiniciar.

### Después

- [ ] Completar metadatos YAML, checklists y manejo más amplio de enlaces internos (notas con carpetas o nombres duplicados).
- [ ] Añadir deshacer/rehacer y otras operaciones de edición de diagramas que faltan.
- [ ] Evaluar respaldo y recuperación ante errores de escritura; documentar mantenimiento del índice y almacenamiento.
- [ ] Revisar el estado de cada criterio de aceptación del MVP y actualizar esta lista con los resultados.

## Cómo ejecutar y probar

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python3 app.py
```

Abrir `http://127.0.0.1:5000`. Para las pruebas: `python -m unittest discover -s tests -v`.

Los recursos frontend ya están compilados y Node.js no es necesario para ejecutar la aplicación. Para recompilarlos después de cambios en frontend:

```bash
npm install
npm run build
```

Para instalar y ejecutar la versión en contenedor en Debian, consulta [README.md](README.md) y ejecuta `sudo ./scripts/install-container.sh` desde la raíz del repositorio.

## Ubicaciones importantes

- Entrada Flask: [app.py](app.py)
- Rutas y servicios: [app/](app/)
- Cliente frontend: [app/frontend/](app/frontend/)
- Recursos compilados: [app/static/vendor/](app/static/vendor/)
- Pruebas: [tests/](tests/)
- Instrucciones de instalación: [README.md](README.md)
