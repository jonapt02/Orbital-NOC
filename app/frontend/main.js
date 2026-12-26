import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder, highlightActiveLine } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import yaml from "highlight.js/lib/languages/yaml";
import renderMathInElement from "katex/contrib/auto-render";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("python", python);
hljs.registerLanguage("yaml", yaml);

const $ = (selector, root = document) => root.querySelector(selector);
const content = $("#app-content");
const csrfToken = $('meta[name="csrf-token"]').content;
const switchPortCounts = [8, 16, 24, 48];
const noteTemplates = {
  blank: { label: "Nota libre", title: "Nueva nota", body: "" },
  "noc-incident": {
    label: "Incidente NOC",
    title: "Incidente NOC",
    body: "## Impacto y servicios afectados\n\n## Inicio y cronología\n\n## Diagnóstico\n\n## Acciones realizadas\n\n## Resolución y seguimiento\n\n## Evidencias\n",
  },
  "soc-alert": {
    label: "Alerta SOC",
    title: "Alerta SOC",
    body: "## Severidad y estado\n\n## Activo / usuario afectado\n\n## Indicadores y eventos\n\n## Alcance y análisis\n\n## Contención y acciones defensivas\n\n## Evidencias\n\n## Escalamiento y seguimiento\n",
  },
  runbook: {
    label: "Runbook",
    title: "Runbook",
    body: "## Propósito\n\n## Alcance y requisitos\n\n## Pasos\n\n1. \n\n## Verificación\n\n## Reversión / recuperación\n\n## Contactos y referencias\n",
  },
};
const deviceTypes = {
  "Router": ["GigabitEthernet0/0", "GigabitEthernet0/1", "Serial0/0/0", "Serial0/0/1"],
  "Switch": ["FastEthernet0/1", "FastEthernet0/2", "GigabitEthernet0/1", "GigabitEthernet0/2"],
  "Multilayer Switch": ["GigabitEthernet0/1", "GigabitEthernet0/2", "VLAN1", "VLAN10"],
  "Hub": ["Port1", "Port2", "Port3", "Port4"],
  "Bridge": ["Ethernet0", "Ethernet1"],
  "PC": ["Ethernet0", "Wireless0"],
  "Laptop": ["Ethernet0", "Wireless0"],
  "Server": ["Ethernet0", "Ethernet1"],
  "Printer": ["Ethernet0", "Wireless0"],
  "IP Phone": ["Ethernet0", "PC0"],
  "Firewall": ["GigabitEthernet0/0", "GigabitEthernet0/1", "GigabitEthernet0/2"],
  "IDS/IPS": ["GigabitEthernet0/0", "GigabitEthernet0/1"],
  "Access Point": ["Ethernet0", "Wireless0"],
  "Wireless Router": ["WAN", "LAN1", "LAN2", "Wireless0"],
  "Wireless Client": ["Wireless0"],
};
const groups = {
  "Network devices": ["Router", "Switch", "Multilayer Switch", "Hub", "Bridge"],
  "End devices": ["PC", "Laptop", "Server", "Printer", "IP Phone"],
  "Security": ["Firewall", "IDS/IPS"],
  "Wireless": ["Access Point", "Wireless Router", "Wireless Client"],
};
let currentView = "dashboard";
let currentNote = "";
let editor = null;
const readOnlyCompartment = new Compartment();
let readOnly = false;
let saveTimer = null;
let previewTimer = null;
let previewRevision = 0;
let diagramSaveTimer = null;
let diagramRevision = 0;
let autosaveEnabled = localStorage.getItem("orbital-autosave") !== "false";
let activeDiagram = "06-Diagrams/Untitled.json";
let diagram = { name: "Untitled", version: 1, nodes: [], edges: [] };
let selectedNode = null;
let cableMode = "";
let cableStart = null;
let scale = 1;
let dirtyDiagram = false;

async function api(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = { ...(options.body && !isFormData ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) };
  if (options.method && !["GET", "HEAD"].includes(options.method)) headers["X-CSRFToken"] = csrfToken;
  const response = await fetch(url, { ...options, headers });
  let payload = {};
  try { payload = await response.json(); } catch { /* Response may be empty. */ }
  if (!response.ok) throw new Error(payload.description || payload.message || `Error HTTP ${response.status}`);
  return payload;
}

async function moveCurrentNote() {
  if (!currentNote) return;
  const target = prompt("Nueva ruta de la nota:", currentNote);
  if (!target || target === currentNote) return;
  const normalized = target.trim().endsWith(".md") ? target.trim() : `${target.trim()}.md`;
  try {
    if (!(await saveCurrentNote())) return;
    const result = await api("/api/notes", { method: "PATCH", body: JSON.stringify({ source: currentNote, target: normalized }) });
    await showNotes(result.path);
    toast("Nota movida");
  } catch (error) { toast(error.message, true); }
}

function toast(message, error = false) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.toggle("error", error);
  element.classList.add("visible");
  clearTimeout(element.timer);
  element.timer = setTimeout(() => element.classList.remove("visible"), 2600);
}

function renderAutosaveToggle() {
  const toggle = $("#autosave-toggle");
  if (!toggle) return;
  const label = autosaveEnabled ? "Autoguardado: Activado" : "Autoguardado: Desactivado";
  toggle.setAttribute("aria-pressed", String(autosaveEnabled));
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
  toggle.innerHTML = `${autosaveEnabled ? "●" : "○"} <span>${label}</span>`;
}

function setAutosaveEnabled(enabled) {
  autosaveEnabled = enabled;
  localStorage.setItem("orbital-autosave", String(enabled));
  renderAutosaveToggle();
  if (!enabled) {
    clearTimeout(saveTimer);
    clearTimeout(diagramSaveTimer);
  } else {
    if (editor && ["Cambios pendientes", "Error al guardar"].includes($("#save-state").textContent)) {
      saveTimer = setTimeout(saveCurrentNote, 700);
    }
    if (currentView === "lab" && dirtyDiagram) {
      diagramSaveTimer = setTimeout(() => saveDiagram(true), 700);
    }
  }
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function setViewTitle() {
  const names = { dashboard: "Inicio", notes: "Knowledge", lab: "Network Lab" };
  $("#view-title").textContent = names[currentView];
  document.querySelectorAll(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.view === currentView));
}

async function loadVaults(selectedName) {
  const result = await api("/api/vaults");
  const select = $("#vault-select");
  select.innerHTML = result.vaults.map(item => `<option value="${escapeHtml(item.name)}">${escapeHtml(item.name)}</option>`).join("");
  select.value = selectedName || result.active;
}

async function showDashboard() {
  if (!(await closeNoteEditor())) return;
  currentView = "dashboard";
  setViewTitle();
  const data = await api("/api/dashboard");
  await loadVaults(data.vault);
  content.innerHTML = `
    <div class="page-heading"><div><p class="eyebrow">ESPACIO DE TRABAJO TÉCNICO</p><h1>Conocimiento que conecta.</h1><p class="subheading">Documentación, topologías y operaciones en un solo espacio local.</p></div><span class="local-badge"><i></i> LOCAL · ${escapeHtml(data.vault)}</span></div>
    <div class="quick-actions"><button class="primary-button" data-action="new-note">＋ Nueva nota</button><button class="outline-button" data-action="new-diagram">＋ Nuevo diagrama</button></div>
    <div class="dashboard-grid">
      <section class="panel recent-panel"><div class="panel-heading"><div><p class="eyebrow">KNOWLEDGE</p><h2>Notas recientes</h2></div><button class="text-button" data-view="notes">Ver notas →</button></div>
        ${data.recent.length ? `<ul class="recent-list">${data.recent.map(note => `<li><button data-note="${escapeHtml(note.path)}"><span class="file-mark">MD</span><span><strong>${escapeHtml(note.title)}</strong><small>${escapeHtml(note.path)}</small></span><span class="row-arrow">↗</span></button></li>`).join("")}</ul>` : `<div class="empty-state"><span class="empty-icon">▤</span><strong>Tu bóveda está lista</strong><p>Crea una primera nota técnica o explora el ejemplo.</p><button class="text-button" data-action="new-note">Crear nota →</button></div>`}
      </section>
      <section class="panel launch-panel"><div class="panel-heading"><div><p class="eyebrow">NETWORK LAB</p><h2>Diseña una topología</h2></div><span class="launch-icon">⌘</span></div><p>Documenta dispositivos, interfaces y enlaces con un editor visual guardado como JSON.</p><button class="outline-button" data-view="lab">Abrir Network Lab →</button><div class="launch-meta"><span>SVG / PNG</span><span>JSON editable</span><span>Offline</span></div></section>
      <section class="panel workflow-panel"><p class="eyebrow">NOC + SOC</p><h2>Empieza por lo que estás resolviendo.</h2><p>Sin carpetas obligatorias: guarda la nota en la raíz y organiza más tarde, o crea carpetas cuando tu equipo las necesite.</p><div class="workflow-actions"><button class="outline-button small" data-template="noc-incident">＋ Incidente NOC</button><button class="outline-button small" data-template="soc-alert">＋ Alerta SOC</button><button class="text-button" data-action="new-folder">＋ Crear carpeta</button></div></section>
      <section class="panel local-panel"><p class="eyebrow">PRIVACIDAD POR DISEÑO</p><h2>Tus datos se quedan aquí.</h2><p>Las notas y diagramas son archivos locales de la bóveda. SQLite mantiene solo un índice que se puede reconstruir.</p><span class="local-status">● Sin servicios en la nube</span></section>
    </div>`;
}

