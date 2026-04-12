/**
 * _controls.js — Controles interactivos para diagramas Mermaid
 * Zoom, pan y exportación PNG para cada .diagram-card
 * Requiere: panzoom (CDN) cargado antes de este script
 */
(function () {
  'use strict';

  // ── Esperar a que Mermaid termine de renderizar ──────────────────────────
  function waitForSvgs(callback, retries = 30) {
    const svgs = document.querySelectorAll('.diagram-body svg');
    if (svgs.length > 0) {
      callback();
    } else if (retries > 0) {
      setTimeout(() => waitForSvgs(callback, retries - 1), 150);
    }
  }

  // ── Inicializar controles en todas las tarjetas ──────────────────────────
  function initControls() {
    document.querySelectorAll('.diagram-card').forEach((card, idx) => {
      const header = card.querySelector('.diagram-card-header');
      const body   = card.querySelector('.diagram-body');
      if (!header || !body) return;

      const mermaidEl = body.querySelector('.mermaid');
      const svgEl     = body.querySelector('svg');
      if (!mermaidEl || !svgEl) return;

      // Asegurar que el SVG tenga dimensiones explícitas (mermaid a veces no las pone)
      if (!svgEl.getAttribute('width') || svgEl.getAttribute('width') === '100%') {
        const bb = svgEl.getBBox ? svgEl.getBBox() : null;
        const vb = svgEl.getAttribute('viewBox');
        if (vb) {
          const parts = vb.split(/[\s,]+/);
          if (parts.length === 4) {
            svgEl.setAttribute('width',  parts[2]);
            svgEl.setAttribute('height', parts[3]);
          }
        } else if (bb) {
          svgEl.setAttribute('width',  bb.width  || 800);
          svgEl.setAttribute('height', bb.height || 400);
        }
      }

      // Wrap el mermaid div para que panzoom no colisione con el flex del body
      const wrap = document.createElement('div');
      wrap.className = 'pz-wrap';
      mermaidEl.parentNode.insertBefore(wrap, mermaidEl);
      wrap.appendChild(mermaidEl);

      // Aplicar panzoom al wrapper
      const pz = panzoom(wrap, {
        maxZoom: 8,
        minZoom: 0.2,
        bounds: false,
        boundsPadding: 0.05,
        zoomDoubleClickSpeed: 1.4,
        pinchSpeed: 1,
        smoothScroll: true,
        beforeWheel: () => false,  // siempre permitir wheel zoom
      });

      // Hint de interacción
      const hint = document.createElement('div');
      hint.className = 'pz-hint';
      hint.textContent = '⊕ Scroll para zoom · Arrastra para mover';
      body.appendChild(hint);
      setTimeout(() => hint.classList.add('pz-hint-hide'), 3000);

      // Toolbar de controles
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

      // ── Acciones del toolbar ───────────────────────────────────────────
      toolbar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const cx = body.clientWidth  / 2;
        const cy = body.clientHeight / 2;

        if (action === 'zoom-in')    pz.smoothZoom(cx, cy, 1.35);
        if (action === 'zoom-out')   pz.smoothZoom(cx, cy, 0.74);
        if (action === 'reset') {
          pz.moveTo(0, 0);
          pz.zoomAbs(0, 0, 1);
        }
        if (action === 'fullscreen') toggleFullscreen(card, pz);
        if (action === 'export')     exportPng(svgEl, name);
      });

      // Doble click en el body para fullscreen rápido
      body.addEventListener('dblclick', () => toggleFullscreen(card, pz));
    });
  }

  // ── Fullscreen ────────────────────────────────────────────────────────────
  function toggleFullscreen(card, pz) {
    const isFs = card.classList.toggle('diagram-fullscreen');
    document.body.classList.toggle('has-fullscreen', isFs);
    // Resetear transform al entrar/salir para que el diagrama sea visible
    setTimeout(() => {
      if (pz) { pz.moveTo(0, 0); pz.zoomAbs(0, 0, 1); }
    }, 100);
  }

  // Tecla Escape cierra fullscreen
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.diagram-fullscreen').forEach(el => {
        el.classList.remove('diagram-fullscreen');
      });
      document.body.classList.remove('has-fullscreen');
    }
  });

  // ── Exportar SVG → PNG ────────────────────────────────────────────────────
  function exportPng(svgEl, filename) {
    // Clonar SVG y preparar
    const clone = svgEl.cloneNode(true);

    // Fondo oscuro dentro del SVG
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', '0'); rect.setAttribute('y', '0');
    rect.setAttribute('width',  '100%'); rect.setAttribute('height', '100%');
    rect.setAttribute('fill', '#0d1117');
    clone.insertBefore(rect, clone.firstChild);

    // Dimensiones
    let w = parseInt(svgEl.getAttribute('width'))  || 0;
    let h = parseInt(svgEl.getAttribute('height')) || 0;
    const vb = svgEl.getAttribute('viewBox');
    if ((!w || !h) && vb) {
      const p = vb.split(/[\s,]+/).map(Number);
      if (p.length === 4) { w = p[2]; h = p[3]; }
    }
    if (!w) w = svgEl.getBoundingClientRect().width  || 1200;
    if (!h) h = svgEl.getBoundingClientRect().height || 700;

    clone.setAttribute('width',  w);
    clone.setAttribute('height', h);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    // Inline all computed styles for text elements
    clone.querySelectorAll('text, tspan').forEach(el => {
      el.style.fontFamily = 'monospace, sans-serif';
      el.style.fill       = el.style.fill || '#e6edf3';
    });

    const svgStr = new XMLSerializer().serializeToString(clone);

    // Canvas 2× para retina
    const scale  = 2;
    const canvas = document.createElement('canvas');
    canvas.width  = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);

    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const img  = new Image();

    img.onload = () => {
      ctx.drawImage(img, 0, 0);
      const a = document.createElement('a');
      a.download = filename + '.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
      URL.revokeObjectURL(url);
      showExportFeedback();
    };
    img.onerror = () => {
      // fallback: descargar SVG directamente
      const a = document.createElement('a');
      a.download = filename + '.svg';
      a.href = url;
      a.click();
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function showExportFeedback() {
    const toast = document.createElement('div');
    toast.className = 'export-toast';
    toast.textContent = '✓ PNG exportado';
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 400); }, 2500);
  }

  // ── Arrancar ──────────────────────────────────────────────────────────────
  if (document.readyState === 'complete') {
    waitForSvgs(initControls);
  } else {
    window.addEventListener('load', () => waitForSvgs(initControls));
  }
})();
