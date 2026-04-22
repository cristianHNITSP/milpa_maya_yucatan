(function () {
  'use strict';

  const BPMN = window.SIGRIEGO_BPMN;
  if (!BPMN || typeof joint === 'undefined') {
    // eslint-disable-next-line no-console
    console.error('[bpmn-modeler] Dependencias BPMN no disponibles.');
    return;
  }

  const ROLE_MATRIX = {
    consultor: { nivel_relativo: 'bajo', alcance: 'Consulta y seguimiento' },
    tecnico: { nivel_relativo: 'medio', alcance: 'Operación y dimensionamiento' },
    admin: { nivel_relativo: 'alto', alcance: 'Administración y análisis avanzados' }
  };

  const state = {
    zoom: 1,
    spawnX: 260,
    spawnY: 110,
    counters: new Map()
  };

  const graph = new joint.dia.Graph({}, { cellNamespace: joint.shapes });
  let paper;

  const dom = {};

  function onReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
      return;
    }
    fn();
  }

  function getNextId(prefix) {
    const current = state.counters.get(prefix) || 0;
    const next = current + 1;
    state.counters.set(prefix, next);
    return `${prefix}_${String(next).padStart(2, '0')}`;
  }

  function add(type, options) {
    const cell = BPMN.create(type, options);
    graph.addCell(cell);
    return cell;
  }

  function link(type, source, target, label, meta) {
    const l = BPMN.connect(type, source, target, {
      label: label || '',
      meta: meta || {}
    });
    graph.addCell(l);
    return l;
  }

  function taskMeta(id, name, lane, roles, regla, extra) {
    return Object.assign({
      id: id,
      name: name,
      lane: lane,
      roles: roles || [],
      regla: regla || '-'
    }, extra || {});
  }

  function laneMeta(id, lane, pool, owner, roles, regla) {
    return {
      id: id,
      lane: lane,
      pool: pool,
      owner: owner,
      roles: roles || [],
      regla: regla || '-'
    };
  }

  function buildPaper() {
    paper = new joint.dia.Paper({
      el: dom.canvas,
      model: graph,
      width: 3400,
      height: 2200,
      background: { color: 'transparent' },
      gridSize: 20,
      drawGrid: { name: 'mesh', args: { color: 'var(--j-grid)' } },
      async: true,
      cellViewNamespace: joint.shapes,
      defaultConnector: { name: 'rounded' },
      defaultRouter: { name: 'manhattan', args: { padding: 18 } },
      interactive: function (cellView) {
        return !BPMN.isBackgroundCell(cellView.model);
      }
    });

    let panning = false;
    let panStart = null;

    const startPanning = (evt) => {
      if (!evt || !evt.shiftKey) return false;
      const clientX = evt.clientX != null ? evt.clientX : evt.originalEvent && evt.originalEvent.clientX;
      const clientY = evt.clientY != null ? evt.clientY : evt.originalEvent && evt.originalEvent.clientY;
      if (clientX == null || clientY == null) return false;
      panning = true;
      panStart = { x: clientX, y: clientY, tx: paper.translate().tx, ty: paper.translate().ty };
      return true;
    };

    paper.on('blank:pointerdown', function (evt) {
      if (!startPanning(evt)) {
        renderProperties(null);
      }
    });

    paper.on('cell:pointerdown link:pointerdown', function (cellView, evt) {
      startPanning(evt);
    });

    document.addEventListener('mousemove', function (evt) {
      if (!panning || !panStart) return;
      paper.translate(
        panStart.tx + (evt.clientX - panStart.x),
        panStart.ty + (evt.clientY - panStart.y)
      );
    });

    document.addEventListener('mouseup', function () {
      panning = false;
    });

    paper.on('cell:pointerclick', function (cellView) {
      renderProperties(cellView.model);
    });

    paper.on('blank:mousewheel', function (evt, x, y, delta) {
      evt.preventDefault();
      applyZoom(delta > 0 ? 0.1 : -0.1);
    });

    paper.on('cell:mousewheel', function (_cellView, evt, x, y, delta) {
      evt.preventDefault();
      applyZoom(delta > 0 ? 0.1 : -0.1);
    });
  }

  function applyZoom(delta) {
    state.zoom = Math.max(0.25, Math.min(1.9, state.zoom + delta));
    paper.scale(state.zoom);
  }

  function fitDiagram() {
    paper.scaleContentToFit({
      padding: 50,
      minScale: 0.25,
      maxScale: 1.2,
      useModelGeometry: true
    });
    state.zoom = paper.scale().sx;
  }

  function toggleFullscreen() {
    const card = dom.canvas.closest('.diagram-card');
    if (!document.fullscreenElement) {
      card.requestFullscreen().catch(err => {
        // eslint-disable-next-line no-console
        console.error(`Error al intentar activar pantalla completa: ${err.message}`);
      });
    } else {
      document.exitFullscreen();
    }
  }

  function resetView() {
    state.zoom = 1;
    paper.scale(1);
    paper.translate(0, 0);
  }

  function bindToolbar() {
    dom.zoomIn.addEventListener('click', function () { applyZoom(0.1); });
    dom.zoomOut.addEventListener('click', function () { applyZoom(-0.1); });
    dom.fitModel.addEventListener('click', fitDiagram);
    dom.resetView.addEventListener('click', resetView);
    dom.toggleFullscreen.addEventListener('click', toggleFullscreen);
    dom.resetModel.addEventListener('click', function () {
      buildBaseModel();
      fitDiagram();
    });
    dom.exportJson.addEventListener('click', exportJson);
  }

  function paletteDefaults(type) {
    const map = {
      pool: { label: 'Pool de proceso', sublabel: 'participante principal', size: { width: 800, height: 300 } },
      lane: { label: 'Lane operativa', sublabel: 'responsable', size: { width: 760, height: 84 } },
      startEvent: { label: 'Inicio' },
      messageEvent: { label: 'Evento de mensaje' },
      timerEvent: { label: 'Evento de tiempo' },
      errorEvent: { label: 'Evento de error' },
      endEvent: { label: 'Fin' },
      exclusiveGateway: { label: 'Decisión XOR' },
      parallelGateway: { label: 'Paralelo AND' },
      inclusiveGateway: { label: 'Inclusiva OR' },
      task: { label: 'Tarea', sublabel: 'acción general' },
      userTask: { label: 'Tarea de usuario', sublabel: 'actor humano' },
      serviceTask: { label: 'Tarea de servicio', sublabel: 'automatizada' },
      scriptTask: { label: 'Tarea de script', sublabel: 'lógica de reglas' },
      manualTask: { label: 'Tarea manual', sublabel: 'validación humana' },
      callActivity: { label: 'Subproceso invocado', sublabel: 'actividad externa' },
      sendTask: { label: 'Enviar información', sublabel: 'salida de mensaje' },
      receiveTask: { label: 'Recibir información', sublabel: 'espera de mensaje' },
      dataStore: { label: 'Base de conocimiento', sublabel: 'persistencia' },
      dataObject: { label: 'Documento de proceso', sublabel: 'entrada/salida' },
      textAnnotation: { label: 'Regla de negocio' }
    };
    return map[type] || { label: type };
  }

  function bindPalette() {
    const buttons = document.querySelectorAll('.palette-btn[data-type]');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const type = btn.getAttribute('data-type');
        const defaults = paletteDefaults(type);
        const id = getNextId(type);
        const cell = add(type, {
          id: id,
          label: defaults.label,
          sublabel: defaults.sublabel,
          size: defaults.size,
          position: { x: state.spawnX, y: state.spawnY },
          meta: {
            id: id,
            lane: 'por_definir',
            pool: 'por_definir',
            roles: [],
            regla: 'por_definir'
          }
        });
        state.spawnY += 118;
        if (state.spawnY > 1500) {
          state.spawnY = 120;
          state.spawnX += 260;
        }
        renderProperties(cell);
        refreshTaskList();
      });
    });
  }

  function rowsFromObject(obj) {
    const keys = Object.keys(obj);
    if (!keys.length) return '<div class="summary-line">Sin propiedades BPMN.</div>';
    const rows = keys.map(function (key) {
      const value = obj[key];
      const text = Array.isArray(value) ? value.join(', ') : String(value);
      return `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(text)}</dd>`;
    }).join('');
    return `<dl class="property-grid">${rows}</dl>`;
  }

  function renderProperties(cell) {
    if (!cell) {
      dom.selectedTitle.textContent = 'Selecciona un elemento para ver sus propiedades.';
      dom.propertiesPanel.innerHTML = '';
      return;
    }
    const meta = cell.get('bpmn') || {};
    dom.selectedTitle.textContent = `${meta.name || meta.id || cell.id} · ${meta.bpmnType || 'elemento'}`;
    dom.propertiesPanel.innerHTML = [
      rowsFromObject(meta),
      `<div class="json-box">${escapeHtml(JSON.stringify({
        position: cell.position(),
        size: cell.size()
      }, null, 2))}</div>`
    ].join('');
  }

  function refreshTaskList() {
    const taskCells = graph.getElements().filter(function (el) {
      return BPMN.isTaskCell(el);
    });

    dom.taskListBody.innerHTML = taskCells.map(function (cell, index) {
      const meta = cell.get('bpmn') || {};
      return `
        <tr>
          <td>${index + 1}</td>
          <td>${escapeHtml(meta.id || cell.id)}</td>
          <td>${escapeHtml(meta.bpmnType || '-')}</td>
          <td>${escapeHtml(meta.name || cell.attr('label/text') || '-')}</td>
          <td>${escapeHtml(meta.lane || '-')}</td>
          <td>${escapeHtml((meta.roles || []).join(', ') || '-')}</td>
          <td>${escapeHtml(meta.regla || '-')}</td>
        </tr>
      `;
    }).join('');

    const grouped = {};
    taskCells.forEach(function (cell) {
      const type = (cell.get('bpmn') || {}).bpmnType || 'task';
      grouped[type] = (grouped[type] || 0) + 1;
    });
    const detail = Object.keys(grouped).sort().map(function (k) {
      return `${k}: ${grouped[k]}`;
    }).join(' · ');
    dom.taskSummary.textContent = taskCells.length
      ? `Total tareas: ${taskCells.length} · ${detail}`
      : 'Sin tareas cargadas.';
  }

  function bindGraphObservers() {
    graph.on('add remove change:bpmn', refreshTaskList);
  }

  function buildBaseModel() {
    graph.clear();
    state.counters.clear();

    const poolCliente = add('pool', {
      id: 'pool_cliente',
      label: 'Usuarios y Clientes (Frontend)',
      sublabel: 'Interacciones externas vía Navegador Web',
      position: { x: 20, y: 20 },
      size: { width: 5000, height: 750 },
      meta: { id: 'pool_cliente', pool: 'cliente', owner: 'Usuarios' }
    });

    const laneAnonimo = add('lane', {
      id: 'lane_anonimo',
      label: 'Visitante (Anónimo)',
      sublabel: 'Sin autenticar',
      position: { x: 40, y: 80 },
      size: { width: 4960, height: 160 },
      meta: laneMeta('lane_anonimo', 'Visitante', 'pool_cliente', 'Público', ['anon'])
    });

    const laneConsultor = add('lane', {
      id: 'lane_consultor',
      label: 'Consultor',
      sublabel: 'Lectura básica',
      position: { x: 40, y: 240 },
      size: { width: 4960, height: 160 },
      meta: laneMeta('lane_consultor', 'Consultor', 'pool_cliente', 'Usuario', ['consultor'])
    });

    const laneTecnico = add('lane', {
      id: 'lane_tecnico',
      label: 'Técnico',
      sublabel: 'Ingreso de datos',
      position: { x: 40, y: 400 },
      size: { width: 4960, height: 160 },
      meta: laneMeta('lane_tecnico', 'Técnico', 'pool_cliente', 'Usuario', ['tecnico'])
    });

    const laneAdmin = add('lane', {
      id: 'lane_admin',
      label: 'Administrador',
      sublabel: 'Control total',
      position: { x: 40, y: 560 },
      size: { width: 4960, height: 190 },
      meta: laneMeta('lane_admin', 'Administrador', 'pool_cliente', 'Usuario', ['admin'])
    });

    const poolPlataforma = add('pool', {
      id: 'pool_plataforma',
      label: 'Plataforma SIGRIEGO (Backend)',
      sublabel: 'Microservicios, API y Bases de Datos',
      position: { x: 20, y: 850 },
      size: { width: 5000, height: 1600 },
      meta: { id: 'pool_plataforma', pool: 'plataforma', owner: 'Servidor' }
    });

    const laneUi = add('lane', {
      id: 'lane_ui',
      label: 'App React (Cliente Web)',
      sublabel: 'Validación y Presentación',
      position: { x: 40, y: 910 },
      size: { width: 4960, height: 300 },
      meta: laneMeta('lane_ui', 'Frontend', 'pool_plataforma', 'App', ['all'])
    });

    const laneApi = add('lane', {
      id: 'lane_api',
      label: 'API Flask (Routing/Auth)',
      sublabel: 'Controladores y Seguridad',
      position: { x: 40, y: 1210 },
      size: { width: 4960, height: 400 },
      meta: laneMeta('lane_api', 'API', 'pool_plataforma', 'Backend', ['all'])
    });

    const laneServicios = add('lane', {
      id: 'lane_servicios',
      label: 'Motor de Servicios',
      sublabel: 'Lógica GIS y Cálculos Fotovoltaicos',
      position: { x: 40, y: 1610 },
      size: { width: 4960, height: 400 },
      meta: laneMeta('lane_servicios', 'Services', 'pool_plataforma', 'Backend', ['internal'])
    });

    const laneBd = add('lane', {
      id: 'lane_bd',
      label: 'PostgreSQL / PostGIS',
      sublabel: 'Persistencia de Datos',
      position: { x: 40, y: 2010 },
      size: { width: 4960, height: 420 },
      meta: laneMeta('lane_bd', 'Database', 'pool_plataforma', 'DB', ['internal'])
    });

    [poolCliente, laneAnonimo, laneConsultor, laneTecnico, laneAdmin, poolPlataforma, laneUi, laneApi, laneServicios, laneBd].forEach(function (c) { c.toBack(); });

    // --- PHASE 1: AUTHENTICATION ---
    const evStartAuth = add('startEvent', { id: 'ev_start_auth', label: 'Inicia Sesión', position: { x: 180, y: 150 }, meta: { lane: 'Visitante' } });
    const tUiLogin = add('task', { id: 't_ui_login', label: 'Formulario de Login', sublabel: 'Captura credenciales', position: { x: 300, y: 1000 }, meta: taskMeta('t_ui_login', 'Formulario de Login', 'Frontend', ['anon']) });
    const tApiLogin = add('serviceTask', { id: 't_api_login', label: 'Endpoint /api/auth/login', sublabel: 'Verifica hash bcrypt', position: { x: 500, y: 1300 }, meta: taskMeta('t_api_login', 'Endpoint Login', 'API', ['anon']) });
    const dsUsers = add('dataStore', { id: 'ds_users', label: 'BD Usuarios', sublabel: 'Tabla auth.usuario', position: { x: 550, y: 2150 }, meta: { lane: 'Database', pool: 'plataforma' } });
    const tBdFetchUser = add('serviceTask', { id: 't_bd_fetch_user', label: 'Consultar Usuario', sublabel: 'SELECT * FROM usuario', position: { x: 500, y: 2050 }, meta: taskMeta('t_bd_fetch_user', 'Consulta BD', 'Database', ['internal']) });
    const gAuthCheck = add('exclusiveGateway', { id: 'g_auth_check', label: '¿Credenciales válidas?', position: { x: 800, y: 1320 }, meta: { lane: 'API' } });
    const evAuthFail = add('errorEvent', { id: 'ev_auth_fail', label: 'Error 401 / Denegado', position: { x: 800, y: 1020 }, meta: { lane: 'Frontend' } });
    const tApiToken = add('scriptTask', { id: 't_api_token', label: 'Generar JWT (Access+Refresh)', sublabel: 'Firma con clave secreta', position: { x: 1000, y: 1300 }, meta: taskMeta('t_api_token', 'Generación Token', 'API', ['internal']) });
    const tUiDashboard = add('userTask', { id: 't_ui_dashboard', label: 'Mostrar Dashboard', sublabel: 'Renderiza vista según Rol', position: { x: 1200, y: 1000 }, meta: taskMeta('t_ui_dashboard', 'Muestra UI Principal', 'Frontend', ['all']) });

    link('sequenceFlow', evStartAuth, tUiLogin);
    link('sequenceFlow', tUiLogin, tApiLogin);
    link('sequenceFlow', tApiLogin, tBdFetchUser);
    link('messageFlow', tBdFetchUser, dsUsers);
    link('sequenceFlow', tBdFetchUser, gAuthCheck);
    link('sequenceFlow', gAuthCheck, evAuthFail, 'No');
    link('sequenceFlow', gAuthCheck, tApiToken, 'Sí');
    link('sequenceFlow', tApiToken, tUiDashboard);

    // --- PHASE 2: ASSET MANAGEMENT (PARCELAS) ---
    const tTecnicoParcela = add('userTask', { id: 't_tecnico_parcela', label: 'Dibujar Parcela (GeoJSON)', sublabel: 'Herramienta de polígono', position: { x: 1400, y: 450 }, meta: taskMeta('t_tecnico_parcela', 'Dibujo Parcela', 'Técnico', ['tecnico']) });
    const tUiMap = add('task', { id: 't_ui_map', label: 'Leaflet Map', sublabel: 'Verifica límites Yucatán', position: { x: 1600, y: 1000 }, meta: taskMeta('t_ui_map', 'Mapa Interactivo', 'Frontend', ['tecnico']) });
    const tApiParcela = add('serviceTask', { id: 't_api_parcela', label: 'POST /api/gis/parcelas', sublabel: 'Recibe geometría', position: { x: 1800, y: 1300 }, meta: taskMeta('t_api_parcela', 'Endpoint Parcelas', 'API', ['tecnico']) });
    const tSrvArea = add('scriptTask', { id: 't_srv_area', label: 'Calcular Área (ha)', sublabel: 'Transformación EPSG', position: { x: 1800, y: 1700 }, meta: taskMeta('t_srv_area', 'Cálculo Área', 'Services', ['internal']) });
    const tBdInsertParcela = add('serviceTask', { id: 't_bd_insert_parcela', label: 'Guardar Parcela', sublabel: 'INSERT en parcelas', position: { x: 2000, y: 2050 }, meta: taskMeta('t_bd_insert_parcela', 'Inserta BD', 'Database', ['internal']) });
    const dsParcelas = add('dataStore', { id: 'ds_parcelas', label: 'BD Geoespacial', sublabel: 'Tabla parcelas (PostGIS)', position: { x: 2050, y: 2200 }, meta: { lane: 'Database' } });

    link('sequenceFlow', tUiDashboard, tTecnicoParcela);
    link('sequenceFlow', tTecnicoParcela, tUiMap);
    link('sequenceFlow', tUiMap, tApiParcela);
    link('sequenceFlow', tApiParcela, tSrvArea);
    link('sequenceFlow', tSrvArea, tBdInsertParcela);
    link('messageFlow', tBdInsertParcela, dsParcelas);

    // --- PHASE 3: ENGINEERING (CALCULOS) ---
    const tUiDimensionar = add('userTask', { id: 't_ui_dimensionar', label: 'Configurar Proyecto', sublabel: 'Define KC y CDT', position: { x: 2300, y: 1000 }, meta: taskMeta('t_ui_dimensionar', 'Input Parámetros', 'Frontend', ['tecnico']) });
    const tApiDimensionar = add('serviceTask', { id: 't_api_dimensionar', label: 'POST /api/calculos/dimensionar', sublabel: 'Orquestador principal', position: { x: 2500, y: 1300 }, meta: taskMeta('t_api_dimensionar', 'Endpoint Calculos', 'API', ['tecnico']) });
    const tSrvClima = add('serviceTask', { id: 't_srv_clima', label: 'Interpolar Clima (IDW)', sublabel: 'HSP, Evaporación', position: { x: 2700, y: 1700 }, meta: taskMeta('t_srv_clima', 'GIS IDW', 'Services', ['internal']) });
    const tSrvEngine = add('callActivity', { id: 't_srv_engine', label: 'Motor de Dimensionamiento', sublabel: 'Potencia FV e Hidráulica', position: { x: 2950, y: 1700 }, meta: taskMeta('t_srv_engine', 'Cálculo Ingeniería', 'Services', ['internal']) });
    const tSrvSelector = add('scriptTask', { id: 't_srv_selector', label: 'Selector de Hardware', sublabel: 'Bombas y Paneles', position: { x: 3200, y: 1700 }, meta: taskMeta('t_srv_selector', 'Selección Lógica', 'Services', ['internal']) });
    const tBdCat = add('serviceTask', { id: 't_bd_cat', label: 'Leer Catálogo', sublabel: 'Filtra componentes activos', position: { x: 3200, y: 2050 }, meta: taskMeta('t_bd_cat', 'Consulta Catálogo', 'Database', ['internal']) });
    const dsCatalogo = add('dataStore', { id: 'ds_catalogo', label: 'Catálogo Hardware', sublabel: 'Tablas bomba, panel', position: { x: 3250, y: 2200 }, meta: { lane: 'Database' } });

    link('sequenceFlow', tBdInsertParcela, tUiDimensionar); // Flow returns to UI for next step
    link('sequenceFlow', tUiDimensionar, tApiDimensionar);
    link('sequenceFlow', tApiDimensionar, tSrvClima);
    link('sequenceFlow', tSrvClima, tSrvEngine);
    link('sequenceFlow', tSrvEngine, tSrvSelector);
    link('sequenceFlow', tBdCat, tSrvSelector); // Catalog is input to selector
    link('messageFlow', tBdCat, dsCatalogo);

    // --- PHASE 4: AUDIT & PERSISTENCE ---
    const gSaveCheck = add('exclusiveGateway', { id: 'g_save_check', label: '¿Guardar Proyecto?', position: { x: 3500, y: 1320 }, meta: { lane: 'API' } });
    const tBdSaveProj = add('serviceTask', { id: 't_bd_save_proj', label: 'Persistir Proyecto', sublabel: 'INSERT proyecto_dimensionamiento', position: { x: 3700, y: 2050 }, meta: taskMeta('t_bd_save_proj', 'Guardado DB', 'Database', ['internal']) });
    const dsProyectos = add('dataStore', { id: 'ds_proyectos', label: 'BD Proyectos', sublabel: 'Resultados Históricos', position: { x: 3750, y: 2200 }, meta: { lane: 'Database' } });
    const tApiReport = add('serviceTask', { id: 't_api_report', label: 'Generar Reporte PDF', sublabel: 'Documento Técnico', position: { x: 3900, y: 1300 }, meta: taskMeta('t_api_report', 'Servicio PDF', 'API', ['all']) });
    const tUiShowResult = add('task', { id: 't_ui_show_result', label: 'Mostrar Resultados', sublabel: 'Gráficas y PDF', position: { x: 4100, y: 1000 }, meta: taskMeta('t_ui_show_result', 'Render final', 'Frontend', ['all']) });
    const evEndProcess = add('endEvent', { id: 'ev_end_process', label: 'Fin del Proceso', position: { x: 4400, y: 1020 }, meta: { lane: 'Frontend' } });

    link('sequenceFlow', tSrvSelector, gSaveCheck);
    link('sequenceFlow', gSaveCheck, tBdSaveProj, 'Sí');
    link('messageFlow', tBdSaveProj, dsProyectos);
    link('sequenceFlow', tBdSaveProj, tApiReport);
    link('sequenceFlow', gSaveCheck, tApiReport, 'No'); // Bypasses save
    link('sequenceFlow', tApiReport, tUiShowResult);
    link('sequenceFlow', tUiShowResult, evEndProcess);

    graph.getElements().forEach(function (cell) {
      if (!BPMN.isBackgroundCell(cell)) {
        cell.toFront();
      }
    });

    refreshTaskList();
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function exportJson() {
    const payload = {
      metadata: {
        nombre: 'SIGRIEGO BPMN base',
        version: 2,
        generado_en: new Date().toISOString(),
        roles: ROLE_MATRIX
      },
      graph: graph.toJSON()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sigriego_bpmn_modelo.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  function init() {
    dom.canvas = document.getElementById('bpmn-canvas');
    dom.zoomIn = document.getElementById('zoom-in');
    dom.zoomOut = document.getElementById('zoom-out');
    dom.fitModel = document.getElementById('fit-model');
    dom.resetView = document.getElementById('reset-view');
    dom.resetModel = document.getElementById('reset-model');
    dom.exportJson = document.getElementById('export-json');
    dom.toggleFullscreen = document.getElementById('toggle-fullscreen');
    dom.taskListBody = document.getElementById('task-list-body');
    dom.taskSummary = document.getElementById('task-summary');
    dom.selectedTitle = document.getElementById('selected-title');
    dom.propertiesPanel = document.getElementById('properties-panel');

    buildPaper();
    bindToolbar();
    bindPalette();
    bindGraphObservers();
    buildBaseModel();
    fitDiagram();
  }

  onReady(init);
})();