async function showNotes(path = "") {
  if (!path && currentView === "notes") path = currentNote;
  if (!(await closeNoteEditor())) return;
  currentView = "notes";
  setViewTitle();
  content.innerHTML = `
    <div class="page-heading compact">
      <div><p class="eyebrow">KNOWLEDGE · OPERACIONES NOC / SOC</p><h1>Notas técnicas</h1><p class="subheading">Captura el contexto ahora; organiza después.</p></div>
      <div class="note-create-tools">
        <select id="note-template" aria-label="Tipo de nota">${Object.entries(noteTemplates).map(([id, item]) => `<option value="${id}">${item.label}</option>`).join("")}</select>
        <button class="primary-button" data-action="new-note">＋ Nueva nota</button>
        <button class="outline-button" data-action="new-folder">＋ Carpeta</button>
      </div>
    </div>
    <div class="notes-layout">
      <aside class="file-panel">
        <div class="file-panel-head"><strong>NOTAS Y CARPETAS</strong><span id="note-count" class="file-count"></span></div>
        <label class="notes-filter"><span>⌕</span><input id="notes-filter" type="search" placeholder="Filtrar por nombre…" autocomplete="off"></label>
        <div id="file-tree" class="file-tree"></div>
      </aside>
      <section class="editor-panel">
        <div id="note-empty" class="empty-state"><span class="empty-icon">▤</span><strong>Selecciona una nota o empieza en blanco</strong><p>Usa una plantilla NOC/SOC si ayuda, o escribe libremente.</p><button class="primary-button small" data-action="new-note">＋ Crear nota</button></div>
        <div id="note-workspace" hidden>
          <div class="note-toolbar">
            <div class="note-save-info"><strong id="note-title"></strong><span class="note-path" id="note-path"></span><span id="save-state" class="save-state">Guardado</span></div>
            <div class="toolbar-actions">
              <button class="text-button" id="toggle-preview">Vista previa en vivo</button>
              <button class="outline-button small" id="insert-image" title="Selecciona, pega o arrastra una imagen">＋ Imagen</button>
              <button class="outline-button small" id="insert-diagram">＋ Diagrama</button>
              <button class="text-button" id="toggle-read">Modo lectura</button>
              <button class="note-icon-button" id="move-note" type="button" aria-label="Mover nota" title="Mover nota">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h7l2 2h9v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M12 14h6m-2.5-2.5L18 14l-2.5 2.5"/></svg>
              </button>
              <button class="note-icon-button" id="delete-note" type="button" aria-label="Eliminar nota" title="Eliminar nota">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6"/><path d="M10 11v5m4-5v5"/></svg>
              </button>
              <button class="outline-button small" id="export-note-pdf">Exportar PDF</button>
              <button class="primary-button small" id="save-note">Guardar</button>
            </div>
            <input id="note-image-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
          </div>
          <div class="note-editor-grid">
            <div id="code-editor" class="code-editor"></div>
            <article id="note-preview" class="markdown-preview" hidden></article>
          </div>
        </div>
        <dialog id="diagram-picker" class="insert-dialog">
          <h2>Insertar diagrama</h2>
          <label for="diagram-source">Diagrama guardado de Network Lab</label>
          <select id="diagram-source"></select>
          <p>Se insertará una imagen SVG y un enlace al diagrama editable.</p>
          <div class="insert-dialog-actions"><button class="outline-button small" id="cancel-diagram-insert">Cancelar</button><button class="primary-button small" id="confirm-diagram-insert">Insertar</button></div>
        </dialog>
      </section>
    </div>`;
  await renderTree();
  $("#toggle-read").onclick = toggleReadMode;
  $("#save-note").onclick = saveCurrentNote;
  $("#export-note-pdf").onclick = exportCurrentNotePdf;
  $("#delete-note").onclick = deleteCurrentNote;
  $("#move-note").onclick = moveCurrentNote;
  $("#toggle-preview").onclick = togglePreview;
  $("#insert-image").onclick = () => $("#note-image-file").click();
  $("#note-image-file").onchange = event => {
    const files = [...event.currentTarget.files];
    event.currentTarget.value = "";
    void insertImages(files);
  };
  $("#insert-diagram").onclick = openDiagramPicker;
  $("#cancel-diagram-insert").onclick = () => $("#diagram-picker").close();
  $("#confirm-diagram-insert").onclick = insertDiagramSnapshot;
  const editorHost = $("#code-editor");
  editorHost.addEventListener("paste", event => {
    const images = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith("image/"));
    if (images.length) {
      event.preventDefault();
      event.stopPropagation();
      void insertImages(images);
    }
  }, true);
  editorHost.addEventListener("dragover", event => {
    if ([...(event.dataTransfer?.files || [])].some(file => file.type.startsWith("image/"))) event.preventDefault();
  });
  editorHost.addEventListener("drop", event => {
    const images = [...(event.dataTransfer?.files || [])].filter(file => file.type.startsWith("image/"));
    if (images.length) {
      event.preventDefault();
      event.stopPropagation();
      void insertImages(images);
    }
  }, true);
  if (path) await openNote(path);
}

async function renderTree() {
  const { tree } = await api("/api/tree");
  const container = $("#file-tree");
  const filter = $("#notes-filter");
  const render = (items, query) => items.map(item => {
    if (item.kind === "folder") {
      const children = render(item.children, query);
      return children ? `<details open data-folder-path="${escapeHtml(item.path)}"><summary>▱ ${escapeHtml(item.name)}</summary><div class="tree-children">${children}</div></details>` : "";
    }
    return !query || item.name.toLocaleLowerCase().includes(query) || item.path.toLocaleLowerCase().includes(query)
      ? `<button class="tree-file ${item.kind}" data-file="${escapeHtml(item.path)}"><span>${item.kind === "note" ? "MD" : "◇"}</span>${escapeHtml(item.name)}</button>`
      : "";
  }).join("");
  const drawTree = () => {
    const query = filter.value.trim().toLocaleLowerCase();
    const markup = render(tree, query);
    container.innerHTML = markup || `<div class="file-tree-empty">${query ? "No hay coincidencias." : "Aún no hay notas. Crea una libre o usa una plantilla para empezar."}</div>`;
    $("#note-count").textContent = query ? "" : `${countTreeFiles(tree)} elementos`;
    container.querySelectorAll(".tree-file").forEach(button => button.onclick = () => button.classList.contains("note") ? openNote(button.dataset.file) : openDiagram(button.dataset.file));
  };
  filter.value = "";
  drawTree();
  filter.oninput = drawTree;
}

function countTreeFiles(items) {
  return items.reduce((count, item) => count + (item.kind === "folder" ? countTreeFiles(item.children) : 1), 0);
}

