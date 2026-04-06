import { T } from "../tokens/theme";

export const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap');

*,*::before,*::after { box-sizing:border-box; margin:0; padding:0; }
html,body,#root { width:100%; height:100%; overflow:hidden; }
::-webkit-scrollbar { width:3px; height:3px; }
::-webkit-scrollbar-thumb { background:#2d4a35; border-radius:3px; }
.j  { font-family:'Plus Jakarta Sans',sans-serif; }
.mono { font-family:'JetBrains Mono',monospace; }
.scroll { overflow-y:auto; }
.page-in { animation:pIn .2s ease; }
@keyframes pIn { from{opacity:0;transform:translateY(4px)} to{opacity:1;transform:translateY(0)} }

/* ── ION-TOOLBAR ── */
.ion-toolbar {
  background: ${T.surf};
  border-bottom: 1px solid ${T.border};
  padding: 0 14px;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  z-index: 30;
}
.ion-title {
  font-family:'Plus Jakarta Sans',sans-serif;
  font-size: 16px;
  font-weight: 700;
  color: ${T.text};
  letter-spacing: -0.2px;
}
.ion-back-btn {
  display:flex; align-items:center; gap:4px;
  background:none; border:none; color:${T.primary};
  cursor:pointer; font-size:14px; font-weight:600;
  font-family:'Plus Jakarta Sans',sans-serif; padding:6px 0;
}

/* ── ION-CARD ── */
.ion-card {
  background: ${T.surf2};
  border: 1px solid ${T.border};
  border-radius: 12px;
  overflow: hidden;
}
.ion-card-header {
  padding: 14px 16px 10px;
  border-bottom: 1px solid ${T.border};
}
.ion-card-content { padding: 14px 16px; }

/* ── ION-LIST / ION-ITEM ── */
.ion-list {
  background: ${T.surf2};
  border: 1px solid ${T.border};
  border-radius: 12px;
  overflow: hidden;
}
.ion-item {
  display: flex;
  align-items: center;
  padding: 13px 16px;
  border-bottom: 1px solid ${T.border};
  gap: 12px;
  cursor: pointer;
  transition: background .15s;
  background: transparent;
  border-top: none; border-left: none; border-right: none;
  width: 100%; text-align: left;
  font-family:'Plus Jakarta Sans',sans-serif;
}
.ion-item:last-child { border-bottom: none; }
.ion-item:hover { background: rgba(255,255,255,0.03); }
.ion-item-inner { flex:1; min-width:0; }
.ion-label { font-size:14px; font-weight:500; color:${T.text}; }
.ion-note { font-size:12px; color:${T.muted}; margin-top:2px; }

/* ── ION-SEGMENT ── */
.ion-segment {
  display:flex; background:rgba(0,0,0,.35); border-radius:10px; padding:3px;
  border:1px solid ${T.border};
}
.ion-seg-btn {
  flex:1; padding:7px 12px; border:none; background:transparent;
  color:${T.muted}; font-size:12px; font-weight:700; cursor:pointer;
  border-radius:8px; transition:all .18s;
  font-family:'Plus Jakarta Sans',sans-serif;
  text-transform:uppercase; letter-spacing:.6px; white-space:nowrap;
}
.ion-seg-btn.on { background:${T.primary}; color:#fff; }

/* ── ION-BADGE ── */
.ion-badge {
  display:inline-flex; align-items:center; padding:2px 8px; border-radius:20px;
  font-size:10px; font-weight:700; letter-spacing:.4px; text-transform:uppercase;
  font-family:'Plus Jakarta Sans',sans-serif;
}
.badge-primary   { background:rgba(0,77,110,.25); color:#5ec8f2; border:1px solid rgba(0,77,110,.4); }
.badge-success   { background:rgba(45,211,111,.15); color:#4cda7e; border:1px solid rgba(45,211,111,.3); }
.badge-warning   { background:rgba(255,196,9,.15); color:#ffd03d; border:1px solid rgba(255,196,9,.3); }
.badge-danger    { background:rgba(235,68,90,.15); color:#f07080; border:1px solid rgba(235,68,90,.3); }
.badge-secondary { background:rgba(93,99,24,.25); color:#b8c240; border:1px solid rgba(93,99,24,.4); }
.badge-medium    { background:rgba(146,148,156,.15); color:#a8aab4; border:1px solid rgba(146,148,156,.3); }

/* ── ION-FAB ── */
.ion-fab {
  width:52px; height:52px; border-radius:50%;
  background:linear-gradient(145deg,${T.primary},${T.primaryLight});
  border:none; color:#fff; cursor:pointer; display:flex; align-items:center;
  justify-content:center; box-shadow:0 4px 18px rgba(0,77,110,.5);
  transition:all .2s; flex-shrink:0;
}
.ion-fab:hover { transform:scale(1.07); box-shadow:0 6px 24px rgba(0,77,110,.6); }
.ion-fab-sm { width:40px; height:40px; }

/* ── ANT-DESIGN INPUTS ── */
.ant-form-item { margin-bottom:0; }
.ant-label {
  display:block; font-size:12px; font-weight:600; color:${T.muted};
  margin-bottom:5px; font-family:'Plus Jakarta Sans',sans-serif;
  text-transform:uppercase; letter-spacing:.5px;
}
.ant-input-wrap { position:relative; }
.ant-input-prefix { position:absolute; left:11px; top:50%; transform:translateY(-50%); color:${T.muted}; display:flex; pointer-events:none; }
.ant-input-suffix { position:absolute; right:11px; top:50%; transform:translateY(-50%); color:${T.muted}; display:flex; background:none; border:none; cursor:pointer; padding:0; }
.ant-input {
  width:100%; background:rgba(0,0,0,.28); border:1px solid ${T.border2};
  border-radius:8px; padding:10px 14px 10px 36px;
  color:${T.text}; font-size:13px; font-family:'Plus Jakarta Sans',sans-serif;
  outline:none; transition:border-color .18s, box-shadow .18s;
}
.ant-input:focus { border-color:${T.primary}; box-shadow:0 0 0 2px rgba(0,77,110,.22); }
.ant-input::placeholder { color:rgba(255,255,255,.2); }
.ant-input-bare { padding-left:14px; }
.ant-select {
  width:100%; background:rgba(0,0,0,.28); border:1px solid ${T.border2};
  border-radius:8px; padding:10px 14px; color:${T.text}; font-size:13px;
  font-family:'Plus Jakarta Sans',sans-serif; appearance:none; cursor:pointer; outline:none;
}
.ant-select:focus { border-color:${T.primary}; }
option { background:${T.surf2}; }
.ant-textarea {
  width:100%; background:rgba(0,0,0,.28); border:1px solid ${T.border2};
  border-radius:8px; padding:10px 14px; color:${T.text}; font-size:13px;
  font-family:'Plus Jakarta Sans',sans-serif; resize:none; outline:none;
}
.ant-textarea:focus { border-color:${T.primary}; box-shadow:0 0 0 2px rgba(0,77,110,.2); }
.ant-textarea::placeholder { color:rgba(255,255,255,.2); }

/* ── ANT STATISTIC ── */
.ant-statistic { display:flex; flex-direction:column; gap:2px; }
.ant-stat-value { font-family:'JetBrains Mono',monospace; font-size:24px; font-weight:500; color:${T.text}; }
.ant-stat-label { font-size:11px; font-weight:600; color:${T.muted}; text-transform:uppercase; letter-spacing:.5px; font-family:'Plus Jakarta Sans',sans-serif; }

/* ── ANT TABLE ── */
.ant-table { width:100%; border-collapse:collapse; font-family:'Plus Jakarta Sans',sans-serif; }
.ant-table thead th {
  background:${T.bg2}; color:${T.muted}; font-size:10px; font-weight:700;
  text-transform:uppercase; letter-spacing:.6px; padding:10px 14px;
  text-align:left; border-bottom:1px solid ${T.border}; white-space:nowrap;
}
.ant-table tbody td { padding:12px 14px; color:${T.text}; border-bottom:1px solid ${T.border}; font-size:13px; }
.ant-table tbody tr:last-child td { border-bottom:none; }
.ant-table tbody tr:hover td { background:rgba(255,255,255,.02); }

/* ── ANT DIVIDER ── */
.ant-divider { height:1px; background:${T.border}; margin:12px 0; }

/* ── ANT STEPS ── */
.ant-steps { display:flex; align-items:flex-start; gap:0; }
.ant-step { flex:1; display:flex; flex-direction:column; align-items:center; position:relative; }
.ant-step-icon {
  width:28px; height:28px; border-radius:50%; display:flex; align-items:center;
  justify-content:center; font-size:11px; font-weight:700; z-index:1; position:relative;
  font-family:'Plus Jakarta Sans',sans-serif;
}
.ant-step-icon.done { background:${T.primary}; color:#fff; }
.ant-step-icon.active { background:${T.secondary}; color:#fff; box-shadow:0 0 0 3px rgba(93,99,24,.3); }
.ant-step-icon.wait { background:rgba(255,255,255,.08); color:${T.muted}; }
.ant-step-line { position:absolute; top:14px; left:50%; right:-50%; height:1px; background:${T.border}; z-index:0; }
.ant-step-line.done { background:${T.primary}; }
.ant-step-title { font-size:10px; font-weight:600; margin-top:5px; color:${T.muted}; text-align:center; font-family:'Plus Jakarta Sans',sans-serif; text-transform:uppercase; letter-spacing:.4px; }
.ant-step-title.active { color:${T.text}; }

/* ── BUTTONS ── */
.btn-primary {
  display:inline-flex; align-items:center; gap:7px; justify-content:center;
  background:linear-gradient(145deg,${T.primary},${T.primaryLight});
  color:#fff; border:none; border-radius:8px; padding:10px 18px;
  font-size:13px; font-weight:700; cursor:pointer; transition:all .18s;
  font-family:'Plus Jakarta Sans',sans-serif; white-space:nowrap;
}
.btn-primary:hover { filter:brightness(1.12); box-shadow:0 4px 18px rgba(0,77,110,.4); }
.btn-secondary {
  display:inline-flex; align-items:center; gap:7px; justify-content:center;
  background:linear-gradient(145deg,${T.secondary},${T.secondaryL});
  color:#fff; border:none; border-radius:8px; padding:10px 18px;
  font-size:13px; font-weight:700; cursor:pointer; transition:all .18s;
  font-family:'Plus Jakarta Sans',sans-serif; white-space:nowrap;
}
.btn-secondary:hover { filter:brightness(1.12); box-shadow:0 4px 18px rgba(93,99,24,.4); }
.btn-ghost {
  display:inline-flex; align-items:center; gap:7px; justify-content:center;
  background:transparent; color:${T.textSub}; border:1px solid ${T.border2};
  border-radius:8px; padding:9px 16px; font-size:13px; font-weight:600;
  cursor:pointer; transition:all .18s; font-family:'Plus Jakarta Sans',sans-serif; white-space:nowrap;
}
.btn-ghost:hover { background:rgba(255,255,255,.06); color:${T.text}; }
.btn-danger-ghost {
  display:inline-flex; align-items:center; gap:7px; justify-content:center;
  background:transparent; color:${T.danger}; border:1px solid rgba(235,68,90,.25);
  border-radius:8px; padding:9px 16px; font-size:13px; font-weight:600;
  cursor:pointer; transition:all .18s; font-family:'Plus Jakarta Sans',sans-serif;
}
.btn-icon {
  display:flex; align-items:center; justify-content:center;
  background:rgba(255,255,255,.06); border:1px solid ${T.border};
  border-radius:8px; color:${T.muted}; cursor:pointer; transition:all .15s;
  padding:0; flex-shrink:0;
}
.btn-icon:hover { background:rgba(255,255,255,.1); color:${T.text}; }

/* ── TOGGLE ── */
.ion-toggle { position:relative; display:inline-block; width:44px; height:24px; flex-shrink:0; }
.ion-toggle input { opacity:0; width:0; height:0; }
.ion-toggle-slider { position:absolute; cursor:pointer; inset:0; background:#2d4a35; border-radius:24px; transition:.25s; }
.ion-toggle-slider:before { position:absolute; content:''; height:18px; width:18px; left:3px; bottom:3px; background:#fff; border-radius:50%; transition:.25s; box-shadow:0 1px 4px rgba(0,0,0,.3); }
input:checked + .ion-toggle-slider { background:${T.primary}; }
input:checked + .ion-toggle-slider:before { transform:translateX(20px); }

/* ── CHIP ── */
.chip { display:inline-flex; align-items:center; gap:5px; padding:5px 12px; border-radius:20px; font-size:11px; font-weight:600; cursor:pointer; transition:all .15s; font-family:'Plus Jakarta Sans',sans-serif; border:1px solid ${T.border2}; background:rgba(255,255,255,.05); color:${T.textSub}; }
.chip:hover { background:rgba(255,255,255,.09); color:${T.text}; }
.chip.on { background:${T.secondary}; color:#fff; border-color:${T.secondary}; }

/* ── DRAWER / MODAL ── */
.ion-overlay { position:fixed; inset:0; background:rgba(0,0,0,.65); z-index:80; backdrop-filter:blur(3px); animation:fadeIn .2s ease; }
@keyframes fadeIn { from{opacity:0} to{opacity:1} }
.ion-modal {
  position:fixed; bottom:0; left:0; right:0; max-height:92vh;
  background:${T.surf}; border-radius:20px 20px 0 0; z-index:90;
  display:flex; flex-direction:column;
  animation:slideUp .25s cubic-bezier(.32,1,.44,1);
  border-top:1px solid ${T.border2};
}
@keyframes slideUp { from{transform:translateY(100%)} to{transform:translateY(0)} }
.ion-modal-desktop {
  position:fixed; top:50%; left:50%; transform:translate(-50%,-50%);
  width:min(700px,96vw); max-height:88vh; border-radius:16px;
  background:${T.surf}; z-index:90; display:flex; flex-direction:column;
  animation:popIn .2s cubic-bezier(.32,1,.44,1);
  border:1px solid ${T.border2};
}
@keyframes popIn { from{opacity:0;transform:translate(-50%,-48%) scale(.96)} to{opacity:1;transform:translate(-50%,-50%) scale(1)} }
.ion-handle { width:36px; height:4px; background:rgba(255,255,255,.2); border-radius:2px; margin:10px auto 0; flex-shrink:0; }
.modal-header { padding:16px 20px 14px; border-bottom:1px solid ${T.border}; display:flex; align-items:center; justify-content:space-between; flex-shrink:0; }
.modal-body { flex:1; overflow-y:auto; padding:20px; }
.modal-footer { padding:14px 20px; border-top:1px solid ${T.border}; display:flex; gap:10px; justify-content:flex-end; flex-shrink:0; background:${T.surf}; }

/* ── SIDEBAR DRAWER ── */
.nav-drawer { position:fixed; left:0; top:0; bottom:0; width:230px; background:${T.surf}; border-right:1px solid ${T.border}; z-index:100; display:flex; flex-direction:column; transform:translateX(-100%); transition:transform .25s cubic-bezier(.4,0,.2,1); }
.nav-drawer.open { transform:translateX(0); }
.nav-item { display:flex; align-items:center; gap:10px; padding:10px 12px; border-radius:10px; color:${T.muted}; font-size:13px; font-weight:600; cursor:pointer; transition:all .15s; font-family:'Plus Jakarta Sans',sans-serif; border:none; background:transparent; width:100%; text-align:left; }
.nav-item:hover { background:rgba(255,255,255,.05); color:${T.text}; }
.nav-item.on { background:rgba(0,77,110,.2); color:#5ec8f2; }

/* ── BOTTOM TABS ── */
.tab-bar { background:${T.surf}; border-top:1px solid ${T.border}; display:flex; padding:6px 0 max(env(safe-area-inset-bottom,0px),6px); flex-shrink:0; }
.tab-btn { flex:1; background:none; border:none; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:3px; padding:5px 0; color:${T.muted}; font-family:'Plus Jakarta Sans',sans-serif; font-size:10px; font-weight:700; transition:color .15s; text-transform:uppercase; letter-spacing:.4px; }
.tab-btn.on { color:${T.primary}; }

/* ── MAP AREA DRAWING ── */
.draw-rect { position:absolute; border:2px dashed #5ec8f2; background:rgba(94,200,242,.08); border-radius:4px; pointer-events:none; }

/* ── ACTION SHEET ── */
.action-sheet {
  position:fixed; bottom:0; left:0; right:0; z-index:95;
  background:${T.surf2}; border-radius:16px 16px 0 0;
  border-top:1px solid ${T.border2}; padding:0 0 max(env(safe-area-inset-bottom,0px),16px);
  animation:slideUp .2s ease;
}
.action-title { padding:14px 18px 10px; font-size:12px; font-weight:700; color:${T.muted}; text-transform:uppercase; letter-spacing:.6px; font-family:'Plus Jakarta Sans',sans-serif; border-bottom:1px solid ${T.border}; }
.action-item { display:flex; align-items:center; gap:13px; padding:14px 18px; font-size:15px; font-weight:500; color:${T.text}; font-family:'Plus Jakarta Sans',sans-serif; cursor:pointer; transition:background .15s; border:none; background:transparent; width:100%; }
.action-item:hover { background:rgba(255,255,255,.04); }
.action-item.danger { color:${T.danger}; }

/* ── TOAST ── */
.toast { position:fixed; top:16px; left:50%; transform:translateX(-50%); background:${T.item}; border:1px solid ${T.border2}; border-radius:10px; padding:10px 18px; display:flex; align-items:center; gap:9px; z-index:200; font-family:'Plus Jakarta Sans',sans-serif; font-size:13px; font-weight:600; color:${T.text}; box-shadow:0 8px 32px rgba(0,0,0,.4); animation:toastIn .25s ease; white-space:nowrap; }
@keyframes toastIn { from{opacity:0;transform:translate(-50%,-10px)} to{opacity:1;transform:translate(-50%,0)} }

/* ── ANT FORM SECTION ── */
.form-section { background:${T.surf2}; border:1px solid ${T.border}; border-radius:12px; padding:16px; }
.form-section-title { display:flex; align-items:center; gap:9px; margin-bottom:14px; padding-bottom:12px; border-bottom:1px solid ${T.border}; }

/* MISC */
input[type=range] { accent-color:${T.secondary}; width:100%; height:4px; cursor:pointer; }
input[type=checkbox] { accent-color:${T.primary}; width:15px; height:15px; cursor:pointer; }
input[type=radio] { accent-color:${T.primary}; cursor:pointer; }
.prof-banner { background:linear-gradient(135deg,${T.primary} 0%,${T.secondary} 100%); }
`;
