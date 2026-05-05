document.addEventListener('DOMContentLoaded', () => {
    const statusText = document.getElementById('api-status-text');
    const userStatus = document.getElementById('user-status');
    const dot = document.querySelector('.dot');
    
    // Check API Health
    fetch(`${CONFIG.API_URL}/api/health`)
        .then(r => r.json())
        .then(d => {
            statusText.innerHTML = `Backend API: <b>Activo</b> <span style="opacity:0.6; font-size:12px">(v${d.version || '1.0'})</span>`;
            dot.classList.add('online');
        })
        .catch(() => {
            statusText.innerHTML = `Backend API: <b style="color:#f44336">Sin conexión</b>`;
            dot.style.background = '#f44336';
            dot.style.boxShadow = '0 0 12px #f44336';
        });

    // Check Auth status
    if (typeof AUTH !== 'undefined' && AUTH.isAuthenticated()) {
        const user = AUTH.getUserInfo();
        if (user) {
            userStatus.innerHTML = `
                <div style="display:flex; align-items:center; gap:8px">
                    <span class="material-icons" style="font-size:18px">account_circle</span>
                    <span><b>${user.sub || user.username || 'Usuario'}</b></span>
                    <span style="background:var(--primary); color:white; padding:2px 8px; border-radius:10px; font-size:10px; font-weight:700">
                        ${(user.rol || 'USER').toUpperCase()}
                    </span>
                </div>
            `;
        } else {
            userStatus.innerHTML = `Sesión: <b>Activa</b>`;
        }
    } else {
        userStatus.innerHTML = `
            <a href="test_auth.html" style="color:var(--primary); text-decoration:none; display:flex; align-items:center; gap:5px">
                <span class="material-icons" style="font-size:18px">login</span>
                <b>Iniciar Sesión</b>
            </a>
        `;
    }
});