async function openNote(path) {
  try {
    if (editor && currentNote && currentNote !== path && $("#save-state").textContent === "Cambios pendientes") {
      if (!autosaveEnabled && !confirm("Hay cambios sin guardar. ¿Guardarlos antes de abrir otra nota?")) return;
      if (!(await saveCurrentNote())) return;
    }
    clearTimeout(saveTimer);
    clearTimeout(previewTimer);
    previewRevision += 1;
    const note = await api(`/api/notes?path=${encodeURIComponent(path)}`);
    currentNote = note.path;
    $("#note-empty").hidden = true;
    $("#note-workspace").hidden = false;
    $("#note-path").textContent = note.path;
    $("#note-title").textContent = note.title;
    $("#save-state").textContent = "Guardado";
    if (editor) editor.destroy();
    editor = new EditorView({
      state: EditorState.create({
        doc: note.content,
        extensions: [
          highlightActiveLine(), history(), markdown(), placeholder("# Escribe un título\n\nEmpieza por el síntoma, el impacto o el hallazgo…"), keymap.of([...defaultKeymap, ...historyKeymap]),
          readOnlyCompartment.of(EditorState.readOnly.of(false)),
          EditorView.lineWrapping,
          EditorView.updateListener.of(update => {
            if (update.docChanged) {
              $("#save-state").textContent = "Cambios pendientes";
              clearTimeout(saveTimer);
              if (autosaveEnabled) saveTimer = setTimeout(saveCurrentNote, 700);
              if (!$("#note-preview").hidden) {
                previewRevision += 1;
                clearTimeout(previewTimer);
                previewTimer = setTimeout(renderNotePreview, 300);
              }
            }
          }),
          EditorView.theme({ "&": { height: "100%" }, ".cm-scroller": { overflow: "auto", fontFamily: "var(--mono)", fontSize: "13px" } }),
        ],
      }),
      parent: $("#code-editor"),
    });
    readOnly = false;
    $("#toggle-read").textContent = "Modo lectura";
    $("#note-preview").hidden = true;
    $(".note-editor-grid").classList.remove("preview-open");
    $("#toggle-preview").textContent = "Vista previa en vivo";
    $("#code-editor").hidden = false;
    document.querySelectorAll(".tree-file").forEach(button => button.classList.toggle("selected", button.dataset.file === path));
  } catch (error) { toast(error.message, true); }
}

async function saveCurrentNote() {
  if (!editor || !currentNote) return false;
  clearTimeout(saveTimer);
  $("#save-state").textContent = "Guardando…";
  try {
    await api("/api/notes", { method: "PUT", body: JSON.stringify({ path: currentNote, content: editor.state.doc.toString() }) });
    $("#save-state").textContent = "Guardado";
    return true;
  } catch (error) {
    $("#save-state").textContent = "Error al guardar";
    toast(error.message, true);
    return false;
  }
}

async function closeNoteEditor() {
  if (!editor) return true;
  const status = $("#save-state")?.textContent;
  if (currentNote && (status === "Cambios pendientes" || status === "Error al guardar")) {
    if (!autosaveEnabled && !confirm("Hay cambios sin guardar. ¿Guardarlos antes de salir?")) return false;
    if (!(await saveCurrentNote())) return false;
  }
  clearTimeout(saveTimer);
  clearTimeout(previewTimer);
  previewRevision += 1;
  editor.destroy();
  editor = null;
  currentNote = "";
  return true;
}

async function togglePreview() {
  if (!editor) return;
  if (!$("#note-preview").hidden) {
    $("#note-preview").hidden = true;
    $(".note-editor-grid").classList.remove("preview-open");
    $("#toggle-preview").textContent = "Vista previa en vivo";
    previewRevision += 1;
    return;
  }
  $("#note-preview").hidden = false;
  $(".note-editor-grid").classList.add("preview-open");
  $("#toggle-preview").textContent = "Ocultar vista previa";
  await renderNotePreview();
}

async function renderNotePreview() {
  if (!editor || $("#note-preview").hidden) return;
  const revision = ++previewRevision;
  const path = currentNote;
  try {
    const rendered = await api("/api/notes/preview", { method: "POST", body: JSON.stringify({ content: editor.state.doc.toString() }) });
    if (revision !== previewRevision || path !== currentNote || !editor || $("#note-preview").hidden) return;
    const preview = $("#note-preview");
    preview.innerHTML = rendered.html;
    addWikiLinks(preview);
    preview.querySelectorAll("pre code").forEach(block => hljs.highlightElement(block));
    const { results } = await api(`/api/backlinks?path=${encodeURIComponent(path)}`);
    if (revision !== previewRevision || path !== currentNote || !editor || $("#note-preview").hidden) return;
    if (results.length) {
      preview.insertAdjacentHTML("beforeend", `<section class="backlinks"><h3>Referenciada desde</h3>${results.map(item => `<button data-note="${escapeHtml(item.path)}">${escapeHtml(item.title)}</button>`).join("")}</section>`);
    }
    renderMathInElement(preview, {
      delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }],
      throwOnError: false,
    });
  } catch (error) { toast(error.message, true); }
}

async function exportCurrentNotePdf() {
  if (!editor || !currentNote) return;
  try {
    if (!(await saveCurrentNote())) return;
    const { html } = await api("/api/notes/preview", {
      method: "POST",
      body: JSON.stringify({ content: editor.state.doc.toString() }),
    });
    const root = document.createElement("main");
    root.id = "note-print-root";
    const article = document.createElement("article");
    article.className = "markdown-preview";
    article.innerHTML = html;
    addWikiLinks(article);
    article.querySelectorAll('a[href="#"]').forEach(link => link.replaceWith(document.createTextNode(link.textContent || "")));
    article.querySelectorAll("pre code").forEach(block => hljs.highlightElement(block));
    renderMathInElement(article, {
      delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }],
      throwOnError: false,
    });
    const firstHeading = article.querySelector("h1");
    if (!firstHeading) {
      const heading = document.createElement("h1");
      heading.textContent = currentNote.split("/").pop().replace(/\.md$/i, "");
      article.prepend(heading);
    }
    const path = document.createElement("p");
    path.className = "print-note-path";
    path.textContent = currentNote;
    root.append(path, article);
    document.body.append(root);
    const previousTitle = document.title;
    document.title = `${currentNote.split("/").pop().replace(/\.md$/i, "")} - Orbital NOC`;
    try {
      window.print();
    } finally {
      root.remove();
      document.title = previousTitle;
    }
  } catch (error) { toast(error.message, true); }
}

function insertMarkdownAtCursor(markdownText) {
  if (!editor || readOnly) {
    toast("Activa el modo de edición para insertar contenido.", true);
    return false;
  }
  const { from, to } = editor.state.selection.main;
  const before = editor.state.doc.sliceString(0, from);
  const after = editor.state.doc.sliceString(to);
  const prefix = !before ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const suffix = !after ? "" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const insertion = `${prefix}${markdownText}${suffix}`;
  const cursor = from + prefix.length + markdownText.length;
  editor.dispatch({
    changes: { from, to, insert: insertion },
    selection: { anchor: cursor },
    scrollIntoView: true,
  });
  editor.focus();
  return true;
}

function escapeMarkdownAlt(text) {
  return text.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]").replace(/[\r\n]/g, " ");
}

async function insertImages(files) {
  if (!editor || readOnly) {
    toast("Activa el modo de edición para insertar imágenes.", true);
    return;
  }
  for (const file of files) {
    const defaultAlt = file.name.replace(/\.[^.]+$/, "");
    const alt = prompt("Descripción de la imagen:", defaultAlt);
    if (alt === null) continue;
    try {
      const body = new FormData();
      body.append("image", file, file.name || "image");
      const asset = await api("/api/assets", { method: "POST", body });
      if (insertMarkdownAtCursor(`![${escapeMarkdownAlt(alt)}](/api/assets/${asset.filename})`)) toast("Imagen añadida a la nota");
    } catch (error) { toast(error.message, true); }
  }
}

