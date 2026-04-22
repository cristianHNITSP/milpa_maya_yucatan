/**
 * _controls.js — Controles interactivos para diagramas Mermaid y JointJS
 * Zoom, pan, modo claro/oscuro y exportación PNG transparente
 */
(function () {
  'use strict';

  // ── Gestión de Temas ──────────────────────────────────────────────────────
  const Theme = {
    current: localStorage.getItem('diagram-theme') || 'dark',

    init() {
      this.apply(this.current);
      this.injectToggle();
    },

    apply(theme) {
      this.current = theme;
      document.body.classList.toggle('light-mode', theme === 'light');
      localStorage.setItem('diagram-theme', theme);
      document.querySelectorAll('.tool-btn-theme i').forEach(icon => {
        icon.className = theme === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
      });
    },

    toggle() {
      this.apply(this.current === 'dark' ? 'light' : 'dark');
    },

    injectToggle() {
      const navRight = document.querySelector('.navbar-right');
      if (navRight && !document.getElementById('theme-toggle-nav')) {
        const btn = document.createElement('button');
        btn.id = 'theme-toggle-nav';
        btn.className = 'tool-btn tool-btn-theme';
        btn.style.marginLeft = '0.5rem';
        btn.title = 'Cambiar tema';
        btn.innerHTML = `<i class="fa-solid ${this.current === 'light' ? 'fa-moon' : 'fa-sun'}"></i>`;
        btn.onclick = () => this.toggle();
        navRight.appendChild(btn);
      }
    }
  };

  // ── Esperar a que Mermaid termine de renderizar ──────────────────────────
  function waitForSvgs(callback, retries = 30) {
    const svgs = document.querySelectorAll('.diagram-body svg');
    if (svgs.length > 0) {
      callback();
    } else if (retries > 0) {
      setTimeout(() => waitForSvgs(callback, retries - 1), 150);
    }
  }

  // ── Inicializar controles en todas las tarjetas Mermaid ──────────────────
  function initControls() {
    document.querySelectorAll('.diagram-card').forEach((card, idx) => {
      const header = card.querySelector('.diagram-card-header');
      const body = card.querySelector('.diagram-body');
      if (!header || !body) return;

      const mermaidEl = body.querySelector('.mermaid');
      const svgEl = body.querySelector('svg');
      if (!mermaidEl || !svgEl) return;

      if (!svgEl.getAttribute('width') || svgEl.getAttribute('width') === '100%') {
        const vb = svgEl.getAttribute('viewBox');
        if (vb) {
          const parts = vb.split(/[\s,]+/);
          if (parts.length === 4) {
            svgEl.setAttribute('width', parts[2]);
            svgEl.setAttribute('height', parts[3]);
          }
        } else {
          const bb = svgEl.getBBox ? svgEl.getBBox() : null;
          if (bb) {
            svgEl.setAttribute('width', bb.width || 800);
            svgEl.setAttribute('height', bb.height || 400);
          }
        }
      }

      const wrap = document.createElement('div');
      wrap.className = 'pz-wrap';
      mermaidEl.parentNode.insertBefore(wrap, mermaidEl);
      wrap.appendChild(mermaidEl);

      const pz = panzoom(wrap, {
        maxZoom: 8, minZoom: 0.2, bounds: false,
        zoomDoubleClickSpeed: 1.4, smoothScroll: true,
        beforeWheel: () => false,
      });

      const hint = document.createElement('div');
      hint.className = 'pz-hint';
      hint.textContent = '⊕ Scroll para zoom · Arrastra para mover';
      body.appendChild(hint);
      setTimeout(() => hint.classList.add('pz-hint-hide'), 3000);

      const name = header.querySelector('h3')?.textContent?.trim()
        ?.replace(/\s+/g, '_').slice(0, 40) || `diagrama_${idx + 1}`;

      const toolbar = document.createElement('div');
      toolbar.className = 'diagram-toolbar';
      toolbar.innerHTML = `
        <button class="tool-btn" data-action="zoom-in"   title="Acercar">+</button>
        <button class="tool-btn" data-action="zoom-out"  title="Alejar">−</button>
        <button class="tool-btn" data-action="reset"     title="Restablecer vista">⟳</button>
        <button class="tool-btn" data-action="fullscreen" title="Pantalla completa">⛶</button>
        <button class="tool-btn tool-btn-export" data-action="export" title="Exportar PNG">↓ PNG</button>
      `;
      header.appendChild(toolbar);

      toolbar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const cx = body.clientWidth / 2;
        const cy = body.clientHeight / 2;

        if (action === 'zoom-in') pz.smoothZoom(cx, cy, 1.35);
        if (action === 'zoom-out') pz.smoothZoom(cx, cy, 0.74);
        if (action === 'reset') { pz.moveTo(0, 0); pz.zoomAbs(0, 0, 1); }
        if (action === 'fullscreen') toggleFullscreen(card, pz);
        if (action === 'export') exportMermaidPng(svgEl, name);
      });

      body.addEventListener('dblclick', () => toggleFullscreen(card, pz));
    });
  }

  function toggleFullscreen(card, pz) {
    const isFs = card.classList.toggle('diagram-fullscreen');
    document.body.classList.toggle('has-fullscreen', isFs);
    setTimeout(() => { if (pz) { pz.moveTo(0, 0); pz.zoomAbs(0, 0, 1); } }, 100);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.diagram-fullscreen').forEach(el => el.classList.remove('diagram-fullscreen'));
      document.body.classList.remove('has-fullscreen');
    }
  });

  // ── Exportar SVG Mermaid → PNG ───────────────────────────────────────────
  function exportMermaidPng(svgEl, filename) {
    const isLight = document.body.classList.contains('light-mode');
    const useTransparent = confirm("¿Deseas el fondo transparente?\n(Cancelar para incluir el fondo del tema actual)");

    const clone = svgEl.cloneNode(true);

    let styleString = "";
    Array.from(document.styleSheets).forEach(sheet => {
      try {
        const rules = sheet.cssRules || sheet.rules;
        Array.from(rules).forEach(rule => {
          if (rule.selectorText && (
            rule.selectorText.includes('mermaid') ||
            rule.cssText.includes('--mermaid') ||
            rule.cssText.includes('Outfit') ||
            rule.cssText.includes('Inter')
          )) {
            styleString += rule.cssText + "\n";
          }
        });
      } catch (e) { }
    });

    const userFontSize = prompt("Tamaño de fuente para exportación (ej: 14, 16, 18):", "14") || "14";
    const fontSize = userFontSize + "px";

    const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style");
    const themeVars = isLight ? `
      :root, svg { --mermaid-text: #24292f; --mermaid-node-bg: #f6f8fa; --mermaid-node-border: #d0d7de; --mermaid-line: #0969da; --mermaid-label-bg: #ffffff; }
    ` : `
      :root, svg { --mermaid-text: #e6edf3; --mermaid-node-bg: #1c2128; --mermaid-node-border: #30363d; --mermaid-line: #58a6ff; --mermaid-label-bg: #161b22; }
    `;

    styleEl.textContent = styleString + themeVars + `
      text, tspan, .nodeText, .label { font-family: 'Outfit', 'Inter', sans-serif !important; font-size: ${fontSize} !important; text-rendering: geometricPrecision !important; }
    `;
    clone.insertBefore(styleEl, clone.firstChild);

    if (!useTransparent) {
      const bgColor = isLight ? '#ffffff' : '#0d1117';
      const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bgRect.setAttribute('x', '-5000'); bgRect.setAttribute('y', '-5000');
      bgRect.setAttribute('width', '10000'); bgRect.setAttribute('height', '10000');
      bgRect.setAttribute('fill', bgColor);
      clone.insertBefore(bgRect, clone.firstChild);
    }

    const userPadding = prompt("Margen extra (Padding) para evitar recortes:", "120") || "120";
    const PADDING = parseInt(userPadding);
    let w = 0, h = 0, minX = 0, minY = 0;
    const vb = svgEl.getAttribute('viewBox');
    if (vb) {
      const p = vb.trim().split(/[\s,]+/).map(Number);
      minX = p[0]; minY = p[1]; w = p[2]; h = p[3];
    } else {
      const bb = svgEl.getBBox();
      minX = bb.x; minY = bb.y; w = bb.width; h = bb.height;
    }

    renderToCanvas(clone, w, h, minX, minY, PADDING, 3, filename, isLight);
  }

  // ── Exportar SVG JointJS → PNG ───────────────────────────────────────────
  // Se activa desde jointjs-config.js via window._SIGRIEGO_EXPORT.initJointExport()
  // Solo agrega un botón PNG bajo el contenedor del diagrama.
  function initJointExport(containerId, diagramName) {
    // Esperar a que el DOM y JointJS terminen de renderizar
    setTimeout(() => {
      const container = document.getElementById(containerId);
      if (!container) return;
      if (container.parentElement.querySelector('.joint-export-btn')) return;

      const btn = document.createElement('button');
      btn.className = 'tool-btn tool-btn-export joint-export-btn';
      btn.title = 'Exportar PNG del diagrama JointJS';
      btn.innerHTML = '<i class="fa-solid fa-image"></i> Exportar PNG';
      btn.style.cssText = 'margin-top:8px; display:inline-block;';
      container.insertAdjacentElement('afterend', btn);

      btn.addEventListener('click', () => exportJointPng(container, diagramName));
    }, 800);
  }

  function exportJointPng(container, filename) {
    const svgEl = container.querySelector('svg');
    if (!svgEl) { alert('No se encontró el SVG del diagrama.'); return; }

    const isLight = document.body.classList.contains('light-mode');
    const useTransparent = confirm("¿Fondo transparente?\n(Cancelar = fondo del tema actual)");

    const clone = svgEl.cloneNode(true);

    // Resolver variables CSS en el clon para que el PNG no dependa del navegador
    const cssVars = buildVarMap(isLight);
    resolveVarsInClone(svgEl, clone, cssVars);

    // Inyectar estilo base con fuentes
    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    styleEl.textContent = `
      text { font-family: 'Outfit', 'Inter', -apple-system, sans-serif; }
      .icon text { font-family: "Font Awesome 6 Free","Font Awesome 5 Free",FontAwesome; font-weight:900; }
    `;
    clone.insertBefore(styleEl, clone.firstChild);

    if (!useTransparent) {
      const bgColor = isLight ? '#f6f8fa' : '#0d1117';
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', '-9999'); bg.setAttribute('y', '-9999');
      bg.setAttribute('width', '99999'); bg.setAttribute('height', '99999');
      bg.setAttribute('fill', bgColor);
      clone.insertBefore(bg, clone.firstChild);
    }

    const PADDING = 60;
    let minX = 0, minY = 0, w = 0, h = 0;
    const vb = svgEl.getAttribute('viewBox');
    if (vb) {
      const p = vb.trim().split(/[\s,]+/).map(Number);
      minX = p[0]; minY = p[1]; w = p[2]; h = p[3];
    } else {
      try {
        const bb = svgEl.getBBox();
        minX = bb.x; minY = bb.y; w = bb.width; h = bb.height;
      } catch (e) {
        w = container.clientWidth || 1200;
        h = container.clientHeight || 800;
      }
    }

    renderToCanvas(clone, w, h, minX, minY, PADDING, 2, filename, isLight);
  }

  // ── Función compartida: serializar SVG y generar PNG ────────────────────
  function renderToCanvas(cloneSvg, w, h, minX, minY, PADDING, SCALE, filename, isLight) {
    const finalW = w + PADDING * 2;
    const finalH = h + PADDING * 2;
    cloneSvg.setAttribute('width', finalW);
    cloneSvg.setAttribute('height', finalH);
    cloneSvg.setAttribute('viewBox', `${minX - PADDING} ${minY - PADDING} ${finalW} ${finalH}`);
    cloneSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    const svgStr = new XMLSerializer().serializeToString(cloneSvg);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(finalW * SCALE);
    canvas.height = Math.round(finalH * SCALE);
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.download = `${filename}_${isLight ? 'claro' : 'oscuro'}.png`;
      a.href = canvas.toDataURL('image/png', 1.0);
      a.click();
      showExportFeedback();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      alert('Error al renderizar. Intenta con fondo no transparente o un padding mayor.');
    };
    img.src = url;
  }

  // ── Resolver var(--...) en el clon SVG ──────────────────────────────────
  function buildVarMap(isLight) {
    return isLight ? {
      '--text-primary':   '#24292f',
      '--text-secondary': '#57606a',
      '--text-muted':     '#8b949e',
      '--bg-dark':        '#f6f8fa',
      '--bg-card':        '#ffffff',
      '--border':         '#d0d7de',
      '--accent-blue':    '#0969da',
      '--accent-green':   '#1a7f37',
      '--accent-red':     '#cf222e',
      '--accent-orange':  '#bc4c00',
      '--accent-yellow':  '#9a6700',
      '--accent-purple':  '#8250df',
      '--j-link':         '#8b949e',
    } : {
      '--text-primary':   '#e6edf3',
      '--text-secondary': '#8b949e',
      '--text-muted':     '#6e7681',
      '--bg-dark':        '#0d1117',
      '--bg-card':        '#161b22',
      '--border':         '#30363d',
      '--accent-blue':    '#58a6ff',
      '--accent-green':   '#3fb950',
      '--accent-red':     '#f85149',
      '--accent-orange':  '#ffa657',
      '--accent-yellow':  '#e3b341',
      '--accent-purple':  '#bc8cff',
      '--j-link':         '#8b949e',
    };
  }

  function resolveVarsInClone(original, clone, vars) {
    function resolve(value) {
      if (!value || !value.includes('var(')) return value;
      return value.replace(/var\(([^,)]+)(?:,\s*([^)]+))?\)/g, (_, name, fallback) => {
        return vars[name.trim()] || fallback || 'inherit';
      });
    }

    const origEls = Array.from(original.querySelectorAll('*'));
    const cloneEls = Array.from(clone.querySelectorAll('*'));

    origEls.forEach((el, i) => {
      const cel = cloneEls[i];
      if (!cel) return;
      ['fill', 'stroke', 'color', 'stop-color'].forEach(attr => {
        const val = el.getAttribute(attr);
        if (val && val.includes('var(')) cel.setAttribute(attr, resolve(val));
      });
      const style = el.getAttribute('style');
      if (style && style.includes('var(')) cel.setAttribute('style', resolve(style));
    });
  }

  function showExportFeedback() {
    const toast = document.createElement('div');
    toast.className = 'export-toast';
    toast.textContent = '✓ Imagen exportada';
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 400); }, 3000);
  }

  // ── API pública para JointJS ─────────────────────────────────────────────
  // jointjs-config.js llama a esto desde attachControls().
  window._SIGRIEGO_EXPORT = { initJointExport };

  if (document.readyState === 'complete') {
    Theme.init();
    waitForSvgs(initControls);
  } else {
    window.addEventListener('load', () => {
      Theme.init();
      waitForSvgs(initControls);
    });
  }
})();
