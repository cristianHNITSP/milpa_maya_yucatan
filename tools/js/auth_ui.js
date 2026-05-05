const API = CONFIG.API_URL;

async function checkHealth() {
    const badge = document.getElementById('health-badge');
    try {
        const r = await fetch(`${API}/api/health`);
        const d = await r.json();
        badge.innerHTML = `<span class="material-icons" style="font-size:14px">circle</span> Estado: ${r.ok ? 'Activo' : 'Error'} — v${d.version || '1.0'}`;
        badge.className = r.ok ? '' : 'error';
    } catch(e) {
        badge.innerHTML = `<span class="material-icons" style="font-size:14px">error</span> API sin conexión`;
        badge.className = 'error';
    }
}

function showResult(id, data, ok) {
    const el = document.getElementById(id);
    el.style.display = 'block';
    el.className = `result ${ok ? 'ok' : 'err'}`;
    el.textContent = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
}

function renderUserInfo() {
    const user = AUTH.getUserInfo();
    const csrf = AUTH.getCSRFToken();
    const display = document.getElementById('jwt-display');
    
    if (!user) {
        display.innerHTML = '<p style="color:var(--text-light); text-align:center; padding:20px">Inicia sesión para ver la información de tu cuenta.</p>';
        return;
    }

    const rol = user.rol || 'sin_rol';
    const nivel = user.nivel ?? 0;
    const sub = user.username || user.sub;
    const tagClass = ['admin','investigador','consulta'].includes(rol) ? rol : 'sin_rol';

    display.innerHTML = `
        <div class="jwt-grid">
            <div class="jwt-part">
                <h3>Identidad</h3>
                <p><b>Usuario:</b> ${sub}</p>
                <p><b>Email:</b> ${user.email}</p>
            </div>
            <div class="jwt-part">
                <h3>Permisos y Rol</h3>
                <span class="tag ${tagClass}">${rol.toUpperCase()}</span>
                <p style="margin-top:10px"><b>Nivel de acceso:</b> ${nivel}%</p>
                <div class="nivel-bar"><div class="nivel-fill" style="width:${nivel}%"></div></div>
                <small style="color:var(--text-light); font-size:10px">
                    Consulta ≥10 · Investigador ≥50 · Admin ≥80
                </small>
            </div>
            <div class="jwt-part">
                <h3>Seguridad</h3>
                <div style="background:#eef2ff; padding:12px; border-radius:10px; border:1px solid #c7d2fe; font-size:12px">
                    <p><span class="material-icons" style="font-size:14px; vertical-align:middle; color:#3949ab">shield</span> HttpOnly: <b>Activo</b></p>
                    <p style="margin-top:5px"><span class="material-icons" style="font-size:14px; vertical-align:middle; color:${csrf?'#2e7d32':'#c62828'}">security</span> CSRF: <b>${csrf ? 'Protegido ✓' : 'Inactivo ✗'}</b></p>
                </div>
            </div>
        </div>
    `;
}

async function doLogin() {
    const body = {
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-pass').value,
    };
    try {
        const r = await AUTH.fetch('/api/auth/login', {
            method:'POST', body: JSON.stringify(body),
        });
        const d = await r.json();
        showResult('login-result', d, r.ok);
        if (r.ok) {
            AUTH.setUserInfo(d.user, d.csrf_access_token, d.csrf_refresh_token);
            renderUserInfo();
        }
    } catch(e) { showResult('login-result', e.message, false); }
}

async function doRegister() {
    const body = {
        email: document.getElementById('reg-email').value,
        username: document.getElementById('reg-user').value,
        password: document.getElementById('reg-pass').value,
    };
    try {
        const r = await AUTH.fetch('/api/auth/register', {
            method:'POST', body: JSON.stringify(body),
        });
        const d = await r.json();
        showResult('reg-result', d, r.ok);
        if (r.ok) {
            AUTH.setUserInfo(d.user, d.csrf_access_token, d.csrf_refresh_token);
            renderUserInfo();
        }
    } catch(e) { showResult('reg-result', e.message, false); }
}

async function doMe() {
    try {
        const r = await AUTH.fetch('/api/auth/me');
        const d = await r.json();
        if (r.ok) AUTH.setUserInfo(d.user);
        showResult('me-result', d, r.ok);
    } catch(e) { showResult('me-result', e.message, false); }
}

async function doRefresh() {
    try {
        const success = await AUTH.refreshSession();
        if (success) {
            showResult('me-result', 'Token renovado con éxito', true);
            renderUserInfo();
        } else {
            showResult('me-result', 'Error al renovar token. Probablemente necesites iniciar sesión.', false);
        }
    } catch(e) { showResult('me-result', e.message, false); }
}

async function clearToken() {
    await AUTH.clearSession();
    renderUserInfo();
    showResult('me-result', 'Sesión cerrada localmente.', true);
}

async function testEndpoint(path) {
    const el = document.getElementById('rbac-result');
    el.style.display = 'block';
    el.className = 'result';
    el.textContent = 'Solicitando acceso…';
    try {
        const r = await AUTH.fetch(path);
        const d = await r.json();
        showResult('rbac-result', { 'Status': r.status, 'Data': d }, r.ok);
    } catch(e) { showResult('rbac-result', e.message, false); }
}

// Inicialización
document.addEventListener('DOMContentLoaded', () => {
    checkHealth();
    if (AUTH.getCSRFToken()) {
        doMe().then(() => renderUserInfo());
    } else {
        renderUserInfo();
    }

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('msg') === 'session_expired') {
        showResult('me-result', 'Tu sesión ha expirado por seguridad.', false);
    }
});