async function openDiagramPicker() {
  if (!editor || readOnly) {
    toast("Activa el modo de edición para insertar diagramas.", true);
    return;
  }
  try {
    const { tree } = await api("/api/tree");
    const diagrams = [];
    const collect = items => items.forEach(item => item.kind === "folder" ? collect(item.children) : item.kind === "diagram" && diagrams.push(item));
    collect(tree);
    if (!diagrams.length) {
      toast("Guarda primero un diagrama en Network Lab.", true);
      return;
    }
    $("#diagram-source").innerHTML = diagrams.map(item => `<option value="${escapeHtml(item.path)}">${escapeHtml(item.path)}</option>`).join("");
    $("#diagram-picker").showModal();
  } catch (error) { toast(error.message, true); }
}

async function insertDiagramSnapshot() {
  const path = $("#diagram-source").value;
  try {
    const snapshot = await api("/api/diagrams/snapshot", { method: "POST", body: JSON.stringify({ path }) });
    const markdownText = `![${escapeMarkdownAlt(snapshot.name)}](/api/assets/${snapshot.filename})\n\n**Diagrama editable:** [[${path}]]`;
    if (insertMarkdownAtCursor(markdownText)) {
      $("#diagram-picker").close();
      toast("Diagrama añadido a la nota");
    }
  } catch (error) { toast(error.message, true); }
}

function addWikiLinks(target) {
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (/\[\[[^\]]+\]\]/.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
  for (const textNode of nodes) {
    const fragment = document.createDocumentFragment();
    const parts = textNode.nodeValue.split(/(\[\[[^\]]+\]\])/g);
    for (const part of parts) {
      const match = part.match(/^\[\[(.+)\]\]$/);
      if (match) {
        const link = document.createElement("a");
        link.href = "#";
        link.textContent = match[1];
        link.onclick = event => { event.preventDefault(); openWikiLink(match[1]); };
        fragment.append(link);
      } else fragment.append(document.createTextNode(part));
    }
    textNode.replaceWith(fragment);
  }
}

async function openWikiLink(title) {
  const { tree } = await api("/api/tree");
  const files = [];
  const collect = items => items.forEach(item => item.kind === "folder" ? collect(item.children) : files.push(item));
  collect(tree);
  const normalizedPath = title.trim().replace(/\\/g, "/").toLocaleLowerCase();
  const normalized = title.trim().replace(/\.md$/i, "").toLocaleLowerCase();
  const match = files.find(item => item.path.toLocaleLowerCase() === normalizedPath)
    || files.find(item => item.name.replace(/\.(md|json)$/i, "").toLocaleLowerCase() === normalized);
  if (match?.kind === "diagram") return openDiagram(match.path);
  if (match?.kind === "note") return openNote(match.path);
  const safeName = title.trim().replace(/\.md$/i, "").replace(/[\/\\\x00-\x1f]/g, "-");
  if (!safeName) return;
  const path = `${safeName}.md`;
  try {
    await api("/api/notes", { method: "PUT", body: JSON.stringify({ path, content: `# ${safeName}\n\n` }) });
    await showNotes(path);
    toast("Nota creada desde el enlace");
  } catch (error) { toast(error.message, true); }
}

function toggleReadMode() {
  if (!editor) return;
  readOnly = !readOnly;
  editor.dispatch({ effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(readOnly)) });
  $("#toggle-read").textContent = readOnly ? "Editar nota" : "Modo lectura";
}

async function deleteCurrentNote() {
  if (!currentNote || !confirm(`¿Eliminar ${currentNote}? Esta acción no se puede deshacer.`)) return;
  try {
    clearTimeout(saveTimer);
    await api(`/api/notes?path=${encodeURIComponent(currentNote)}`, { method: "DELETE" });
    currentNote = "";
    editor?.destroy();
    editor = null;
    await showNotes();
    toast("Nota eliminada");
  } catch (error) { toast(error.message, true); }
}

async function createNote(templateId = $("#note-template")?.value || "blank") {
  const template = noteTemplates[templateId] || noteTemplates.blank;
  const title = prompt("Nombre de la nota:", template.title);
  if (!title) return;
  const safeTitle = title.trim().replace(/\.md$/i, "").replace(/[\/\\\x00-\x1f]/g, "-");
  if (!safeTitle || safeTitle === "." || safeTitle === "..") {
    toast("Escribe un nombre de nota válido.", true);
    return;
  }
  try {
    const { tree } = await api("/api/tree");
    const paths = [];
    const collect = items => items.forEach(item => item.kind === "folder" ? collect(item.children) : paths.push(item.path));
    collect(tree);
    const existing = new Set(paths.map(item => item.toLocaleLowerCase()));
    let path = `${safeTitle}.md`;
    for (let suffix = 2; existing.has(path.toLocaleLowerCase()); suffix += 1) path = `${safeTitle} (${suffix}).md`;
    const body = template.body ? `# ${safeTitle}\n\n${template.body}` : "";
    await api("/api/notes", { method: "PUT", body: JSON.stringify({ path, content: body }) });
    await showNotes(path);
    toast("Nota creada");
  } catch (error) { toast(error.message, true); }
}

async function createFolder() {
  const name = prompt("Nombre de la carpeta (puedes escribir una ruta como NOC/Incidentes):");
  if (!name?.trim()) return;
  const path = name.trim();
  try { await api("/api/folders", { method: "POST", body: JSON.stringify({ path }) }); await renderTree(); }
  catch (error) { toast(error.message, true); }
}

async function showLab(path = "") {
  if (currentView === "lab" && !(await protectDiagramExit())) return;
  if (!(await closeNoteEditor())) return;
  clearTimeout(diagramSaveTimer);
  diagramRevision += 1;
  dirtyDiagram = false;
  currentView = "lab";
  setViewTitle();
  const isNewDiagram = !path;
  if (isNewDiagram) {
    const { tree } = await api("/api/tree");
    const paths = [];
    const collect = items => items.forEach(item => item.kind === "folder" ? collect(item.children) : paths.push(item.path));
    collect(tree);
    let number = 1;
    do { path = `06-Diagrams/Topologia-${number++}.json`; } while (paths.includes(path));
    activeDiagram = path;
  }
  content.innerHTML = `
    <div class="lab-toolbar"><div><p class="eyebrow">NETWORK LAB</p><h1>Editor de topologías</h1></div><div class="lab-actions"><input id="diagram-name" value="${escapeHtml(path || activeDiagram)}" aria-label="Ruta del diagrama"><button id="save-diagram" class="primary-button small">Guardar</button><button id="export-svg" class="outline-button small">Exportar SVG</button><button id="export-png" class="outline-button small">Exportar PNG</button></div></div>
    <div class="lab-workspace"><aside class="device-panel"><div class="device-panel-head"><strong>DISPOSITIVOS</strong><small>Arrastra al lienzo</small></div><div id="device-list">${Object.entries(groups).map(([group, devices]) => `<details open><summary>${group}</summary><div class="device-list">${devices.map(deviceChoice).join("")}</div></details>`).join("")}<details open><summary>Conexiones</summary><div class="connection-picker"><select id="cable-type" aria-label="Tipo de cable"><option>Ethernet</option><option>Fiber</option><option>Serial</option><option>Wireless</option></select><button id="connect-mode" class="outline-button small">＋ Crear conexión</button><p id="connection-hint">Elige el cable y pulsa crear. Después selecciona los dos dispositivos; podrás escoger los puertos.</p></div></details></div></aside>
    <section class="canvas-section"><div class="canvas-tools"><button id="zoom-out" title="Alejar">−</button><span id="zoom-label">100%</span><button id="zoom-in" title="Acercar">＋</button><button id="grid-toggle" class="tool-active">Cuadrícula</button><button id="snap-toggle" class="tool-active">Ajustar</button><button id="clear-selection">Deseleccionar</button><span id="diagram-status" class="save-state">Guardado</span></div><div id="canvas-scroll" class="canvas-scroll"><div id="canvas-world" class="canvas-world"><svg id="edge-layer" class="edge-layer" width="2400" height="1600"></svg><div id="node-layer"></div></div></div><div id="connection-guide" class="connection-guide" hidden></div><div id="connection-dialog" class="connection-dialog" hidden></div></section>
    <aside class="properties-panel"><div class="properties-head"><strong>PROPIEDADES</strong></div><div id="properties-content" class="properties-content"><div class="empty-state small-empty"><span class="empty-icon">⌖</span><strong>Sin selección</strong><p>Selecciona un dispositivo para editar sus datos.</p></div></div></aside></div>
    <div class="lab-statusbar"><span><i></i> JSON local</span><span>Arrastrar · mover · conectar</span><span id="node-count">0 dispositivos · 0 enlaces</span></div>`;
  scale = 1;
  selectedNode = null;
  cableMode = "";
  cableStart = null;
  if (!isNewDiagram) {
    activeDiagram = path;
    try { diagram = await api(`/api/diagrams?path=${encodeURIComponent(path)}`); }
    catch (error) { diagram = { name: path.split("/").pop().replace(/\.json$/, ""), version: 1, nodes: [], edges: [] }; toast(error.message, true); }
  } else {
    activeDiagram = path;
    diagram = { name: path.split("/").pop().replace(/\.json$/, ""), version: 1, nodes: [], edges: [] };
  }
  const migrated = normalizeDiagramData();
  $("#diagram-name").value = path || activeDiagram;
  bindLab();
  renderDiagram();
  if (migrated) markDiagramDirty();
}

