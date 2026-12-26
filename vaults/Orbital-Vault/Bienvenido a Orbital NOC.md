# Bienvenido a Orbital NOC

> Tu espacio local para capturar, entender y compartir el trabajo de redes y ciberseguridad.

Orbital NOC reúne **notas técnicas** y un **laboratorio visual de topologías** para flujos NOC/SOC. Documenta lo que ocurre, conserva el contexto y conecta la evidencia con los sistemas involucrados. Esta nota es tu punto de partida: vuelve aquí cuando necesites orientarte.

## Empieza en un minuto

1. Abre **Knowledge** en la barra lateral para consultar o crear notas. No hay carpetas obligatorias: empieza en la raíz y organiza cuando te resulte útil.
2. Crea una nota libre o elige una plantilla de **Incidente NOC**, **Alerta SOC** o **Runbook**.
3. Abre **Network Lab** para dibujar una topología. Guarda el JSON y, si quieres incluirla en una nota, insértala como imagen desde el editor.
4. Usa el buscador global (Ctrl/⌘ K) para localizar notas rápidamente.

## Knowledge: notas para operar

Las notas se guardan como archivos Markdown en la bóveda activa. Puedes crear carpetas, filtrar el explorador, mover o renombrar notas, eliminarlas y enlazarlas entre sí. La búsqueda indexada también encuentra contenido; el índice SQLite se puede reconstruir a partir de los archivos.

### Escribe como te resulte natural

- **Markdown:** títulos, listas, tablas, citas, enlaces y formato de texto.
- **Código:** usa bloques con tres acentos graves y un identificador de lenguaje para resaltado:

  ```bash
  ip addr
  ```

- **LaTeX:** escribe `$x^2$` para fórmulas en línea o usa delimitadores `$$` en líneas separadas para una fórmula en bloque.
- **Vista previa en vivo:** revisa el resultado renderizado mientras escribes; también puedes cambiar al modo lectura.
- **Enlaces internos:** escribe `[[Nombre de nota]]` o `[[ruta/nota.md]]`. Al abrir el enlace, Orbital busca la nota o el diagrama correspondiente.

### Evidencias e imágenes

Usa **＋ Imagen** para elegir imágenes PNG, JPG o WebP; también puedes pegarlas o arrastrarlas al editor. Se guardan localmente en la bóveda, con un máximo de 8 MB por imagen. Las imágenes externas no se cargan en la vista previa.

Con **＋ Diagrama** puedes insertar un snapshot SVG de una topología guardada, junto con un enlace al JSON editable. El snapshot es una imagen fija: si luego cambias la topología, vuelve a insertarlo para actualizarlo.

### Guardado y entrega

- El autoguardado está **activado por defecto** para notas y diagramas. El control de la barra lateral permite activarlo o desactivarlo; la preferencia se conserva en este navegador.
- **Guardar** sigue disponible para guardar manualmente. Si desactivas el autoguardado, revisa el indicador de cambios pendientes antes de salir.
- **Exportar PDF** abre la impresión del navegador. Elige **Guardar como PDF** en ese diálogo; se imprime la nota renderizada, no el código Markdown.

## Network Lab: documenta la infraestructura

Añade dispositivos al lienzo, arrástralos para organizarlos y edita su nombre, modelo, dirección IP, gateway, descripción y notas técnicas.

### Dispositivos e interfaces

El catálogo incluye routers, switches, switches multicapa, hubs, bridges, PCs, portátiles, servidores, impresoras, teléfonos IP, firewalls, IDS/IPS, puntos de acceso, routers inalámbricos y clientes Wi-Fi. Hay switches de **8, 16, 24 y 48 puertos** más uplinks, y switches multicapa de 24 y 48 puertos.

En PCs y portátiles puedes añadir o quitar interfaces de Ethernet, Wi-Fi o fibra. No se puede borrar una interfaz que esté conectada ni dejar el equipo sin interfaces.

### Enlaces y VLAN

1. Elige el tipo de cable: Ethernet, fibra, serial o inalámbrico.
2. Pulsa **Crear conexión**, selecciona el dispositivo de origen y el de destino y después escoge los puertos de cada extremo.
3. En los switches, crea VLAN y asígnalas a los puertos. El diagrama muestra los puertos y sus VLAN; si no coinciden, verás una advertencia.

También puedes ajustar el zoom, mostrar u ocultar la cuadrícula, usar el ajuste al colocar equipos y editar las propiedades de los dispositivos. Guarda la topología como JSON para continuar editándola; exporta una imagen **SVG o PNG** para compartirla o incluirla en documentación.

## Flujos de trabajo sugeridos

### Incidente NOC

Registra el impacto y los servicios afectados, la hora de inicio, la cronología, las comprobaciones, los cambios realizados, la resolución y el seguimiento. Añade capturas o un snapshot de la topología para que el siguiente turno tenga contexto.

### Alerta SOC

Documenta severidad y estado, activo o usuario afectado, indicadores, eventos, alcance, análisis y acciones defensivas. Separa hechos observados de hipótesis y deja registrados el escalamiento y los próximos pasos.

### Runbook

Describe propósito, alcance, requisitos, pasos, verificación, recuperación o reversión y contactos. Mantén las instrucciones reutilizables y enlaza las notas relacionadas.

## Datos, bóvedas y privacidad

Orbital NOC funciona localmente. Las notas y diagramas son archivos de la bóveda; la base SQLite mantiene el índice de búsqueda y la configuración activa. Desde el selector lateral puedes cambiar entre las bóvedas administradas por la aplicación o crear otra. Mantén tus propias copias de seguridad de la carpeta de bóvedas.

## Accesos rápidos

- Abre **Knowledge** para buscar notas o crear una nueva.
- Abre **Network Lab** para consultar las topologías guardadas o crear la primera.
- Usa el buscador global para encontrar información en la bóveda activa.

## Checklist de inicio

- [ ] Crear o elegir una bóveda para el equipo.
- [ ] Acordar nombres y organización de notas solo si el equipo lo necesita.
- [ ] Registrar el primer incidente, alerta o procedimiento.
- [ ] Dibujar la topología relevante y relacionarla con las notas.
- [ ] Revisar el autoguardado y exportar a PDF cuando necesites compartir una copia.

**Consejo:** captura primero lo importante; organiza y enriquece la documentación después.
