const API_BASE = `${CONFIG.API_URL}/api`;

let currentClimateData = [];
let map = null;
let marker = null;
let ultimaSimulacion = null;
let currentAbortController = null;

function initMap() {
    // Verificar sesión al inicio
    if (typeof AUTH !== 'undefined' && !AUTH.isAuthenticated()) {
        alert("Debes iniciar sesión para usar esta herramienta.");
        window.location.href = 'test_auth.html';
        return;
    }

    const yucatanBounds = [[19.5, -91.0], [21.7, -87.4]];
    map = L.map('map', { 
        maxBounds: yucatanBounds, 
        maxBoundsViscosity: 1.0, 
        minZoom: 8 
    }).setView([20.8, -89.0], 8);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { 
        maxZoom: 18, 
        attribution: '© OpenStreetMap' 
    }).addTo(map);

    map.on('click', async (e) => {
        const lat = e.latlng.lat;
        const lon = e.latlng.lng;
        if(marker) map.removeLayer(marker);
        marker = L.marker([lat, lon]).addTo(map);
        await fetchClimateData(lat, lon);
    });
}

function goToValladolid() {
    const lat = 20.6903; const lon = -88.2017;
    map.setView([lat, lon], 12);
    if(marker) map.removeLayer(marker);
    marker = L.marker([lat, lon]).addTo(map);
    fetchClimateData(lat, lon);
}

async function fetchClimateData(lat, lon) {
    // Si hay una petición anterior en curso, la cancelamos
    if (currentAbortController) {
        currentAbortController.abort();
    }
    currentAbortController = new AbortController();
    const signal = currentAbortController.signal;

    const tbody = document.getElementById('mes-tbody');
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center">Cargando datos...</td></tr>';
    
    // Usamos un array local para no corromper los datos si hay clics muy rápidos
    let tempData = [];
    try {
        for(let mes = 1; mes <= 12; mes++) {
            // Pasamos la señal de aborto a la petición fetch (AUTH.fetch debe aceptarla si usa fetch nativo, 
            // pero para asegurar pasamos el signal en las opciones)
            const res = await AUTH.fetch(`/api/gis/interpolacion/clima?lat=${lat}&lon=${lon}&mes=${mes}`, { signal });
            if(!res.ok) throw new Error(await res.text());
            const data = await res.json();
            tempData.push(data);
        }
        currentClimateData = tempData;
        updateMesesTable();
    } catch(e) {
        if (e.name === 'AbortError') {
            console.log("Petición climática cancelada por un nuevo clic.");
            return; // Salimos sin mostrar error porque fue cancelado a propósito
        }
        console.error("Error clima:", e);
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:red">Error al cargar datos climáticos</td></tr>';
    }
}

function updateMesesTable() {
    const tbody = document.getElementById('mes-tbody');
    tbody.innerHTML = currentClimateData.map(m => `
        <tr>
            <td>${m.nombre_mes}</td>
            <td class="num">${(m.evaporacion_mm/30).toFixed(2)}</td>
            <td class="num">${(m.precipitacion_mm/30).toFixed(2)}</td>
            <td class="num">${m.irradiacion_hsp.toFixed(2)}</td>
        </tr>
    `).join('');
}