function normalizeDiagramData() {
  let changed = false;
  for (const node of diagram.nodes || []) {
    if (!Array.isArray(node.interfaces)) {
      node.interfaces = [];
      changed = true;
    }
    if (!["Switch", "Multilayer Switch"].includes(node.type)) continue;
    if (!Array.isArray(node.vlans)) {
      node.vlans = [{ id: 1, name: "Default" }];
      changed = true;
    }
    for (const port of node.interfaces) {
      if (port.vlan == null) {
        port.vlan = 1;
        changed = true;
      }
    }
  }
  return changed;
}

function iconId(type) {
  return type.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function deviceChoice(type) {
  const counts = type === "Switch" ? switchPortCounts : type === "Multilayer Switch" ? [24, 48] : [null];
  return counts.map(count => {
    const label = count === null ? type : `${type === "Switch" ? "Switch" : "L3 Switch"} · ${count} + 2 uplinks`;
    return `<button class="device-choice" draggable="true" data-device="${escapeHtml(type)}" ${count === null ? "" : `data-port-count="${count}"`}><svg><use href="/static/icons/devices.svg#${iconId(type)}"></use></svg><span>${escapeHtml(label)}</span></button>`;
  }).join("");
}

function deviceInterfaces(type, portCount) {
  if (type === "Switch" && portCount) {
    return [
      ...Array.from({ length: portCount }, (_, index) => `FastEthernet0/${index + 1}`),
      "GigabitEthernet0/1", "GigabitEthernet0/2",
    ];
  }
  if (type === "Multilayer Switch" && portCount) {
    return [
      ...Array.from({ length: portCount }, (_, index) => `GigabitEthernet0/${index + 1}`),
      "GigabitEthernet1/1", "GigabitEthernet1/2",
    ];
  }
  return deviceTypes[type] || [];
}

function getNodePort(node, interfaceName) {
  return node?.interfaces?.find(port => port.name === interfaceName);
}

function connectionLabel(edge) {
  const source = diagram.nodes.find(node => node.id === edge.source);
  const target = diagram.nodes.find(node => node.id === edge.target);
  const sourcePort = getNodePort(source, edge.sourceInterface);
  const targetPort = getNodePort(target, edge.targetInterface);
  const sourceInterface = edge.sourceInterface || "?";
  const targetInterface = edge.targetInterface || "?";
  const assignments = [
    sourcePort?.vlan == null ? null : `VLAN ${sourcePort.vlan}`,
    targetPort?.vlan == null ? null : `VLAN ${targetPort.vlan}`,
  ].filter(Boolean);
  const vlanText = assignments.length ? [...new Set(assignments)].join(" ↔ ") : edge.type;
  return {
    summary: `${edge.label ? `${edge.label} · ` : ""}${sourceInterface} ↔ ${targetInterface} · ${vlanText}`,
    detail: `${source?.name || "?"} ${sourceInterface} ↔ ${target?.name || "?"} ${targetInterface} · ${vlanText}`,
  };
}

function bindLab() {
  $("#device-list").querySelectorAll(".device-choice").forEach(button => {
    const device = () => ({ type: button.dataset.device, portCount: Number(button.dataset.portCount) || null });
    button.addEventListener("dragstart", event => event.dataTransfer.setData("text/plain", JSON.stringify(device())));
    button.addEventListener("click", () => {
      const { type, portCount } = device();
      addDevice(type, undefined, undefined, portCount);
    });
  });
  const scroll = $("#canvas-scroll");
  scroll.addEventListener("dragover", event => event.preventDefault());
  scroll.addEventListener("drop", event => {
    event.preventDefault();
    let dropped;
    try { dropped = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
    const { type, portCount } = dropped;
    if (!deviceTypes[type]) return;
    if (portCount && (!["Switch", "Multilayer Switch"].includes(type) || !switchPortCounts.includes(portCount))) return;
    const rect = $("#canvas-world").getBoundingClientRect();
    addDevice(type, (event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale, portCount);
  });
  $("#connect-mode").onclick = () => {
    if (cableMode) {
      closeConnectionDialog();
      return;
    }
    cableMode = $("#cable-type").value;
    cableStart = null;
    $("#connect-mode").classList.add("selected");
    $("#connect-mode").textContent = "Cancelar conexión";
    $("#connection-hint").textContent = `1/2 · Selecciona el dispositivo de origen para el cable ${cableMode}.`;
    $("#connection-guide").hidden = false;
    $("#connection-guide").innerHTML = `<span class="guide-step">1</span><span>Selecciona el dispositivo de origen</span><button id="cancel-connect" class="text-button">Cancelar</button>`;
    $("#cancel-connect").onclick = closeConnectionDialog;
  };
  $("#save-diagram").onclick = saveDiagram;
  $("#zoom-in").onclick = () => setZoom(Math.min(1.75, scale + 0.1));
  $("#zoom-out").onclick = () => setZoom(Math.max(0.5, scale - 0.1));
  $("#grid-toggle").onclick = event => { $("#canvas-world").classList.toggle("no-grid"); event.currentTarget.classList.toggle("tool-active"); };
  $("#snap-toggle").onclick = event => { event.currentTarget.classList.toggle("tool-active"); };
  $("#clear-selection").onclick = () => { selectedNode = null; renderDiagram(); renderProperties(); };
  $("#export-svg").onclick = () => exportDiagram("svg");
  $("#export-png").onclick = () => exportDiagram("png");
  $("#diagram-name").onchange = () => {
    activeDiagram = $("#diagram-name").value.trim();
    diagram.name = activeDiagram.split("/").pop().replace(/\.json$/, "");
    markDiagramDirty();
  };
}

function setZoom(value) {
  scale = value;
  $("#canvas-world").style.transform = `scale(${scale})`;
  $("#zoom-label").textContent = `${Math.round(scale * 100)}%`;
}

function snap(value) {
  return $("#snap-toggle").classList.contains("tool-active") ? Math.round(value / 20) * 20 : Math.round(value);
}

function addDevice(type, x, y, portCount = null) {
  const index = diagram.nodes.length;
  x ??= 160 + (index % 8) * 150;
  y ??= 140 + Math.floor(index / 8) * 120;
  const interfaces = deviceInterfaces(type, portCount).map(name => ({
    name, ip: "", status: "up",
    ...(["Switch", "Multilayer Switch"].includes(type) ? { vlan: 1 } : {}),
  }));
  const vlans = ["Switch", "Multilayer Switch"].includes(type)
    ? [{ id: 1, name: "Default" }]
    : undefined;
  const model = portCount
    ? `${type === "Switch" ? "Generic Layer 2 Switch" : "Generic Multilayer Switch"} (${portCount} ports + 2 uplinks)`
    : `Generic ${type}`;
  const node = {
    id: crypto.randomUUID(), type, name: `${type.replace(/[^A-Z]/g, "").slice(0, 3).toUpperCase() || "DEV"}-${diagram.nodes.length + 1}`,
    model, x: snap(x), y: snap(y), ip: "", mask: "", gateway: "", vlan: "",
    description: "", notes: "", interfaces, ...(vlans ? { vlans } : {}),
  };
  diagram.nodes.push(node);
  selectedNode = node.id;
  markDiagramDirty();
  renderDiagram();
  renderProperties();
}

function renderDiagram() {
  const nodes = diagram.nodes || [];
  const edges = diagram.edges || [];
  $("#node-layer").innerHTML = nodes.map(node => `<div class="network-node ${node.id === selectedNode ? "selected" : ""} ${node.id === cableStart ? "cable-source" : ""}" data-node="${escapeHtml(node.id)}" style="left:${node.x}px;top:${node.y}px"><svg><use href="/static/icons/devices.svg#${iconId(node.type)}"></use></svg><strong>${escapeHtml(node.name)}</strong><small>${escapeHtml(node.type)}</small><button class="node-delete" title="Eliminar dispositivo" aria-label="Eliminar ${escapeHtml(node.name)}">×</button></div>`).join("");
  $("#edge-layer").innerHTML = edges.map(edge => {
    const from = nodes.find(node => node.id === edge.source);
    const to = nodes.find(node => node.id === edge.target);
    if (!from || !to) return "";
    const x1 = from.x + 55, y1 = from.y + 48, x2 = to.x + 55, y2 = to.y + 48;
    const label = connectionLabel(edge);
    return `<g><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="edge-line ${escapeHtml(edge.type.toLowerCase())}"/><text x="${(x1+x2)/2}" y="${(y1+y2)/2-7}" class="edge-label"><title>${escapeHtml(label.detail)}</title>${escapeHtml(label.summary)}</text></g>`;
  }).join("");
  $("#node-count").textContent = `${nodes.length} dispositivos · ${edges.length} enlaces`;
  $("#node-layer").querySelectorAll(".network-node").forEach(element => {
    const nodeId = element.dataset.node;
    element.addEventListener("click", event => {
      event.stopPropagation();
      if (cableMode) { handleCableNode(nodeId); return; }
      selectedNode = nodeId;
      renderDiagram();
      renderProperties();
    });
    element.querySelector(".node-delete").onclick = event => { event.stopPropagation(); removeNode(nodeId); };
    element.addEventListener("pointerdown", event => startMove(event, nodeId, element));
  });
}

function startMove(event, nodeId, element) {
  if (event.target.closest(".node-delete") || cableMode) return;
  event.preventDefault();
  selectedNode = nodeId;
  renderProperties();
  const node = diagram.nodes.find(item => item.id === nodeId);
  const startX = event.clientX, startY = event.clientY, originX = node.x, originY = node.y;
  element.setPointerCapture(event.pointerId);
  const move = pointer => {
    node.x = snap(originX + (pointer.clientX - startX) / scale);
    node.y = snap(originY + (pointer.clientY - startY) / scale);
    element.style.left = `${node.x}px`;
    element.style.top = `${node.y}px`;
    renderEdgesOnly();
    markDiagramDirty();
  };
  const end = () => { element.removeEventListener("pointermove", move); element.removeEventListener("pointerup", end); };
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", end);
}

function renderEdgesOnly() {
  const layer = $("#edge-layer");
  layer.innerHTML = diagram.edges.map(edge => {
    const from = diagram.nodes.find(node => node.id === edge.source), to = diagram.nodes.find(node => node.id === edge.target);
    if (!from || !to) return "";
    const label = connectionLabel(edge);
    return `<g><line x1="${from.x+55}" y1="${from.y+48}" x2="${to.x+55}" y2="${to.y+48}" class="edge-line ${escapeHtml(edge.type.toLowerCase())}"/><text x="${(from.x+to.x)/2+55}" y="${(from.y+to.y)/2+41}" class="edge-label"><title>${escapeHtml(label.detail)}</title>${escapeHtml(label.summary)}</text></g>`;
  }).join("");
}

function renderProperties() {
  const panel = $("#properties-content");
  const node = diagram.nodes.find(item => item.id === selectedNode);
  if (!node) {
    panel.innerHTML = `<div class="empty-state small-empty"><span class="empty-icon">⌖</span><strong>Sin selección</strong><p>Selecciona un dispositivo para editar sus datos.</p></div>`;
    return;
  }
  const isSwitch = ["Switch", "Multilayer Switch"].includes(node.type);
  node.interfaces ||= [];
  node.vlans ||= isSwitch ? [{ id: 1, name: "Default" }] : [];
  panel.innerHTML = `
    <div class="property-title"><svg><use href="/static/icons/devices.svg#${iconId(node.type)}"></use></svg><span><strong>${escapeHtml(node.name)}</strong><small>${escapeHtml(node.type)} · ${node.model.includes("ports") ? escapeHtml(node.model.match(/\((.*?)\)/)?.[1] || "") : "documentación"}</small></span></div>
    <label>Nombre<input data-prop="name" value="${escapeHtml(node.name)}"></label>
    <label>Modelo<input data-prop="model" value="${escapeHtml(node.model)}"></label>
    <div class="property-group-title">GESTIÓN</div>
    <label>Dirección IP<input data-prop="ip" value="${escapeHtml(node.ip)}" placeholder="192.168.10.2"></label>
    <label>Máscara<input data-prop="mask" value="${escapeHtml(node.mask)}" placeholder="255.255.255.0"></label>
    <label>Gateway<input data-prop="gateway" value="${escapeHtml(node.gateway)}"></label>
    <label>VLAN de administración<input data-prop="vlan" value="${escapeHtml(node.vlan)}"></label>
    ${isSwitch ? `<div class="vlan-manager"><div class="property-group-title">VLAN DEL SWITCH</div><p>Asigna una VLAN a cada puerto de acceso.</p><div class="vlan-list">${node.vlans.map(vlan => `<div class="vlan-chip"><span><strong>${vlan.id}</strong> ${escapeHtml(vlan.name)}</span>${vlan.id === 1 ? "" : `<button type="button" data-remove-vlan="${vlan.id}" title="Eliminar VLAN">×</button>`}</div>`).join("")}</div><div class="vlan-create"><input id="new-vlan-id" type="number" min="2" max="4094" placeholder="ID"><input id="new-vlan-name" maxlength="32" placeholder="Nombre"><button id="add-vlan" class="outline-button small">Añadir</button></div></div>` : ""}
    <label>Descripción<textarea data-prop="description">${escapeHtml(node.description)}</textarea></label>
    <label>Notas técnicas<textarea data-prop="notes">${escapeHtml(node.notes)}</textarea></label>
    <div class="property-group-title">PUERTOS E INTERFACES · ${node.interfaces.length}</div>
    <div class="interface-list">${node.interfaces.map((port, index) => `
      <div class="interface-row"><div class="interface-name">${escapeHtml(port.name)}${port.vlan == null ? "" : `<small>VLAN ${port.vlan}</small>`}</div>
      ${isSwitch ? `<select data-port-vlan="${index}" aria-label="VLAN para ${escapeHtml(port.name)}">${node.vlans.map(vlan => `<option value="${vlan.id}" ${Number(port.vlan ?? 1) === vlan.id ? "selected" : ""}>VLAN ${vlan.id} · ${escapeHtml(vlan.name)}</option>`).join("")}</select>` : ""}
      <input data-interface="${index}" value="${escapeHtml(port.ip || "")}" placeholder="IP opcional" aria-label="IP de ${escapeHtml(port.name)}">
      ${["PC", "Laptop"].includes(node.type) ? `<button type="button" class="remove-interface" data-remove-interface="${index}" aria-label="Eliminar interfaz ${escapeHtml(port.name)}" title="Eliminar interfaz">×</button>` : ""}</div>`).join("")}</div>
    ${["PC", "Laptop"].includes(node.type) ? `<div class="interface-add"><select id="interface-kind" aria-label="Tipo de interfaz"><option value="Ethernet">Ethernet</option><option value="Wireless">Wi-Fi</option><option value="Fiber">Fibra</option></select><button id="add-interface" class="outline-button small">＋ Añadir interfaz</button></div>` : ""}
    <button class="outline-button small" id="duplicate-device">Duplicar dispositivo</button>
    <button class="danger-button" id="remove-device">Eliminar dispositivo</button>`;
  panel.querySelectorAll("[data-prop]").forEach(input => input.addEventListener("input", () => {
    node[input.dataset.prop] = input.value;
    if (input.dataset.prop === "name") $("#node-layer").querySelector(`[data-node="${CSS.escape(node.id)}"] strong`).textContent = input.value;
    markDiagramDirty();
  }));
  panel.querySelectorAll("[data-interface]").forEach(input => input.oninput = () => { node.interfaces[Number(input.dataset.interface)].ip = input.value; markDiagramDirty(); });
  panel.querySelectorAll("[data-port-vlan]").forEach(input => input.onchange = () => {
    node.interfaces[Number(input.dataset.portVlan)].vlan = Number(input.value);
    markDiagramDirty();
    renderEdgesOnly();
    renderProperties();
  });
  $("#add-vlan")?.addEventListener("click", () => {
    const id = Number($("#new-vlan-id").value);
    const name = $("#new-vlan-name").value.trim();
    if (!Number.isInteger(id) || id < 2 || id > 4094 || node.vlans.some(vlan => vlan.id === id)) {
      toast("Usa un ID de VLAN libre entre 2 y 4094.", true);
      return;
    }
    if (!name || node.vlans.some(vlan => vlan.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      toast("Escribe un nombre nuevo para la VLAN.", true);
      return;
    }
    node.vlans.push({ id, name });
    node.vlans.sort((left, right) => left.id - right.id);
    markDiagramDirty();
    renderProperties();
  });
  panel.querySelectorAll("[data-remove-vlan]").forEach(button => button.onclick = () => {
    const vlanId = Number(button.dataset.removeVlan);
    node.vlans = node.vlans.filter(vlan => vlan.id !== vlanId);
    node.interfaces.forEach(port => { if (Number(port.vlan) === vlanId) port.vlan = 1; });
    markDiagramDirty();
    renderProperties();
    renderEdgesOnly();
  });
  $("#add-interface")?.addEventListener("click", () => {
    const kind = $("#interface-kind").value;
    const prefixes = { Ethernet: "Ethernet", Wireless: "Wireless", Fiber: "Fiber" };
    const prefix = prefixes[kind];
    let number = 0;
    while (node.interfaces.some(port => port.name === `${prefix}${number}`)) number += 1;
    node.interfaces.push({ name: `${prefix}${number}`, ip: "", status: "up" });
    markDiagramDirty();
    renderProperties();
  });
  panel.querySelectorAll("[data-remove-interface]").forEach(button => button.onclick = () => {
    if (node.interfaces.length <= 1) {
      toast("El dispositivo debe conservar al menos una interfaz.", true);
      return;
    }
    const index = Number(button.dataset.removeInterface);
    const interfaceName = node.interfaces[index].name;
    const isConnected = diagram.edges.some(edge =>
      (edge.source === node.id && edge.sourceInterface === interfaceName)
      || (edge.target === node.id && edge.targetInterface === interfaceName));
    if (isConnected) {
      toast("Desconecta primero el cable de esta interfaz.", true);
      return;
    }
    node.interfaces.splice(index, 1);
    markDiagramDirty();
    renderProperties();
  });
  $("#duplicate-device").onclick = () => {
    const copy = {
      ...node, id: crypto.randomUUID(), name: `${node.name}-copy`, x: node.x + 30, y: node.y + 30,
      interfaces: node.interfaces.map(port => ({ ...port })),
      ...(node.vlans ? { vlans: node.vlans.map(vlan => ({ ...vlan })) } : {}),
    };
    diagram.nodes.push(copy);
    selectedNode = copy.id;
    markDiagramDirty();
    renderDiagram();
    renderProperties();
  };
  $("#remove-device").onclick = () => removeNode(node.id);
}

function removeNode(nodeId) {
  diagram.nodes = diagram.nodes.filter(node => node.id !== nodeId);
  diagram.edges = diagram.edges.filter(edge => edge.source !== nodeId && edge.target !== nodeId);
  selectedNode = null;
  markDiagramDirty();
  renderDiagram();
  renderProperties();
}

function handleCableNode(nodeId) {
  if (!cableStart) {
    cableStart = nodeId;
    const source = diagram.nodes.find(node => node.id === nodeId);
    selectedNode = nodeId;
    renderDiagram();
    renderProperties();
    $("#connection-hint").textContent = `2/2 · Origen: ${source.name}. Ahora selecciona el dispositivo de destino.`;
    $("#connection-guide").innerHTML = `<span class="guide-step">2</span><span><strong>${escapeHtml(source.name)}</strong> → selecciona el destino</span><button id="cancel-connect" class="text-button">Cancelar</button>`;
    $("#cancel-connect").onclick = closeConnectionDialog;
    return;
  }
  if (cableStart === nodeId) {
    toast("El origen y el destino deben ser dispositivos diferentes.", true);
    return;
  }
  showConnectionDialog(cableStart, nodeId, cableMode);
}

function showConnectionDialog(sourceId, targetId, type) {
  const source = diagram.nodes.find(node => node.id === sourceId), target = diagram.nodes.find(node => node.id === targetId);
  const dialog = $("#connection-dialog");
  dialog.hidden = false;
  const options = node => node.interfaces.map(port => {
    const vlan = port.vlan == null ? "" : ` · VLAN ${port.vlan}`;
    return `<option value="${escapeHtml(port.name)}">${escapeHtml(port.name)}${vlan}</option>`;
  }).join("");
  const select = (id, node) => node.interfaces.length
    ? `<select id="${id}" aria-label="Puerto de ${escapeHtml(node.name)}">${options(node)}</select>`
    : `<select id="${id}" disabled><option>Sin interfaces disponibles</option></select>`;
  dialog.innerHTML = `<div class="connection-dialog-title"><span class="guide-step">↔</span><div><strong>Conectar dispositivos</strong><small>${escapeHtml(type)} · selecciona los puertos</small></div></div><div class="connection-endpoints"><section><strong>${escapeHtml(source.name)}</strong><small>ORIGEN</small>${select("source-interface", source)}</section><span class="connection-arrow">→</span><section><strong>${escapeHtml(target.name)}</strong><small>DESTINO</small>${select("target-interface", target)}</section></div><p id="edge-vlan-preview" class="edge-vlan-preview"></p><label>Etiqueta opcional<input id="edge-label" placeholder="Uplink, enlace a oficina…"></label><div class="connection-dialog-actions"><button id="cancel-edge" class="text-button">Cancelar</button><button id="create-edge" class="primary-button small" ${!source.interfaces.length || !target.interfaces.length ? "disabled" : ""}>Crear enlace</button></div>`;
  $("#cancel-edge").onclick = closeConnectionDialog;
  const showVlanPreview = () => {
    const sourcePort = getNodePort(source, $("#source-interface").value);
    const targetPort = getNodePort(target, $("#target-interface").value);
    const sourceVlan = sourcePort?.vlan == null ? null : Number(sourcePort.vlan);
    const targetVlan = targetPort?.vlan == null ? null : Number(targetPort.vlan);
    const hint = $("#edge-vlan-preview");
    if (sourceVlan !== null && targetVlan !== null && sourceVlan !== targetVlan) {
      hint.textContent = `VLAN distintas: ${sourceVlan} ↔ ${targetVlan}. Verifica si este enlace debe transportar ambas.`;
      hint.className = "edge-vlan-preview warning";
    } else {
      const vlan = sourceVlan ?? targetVlan;
      hint.textContent = vlan === null ? "Elige un puerto en cada extremo." : `Este enlace mostrará VLAN ${vlan}.`;
      hint.className = "edge-vlan-preview";
    }
  };
  $("#source-interface").onchange = showVlanPreview;
  $("#target-interface").onchange = showVlanPreview;
  showVlanPreview();
  $("#create-edge").onclick = () => {
    const sourceInterface = $("#source-interface").value;
    const targetInterface = $("#target-interface").value;
    if (!sourceInterface || !targetInterface) return;
    diagram.edges.push({ id: crypto.randomUUID(), type, source: sourceId, sourceInterface, target: targetId, targetInterface, label: $("#edge-label").value.trim() });
    closeConnectionDialog();
    markDiagramDirty();
    renderDiagram();
  };
}

function closeConnectionDialog() {
  $("#connection-dialog").hidden = true;
  cableMode = "";
  cableStart = null;
  if ($("#connect-mode")) {
    $("#connect-mode").classList.remove("selected");
    $("#connect-mode").textContent = "＋ Crear conexión";
    $("#connection-hint").textContent = "Elige el cable y pulsa crear. Después selecciona los dos dispositivos; podrás escoger los puertos.";
  }
  if ($("#connection-guide")) $("#connection-guide").hidden = true;
  if ($("#node-layer")) renderDiagram();
}

async function saveDiagram(silent = false) {
  clearTimeout(diagramSaveTimer);
  const path = $("#diagram-name").value.trim();
  if (!path.endsWith(".json")) {
    toast("La ruta del diagrama debe terminar en .json", true);
    return false;
  }
  const target = path.includes("/") ? path : `06-Diagrams/${path}`;
  diagram.name = target.split("/").pop().replace(/\.json$/, "");
  const savedRevision = diagramRevision;
  const snapshot = JSON.parse(JSON.stringify(diagram));
  if ($("#diagram-status")) $("#diagram-status").textContent = "Guardando…";
  try {
    await api("/api/diagrams", { method: "PUT", body: JSON.stringify({ path: target, diagram: snapshot }) });
    activeDiagram = target;
    if ($("#diagram-name").value.trim() === path) $("#diagram-name").value = target;
    if (savedRevision === diagramRevision) {
      $("#diagram-status").textContent = silent ? "Autoguardado" : "Guardado";
      dirtyDiagram = false;
    } else {
      $("#diagram-status").textContent = "Cambios pendientes";
      dirtyDiagram = true;
    }
    if (!silent) toast("Diagrama guardado");
    return savedRevision === diagramRevision;
  } catch (error) {
    if ($("#diagram-status")) $("#diagram-status").textContent = "Error al guardar";
    toast(error.message, true);
    return false;
  }
}

function markDiagramDirty() {
  dirtyDiagram = true;
  diagramRevision += 1;
  if ($("#diagram-status")) $("#diagram-status").textContent = "Cambios pendientes";
  clearTimeout(diagramSaveTimer);
  if (autosaveEnabled) diagramSaveTimer = setTimeout(() => saveDiagram(true), 700);
}

async function exportDiagram(format) {
  const svg = await diagramToSvg();
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  if (format === "svg") download(blob, `${diagram.name || "topologia"}.svg`);
  else {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1600; canvas.height = 1000;
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob(png => download(png, `${diagram.name || "topologia"}.png`), "image/png");
    };
    image.onerror = () => { URL.revokeObjectURL(url); toast("No se pudo exportar la imagen PNG", true); };
    image.src = url;
  }
}

async function diagramToSvg() {
  const response = await fetch("/static/icons/devices.svg");
  const text = await response.text();
  const parsed = new DOMParser().parseFromString(text, "image/svg+xml");
  const symbols = [...parsed.querySelectorAll("symbol")].map(symbol => `<g id="${symbol.id}">${symbol.innerHTML}</g>`).join("");
  const edges = diagram.edges.map(edge => {
    const from = diagram.nodes.find(node => node.id === edge.source), to = diagram.nodes.find(node => node.id === edge.target);
    if (!from || !to) return "";
    const label = connectionLabel(edge);
    return `<line x1="${from.x+55}" y1="${from.y+48}" x2="${to.x+55}" y2="${to.y+48}" stroke="#64748b" stroke-width="2"/><text x="${(from.x+to.x)/2+55}" y="${(from.y+to.y)/2+35}" font-size="12" text-anchor="middle" fill="#334155">${escapeHtml(label.summary)}</text>`;
  }).join("");
  const nodes = diagram.nodes.map(node => `<g transform="translate(${node.x},${node.y})"><rect width="110" height="78" rx="4" fill="white" stroke="#d4d8df"/><svg x="27" y="4" width="56" height="42" viewBox="0 0 64 48"><use href="#${iconId(node.type)}"/></svg><text x="55" y="60" text-anchor="middle" font-size="12" font-weight="600" fill="#111">${escapeHtml(node.name)}</text><text x="55" y="73" text-anchor="middle" font-size="10" fill="#64748b">${escapeHtml(node.type)}</text></g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><defs>${symbols}</defs><rect width="100%" height="100%" fill="#fff"/><g>${edges}${nodes}</g></svg>`;
}

function download(blob, filename) {
  if (!blob) { toast("No se pudo generar el archivo", true); return; }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 500);
}

async function openDiagram(path) {
  await showLab(path);
}

async function protectDiagramExit() {
  if (!dirtyDiagram) return true;
  if (autosaveEnabled) return saveDiagram(true);
  if (!confirm("El autoguardado está desactivado y hay cambios pendientes. ¿Guardarlos antes de salir?")) return false;
  return saveDiagram();
}

async function switchView(view, path) {
  try {
    if (currentView === "lab" && view !== "lab" && !(await protectDiagramExit())) return;
    if (view === "dashboard") await showDashboard();
    if (view === "notes") await showNotes(path || "");
    if (view === "lab") await showLab(path || "");
  } catch (error) { toast(error.message, true); }
}

document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => switchView(button.dataset.view)));
document.addEventListener("click", event => {
  const view = event.target.closest("[data-view]");
  if (view && !view.classList.contains("nav-item")) switchView(view.dataset.view);
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "new-note") createNote();
  if (action === "new-diagram") showLab();
  if (action === "new-folder") createFolder();
  const template = event.target.closest("[data-template]")?.dataset.template;
  if (template) createNote(template);
  const note = event.target.closest("[data-note]")?.dataset.note;
  if (note) showNotes(note);
});

