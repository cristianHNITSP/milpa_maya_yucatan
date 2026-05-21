const API = `${CONFIG.API_URL}/api`;

let map = null;
let rasterLayer = null;

const PALETTES = {
    irradiacion:    ['#1a237e','#1565c0','#0288d1','#00acc1','#26a69a','#66bb6a','#d4e157','#ffca28','#ef6c00','#b71c1c'],
    evaporacion:    ['#fff9f0','#fde8c8','#fcc58a','#f99c4a','#f46d25','#d94701','#a33100','#7a1f5e','#4a148c','#1a237e'],
    precipitacion:  ['#fffde7','#fff59d','#81d4fa','#4fc3f7','#29b6f6','#039be5','#0277bd','#01579b','#1a237e','#0d47a1'],
    et0:            ['#e8f5e9','#c8e6c9','#a5d6a7','#81c784','#66bb6a','#4caf50','#43a047','#388e3c','#2e7d32','#1b5e20'],
    nivel_freatico: ['#e3f2fd','#90caf9','#42a5f5','#1565c0','#0d47a1','#1a237e','#311b92','#4a148c','#880e4f','#b71c1c'],
    aptitud:        ['#b71c1c','#e53935','#fb8c00','#fdd835','#c0ca33','#7cb342','#2e7d32','#1b5e20','#0d47a1','#1a237e'],
};

const UNITS = {
    irradiacion: 'kWh/m²/día',
    evaporacion: 'mm/mes',
    precipitacion: 'mm/mes',
    et0: 'mm/mes',
    nivel_freatico: 'm profundidad',
    aptitud: 'índice 0-100',
};

const PROP_KEY = {
    irradiacion: 'irradiacion_hsp',
    evaporacion: 'evaporacion_mm',
    precipitacion: 'precipitacion_mm',
    et0: 'et0_mm',
    nivel_freatico: 'nivel_freatico_m',
    aptitud: 'aptitud',
};

function lerp(a, b, t) { return a + (b - a) * t; }

function valToColor(val, min, max, palette) {
    const t = Math.max(0, Math.min(1, (val - min) / (max - min)));
    const n = palette.length - 1;
    const i = Math.floor(t * n);
    const f = t * n - i;
    if (i >= n) return palette[n];
    const c1 = hexToRgb(palette[i]);
    const c2 = hexToRgb(palette[i + 1]);
    const r = Math.round(lerp(c1.r, c2.r, f));
    const g = Math.round(lerp(c1.g, c2.g, f));
    const b = Math.round(lerp(c1.b, c2.b, f));
    return `rgb(${r},${g},${b})`;
}

function hexToRgb(hex) {
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    return { r, g, b };
}

async function fetchRaster(capa, mes, res) {
    let url;
    if (capa === 'nivel_freatico') {
        url = `/api/gis/raster/nivel_freatico?res=${res}`;
    } else if (capa === 'aptitud') {
        url = `/api/gis/raster/aptitud?mes=${mes}&res=${res}`;
    } else {
        url = `/api/gis/raster/${capa}?mes=${mes}&res=${res}`;
    }
    
    const r = await AUTH.fetch(url);
    if (!r.ok) throw new Error(`Error ${r.status}`);
    return r.json();
}

function renderLayer(geojson, capa) {
    if (rasterLayer) map.removeLayer(rasterLayer);

    const key = PROP_KEY[capa];
    const vals = geojson.features.map(f => f.properties[key]).filter(v => v != null);
    if (vals.length === 0) return;
    
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const palette = PALETTES[capa];

    rasterLayer = L.geoJSON(geojson, {
        style: f => ({
            fillColor: valToColor(f.properties[key], min, max, palette),
            fillOpacity: 0.75,
            color: 'transparent',
            weight: 0,
        }),
        onEachFeature: (f, layer) => {
            const v = f.properties[key];
            const unit = UNITS[capa];
            const mesName = f.properties.nombre_mes ? ` · ${f.properties.nombre_mes}` : '';
            layer.bindTooltip(`<b>${v?.toFixed(2)}</b> ${unit}${mesName}`, { sticky: true });
        },
    }).addTo(map);

    const bar = document.getElementById('legend-bar');
    bar.style.background = `linear-gradient(to right, ${palette.join(',')})`;
    document.getElementById('legend-min').textContent = min.toFixed(1);
    document.getElementById('legend-max').textContent = max.toFixed(1);
    document.getElementById('legend-unit').textContent = UNITS[capa];
    document.getElementById('legend-title').textContent = {
        irradiacion: 'Irradiación Solar',
        evaporacion: 'Evaporación',
        precipitacion: 'Precipitación',
        et0: 'Evapotranspiración (ET0)',
        nivel_freatico: 'Nivel del Agua',
        aptitud: 'Aptitud Agrícola',
    }[capa];
}

async function cargar() {
    if (typeof AUTH !== 'undefined' && !AUTH.isAuthenticated()) {
        alert("Debes iniciar sesión para visualizar los mapas.");
        window.location.href = 'test_auth.html';
        return;
    }

    const capa = document.getElementById('capa').value;
    const mes  = document.getElementById('mes').value;
    const res  = document.getElementById('res').value;
    const status = document.getElementById('status');

    status.textContent = 'Cargando datos...';
    status.style.color = 'var(--primary)';
    
    try {
        const geojson = await fetchRaster(capa, mes, res);
        renderLayer(geojson, capa);
        const n = geojson.features?.length ?? 0;
        status.textContent = `✓ ${n} zonas cargadas`;
        status.style.color = '#2e7d32';
    } catch (e) {
        status.textContent = `✗ ${e.message}`;
        status.style.color = '#ef5350';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const yucatanBounds = [[19.5, -91.0], [21.7, -87.4]];
    map = L.map('map', {
        zoomControl: false,
        maxBounds: yucatanBounds,
        maxBoundsViscosity: 1.0,
        minZoom: 7,
    }).setView([20.6, -89.2], 8);
    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '© CartoDB',
        subdomains: 'abcd',
    }).addTo(map);

    document.getElementById('btnCargar').addEventListener('click', cargar);
    
    document.getElementById('capa').addEventListener('change', () => {
        const capa = document.getElementById('capa').value;
        document.getElementById('mes').disabled = capa === 'nivel_freatico';
    });

    if (typeof AUTH !== 'undefined' && AUTH.isAuthenticated()) {
        cargar();
    } else {
        document.getElementById('status').textContent = 'Inicia sesión para cargar';
    }
});