async function calcularAsync() {
    if(!marker) { alert("Selecciona un punto en el mapa."); return; }

    const lat = marker.getLatLng().lat;
    const lng = marker.getLatLng().lng;
    const area_ha = document.getElementById('p-area').value;
    const kc = document.getElementById('p-kc').value;
    const tipo_riego = document.getElementById('p-riego').value;

    const btn = document.querySelector('button[onclick="calcularAsync()"]');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="material-icons" style="font-size:16px; animation: spin 1s linear infinite">sync</span> Calculando...';

    try {
        const res = await AUTH.fetch(`/api/calculos/dimensionar?lat=${lat}&lng=${lng}&area_ha=${area_ha}&kc=${kc}&tipo_riego=${tipo_riego}`);
        if(!res.ok) { 
            const err = await res.json(); 
            throw new Error(err.error || "Error en simulación"); 
        }
        const data = await res.json();
        ultimaSimulacion = data.simulacion;
        renderResultados(data.simulacion);
    } catch(e) { 
        alert("Error: " + e.message); 
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

function renderResultados(sim) {
    const ing = sim.ingenieria; const sel = sim.seleccion; const agr = sim.agronomia;
    document.getElementById('kpi-ph').textContent  = Math.round(ing.potencia_hidraulica_w);
    document.getElementById('kpi-pfv').textContent = ing.potencia_fv_kwp.toFixed(2);
    document.getElementById('kpi-q').textContent   = ing.demanda_max_m3_dia.toFixed(1);

    const tbody = document.getElementById('result-tbody');
    tbody.innerHTML = agr.desglose_mensual.map(r => `
        <tr>
            <td>${r.nombre_mes || r.mes}</td>
            <td class="num">${r.et0_mm.toFixed(2)}</td>
            <td class="num">${r.demanda_m3.toFixed(1)}</td>
            <td class="num">${Math.round(r.potencia_hidraulica_w)}</td>
            <td class="num">${r.potencia_fv_kwp.toFixed(3)}</td>
            <td class="num ${r.balance_kwh>=0?'ok':'warn'}">${r.balance_kwh>=0?'+':''}${r.balance_kwh.toFixed(1)}</td>
        </tr>
    `).join('');

    const resDiv = document.getElementById('selector-result');
    resDiv.innerHTML = '';
    
    function renderComp(titulo, comp, specs, extra='', cantidad=1) {
        if(!comp) return `<div class="comp-card"><h4>${titulo}</h4><p style="color:#c62828;font-size:12px">⚠ No disponible</p></div>`;
        const price = comp.precio_mxn || 0;
        const marca = comp.marca || 'Genérica';
        const modelo = comp.modelo || 'Estándar';
        return `
            <div class="comp-card">
                <div style="display:flex;justify-content:space-between; align-items: flex-start">
                    <div>
                        <h4 style="margin:0">${titulo}</h4>
                        <span class="clave">${marca} — ${modelo}</span>
                    </div>
                    <div class="price">$${(price*cantidad).toLocaleString('es-MX', {minimumFractionDigits:2})}</div>
                </div>
                <div style="margin:12px 0; font-size:12px; background:#f8fafc; padding:10px; border-radius:8px; color:#475569; line-height: 1.5">
                    ${specs}
                </div>
                ${extra}
            </div>`;
    }

    const alim = sel.bomba?.alimentacion || 'N/A';
    const motor = sel.bomba?.tipo_motor || 'N/A';
    resDiv.innerHTML += renderComp('Bomba de agua', sel.bomba, `<b>Alimentación:</b> ${alim}<br><b>Motor:</b> ${motor}`);
    
    const tipoCtrl = sel.controlador?.tipo || 'N/A';
    const voltSalida = sel.controlador?.voltaje_salida_v != null ? `${sel.controlador.voltaje_salida_v}V` : 'N/A';
    resDiv.innerHTML += renderComp('Controlador', sel.controlador, `<b>Tipo:</b> ${tipoCtrl}<br><b>Salida:</b> ${voltSalida}`);
    
    const panelsExtra = `
        <div style="font-size:12px; color:var(--primary); font-weight:700; background: #eef2ff; padding: 8px; border-radius: 6px; display: inline-block">
            Configuración: ${sel.num_paneles || 0} paneles en serie/paralelo
        </div>
    `;
    const potPanel = sel.panel?.potencia_w ? `${sel.panel.potencia_w}W` : 'N/A';
    const efPanel = sel.panel?.eficiencia_pct ? `${sel.panel.eficiencia_pct}%` : 'N/A';
    resDiv.innerHTML += renderComp('Panel Solar', sel.panel, `<b>Potencia:</b> ${potPanel}<br><b>Eficiencia:</b> ${efPanel}`, panelsExtra, sel.num_paneles);

    resDiv.innerHTML += `
        <div style="background: linear-gradient(135deg, #e8f5e9 0%, #c8e6c9 100%); border-radius:16px; padding:24px; text-align:center; margin-top:15px; box-shadow: 0 10px 20px rgba(0,0,0,0.05)">
            <div style="font-size:12px; color:#2e7d32; text-transform:uppercase; font-weight:800; letter-spacing:1px">Inversión Total Estimada</div>
            <div style="font-size:32px; font-weight:900; color:#1b5e20; margin:8px 0">$${sel.costo_total_mxn.toLocaleString('es-MX', {minimumFractionDigits:2})} <span style="font-size:14px">MXN</span></div>
            <div style="font-size:11px; color:#388e3c; opacity: 0.8">Precios sujetos a cambios según distribuidor.</div>
        </div>`;
    
    const reportBtn = document.getElementById('btn-reporte');
    reportBtn.style.display = 'flex';
}

function generarReporte() {
    if(!ultimaSimulacion) return;
    const sim = ultimaSimulacion;
    const ventana = window.open('', '_blank');
    const html = `
        <html>
        <head>
            <title>Reporte Técnico SIMDES - ${sim.agronomia.municipio || 'Yucatán'}</title>
            <style>
                body { font-family: 'Outfit', sans-serif; color: #333; padding: 40px; line-height: 1.6; }
                h1 { color: #1a237e; border-bottom: 2px solid #1a237e; padding-bottom: 10px; }
                h2 { color: #3949ab; margin-top: 30px; }
                table { width: 100%; border-collapse: collapse; margin: 20px 0; }
                th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
                th { background: #f5f5f5; font-weight: bold; }
                .footer { margin-top: 50px; font-size: 10px; color: #777; border-top: 1px solid #eee; padding-top: 20px; }
                .price-box { background: #f1f8e9; padding: 20px; border-radius: 10px; font-size: 20px; font-weight: bold; color: #2e7d32; text-align: center; }
            </style>
        </head>
        <body>
            <h1>Expediente Técnico SIMDES</h1>
            <p><strong>Ubicación:</strong> ${sim.agronomia.municipio || 'Yucatán'} (${sim.ingenieria.lat}, ${sim.ingenieria.lng})</p>
            <p><strong>Área del Proyecto:</strong> ${sim.agronomia.area_ha} ha | <strong>Kc Cultivo:</strong> ${sim.agronomia.kc}</p>
            
            <h2>1. Resultados de Ingeniería</h2>
            <table>
                <tr><th>Parámetro</th><th>Valor Calculado</th></tr>
                <tr><td>Potencia Hidráulica Requerida</td><td>${sim.ingenieria.potencia_hidraulica_w.toFixed(0)} W</td></tr>
                <tr><td>Potencia Solar Pico (kWp)</td><td>${sim.ingenieria.potencia_fv_kwp.toFixed(2)} kWp</td></tr>
                <tr><td>Demanda Hídrica Máxima</td><td>${sim.ingenieria.demanda_max_m3_dia.toFixed(2)} m³/día</td></tr>
                <tr><td>Carga Dinámica Total (CDT)</td><td>${sim.hidraulica.cdt_calculada_m.toFixed(1)} m</td></tr>
            </table>
            
            <h2>2. Equipamiento Seleccionado</h2>
            <ul>
                <li><strong>Sistema de Bombeo:</strong> ${sim.seleccion.bomba.marca} ${sim.seleccion.bomba.modelo}</li>
                <li><strong>Controlador de Carga:</strong> ${sim.seleccion.controlador.marca} ${sim.seleccion.controlador.modelo}</li>
                <li><strong>Arreglo Fotovoltaico:</strong> ${sim.seleccion.num_paneles} x ${sim.seleccion.panel.potencia_w}W (${sim.seleccion.panel.marca})</li>
            </ul>
            
            <div class="price-box">
                Inversión Estimada: $${sim.seleccion.costo_total_mxn.toLocaleString('es-MX')} MXN
            </div>
            
            <div class="footer">
                Documento generado automáticamente por el Motor de Inteligencia SIMDES. 
                Los cálculos están basados en interpolación geoespacial de datos climáticos históricos.
            </div>
            <script>window.print();<\/script>
        </body>
        </html>
    `;
    ventana.document.write(html);
    ventana.document.close();
}

window.onload = initMap;