$("#new-vault").onclick = async () => {
  const name = prompt("Nombre de la nueva bóveda:");
  if (!name) return;
  try { if (!(await closeNoteEditor())) return; const result = await api("/api/vaults", { method: "POST", body: JSON.stringify({ name }) }); await loadVaults(result.name); await switchView(currentView); toast("Bóveda creada"); }
  catch (error) { toast(error.message, true); }
};
$("#vault-select").onchange = async event => {
  try { if (!(await closeNoteEditor())) return; await api("/api/vaults/active", { method: "POST", body: JSON.stringify({ name: event.target.value }) }); await switchView(currentView); toast("Bóveda abierta"); }
  catch (error) { toast(error.message, true); }
};
$("#theme-toggle").onclick = () => {
  const dark = document.documentElement.classList.toggle("dark");
  localStorage.setItem("orbital-theme", dark ? "dark" : "light");
};
if (localStorage.getItem("orbital-theme") === "dark") document.documentElement.classList.add("dark");
$("#autosave-toggle").onclick = () => setAutosaveEnabled(!autosaveEnabled);
renderAutosaveToggle();

let searchTimer;
$("#global-search").addEventListener("input", event => {
  clearTimeout(searchTimer);
  const query = event.target.value.trim();
  if (!query) return;
  searchTimer = setTimeout(async () => {
    try {
      const { results } = await api(`/api/search?q=${encodeURIComponent(query)}`);
      content.innerHTML = `<div class="page-heading compact"><div><p class="eyebrow">BÚSQUEDA GLOBAL</p><h1>Resultados para “${escapeHtml(query)}”</h1></div></div><div class="search-results">${results.length ? results.map(item => `<button data-note="${escapeHtml(item.path)}"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.path)}</small><p>${escapeHtml(item.excerpt)}</p></button>`).join("") : `<div class="empty-state"><strong>Sin resultados</strong><p>Guarda las notas para indexarlas.</p></div>`}</div>`;
      currentView = "notes"; setViewTitle();
    } catch (error) { toast(error.message, true); }
  }, 250);
});
document.addEventListener("keydown", event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#global-search").focus(); }
});

showDashboard().catch(error => toast(error.message, true));
