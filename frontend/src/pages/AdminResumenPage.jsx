import { Fragment, useEffect, useMemo, useState } from 'react';
import {
    IonCard,
    IonCardContent,
    IonGrid,
    IonRow,
    IonCol,
    IonIcon,
    IonLabel,
    IonNote,
    IonText,
    IonList,
    IonListHeader,
    IonItem,
    IonProgressBar,
    IonBadge,
    IonButton,
    IonButtons,
    IonAlert,
    useIonActionSheet,
    IonToolbar,
    IonSegment,
    IonSegmentButton,
    useIonAlert,
    useIonToast,
} from '@ionic/react';
import {
    peopleOutline,
    leafOutline,
    documentTextOutline,
    flashOutline,
    cashOutline,
    sunnyOutline,
    waterOutline,
    hardwareChipOutline,
    gridOutline,
    buildOutline,
    locationOutline,
    timeOutline,
    ellipsisHorizontal,
    ellipsisVertical,
    personAddOutline,
    statsChartOutline,
    cubeOutline,
    addOutline,
    trashOutline,
    refreshOutline,
    eyeOutline,
    eyeOffOutline,
    storefrontOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import { SkeletonKpis, SkeletonList } from '../components/LoadingSkeletons';
import { useSimulatedLoad } from '../hooks/useSimulatedLoad';
import { apiFetch } from '../utils/apiCliente';
import { dashboard } from './data/dashboard.data';
import { ROLES, ROLES_ASIGNABLES } from './data/perfil.data';
import EditarUsuarioPanel from '../components/EditarUsuarioPanel';
import { RECURSOS_CATALOGO } from './data/catalogoCampos.data';
import CatalogoItemPanel from '../components/CatalogoItemPanel';
import EnlacesProducto from '../components/EnlacesProducto';
import {
    listarCatalogo,
    crearItemCatalogo,
    actualizarItemCatalogo,
    eliminarItemCatalogo,
    restaurarItemCatalogo,
    eliminarItemCatalogoPermanente,
} from '../utils/catalogoAdmin';

const ICONO_RECURSO_CATALOGO = { bombas: hardwareChipOutline, paneles: gridOutline, controladores: buildOutline };

const pesosMxn = (n) => `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;

// Precio de un producto del catálogo, pero COMPARADO: de cuántas tiendas
// sale, cuánto se ahorra con la más barata y si alguna trae descuento
// verificado. La lista enseñaba solo `precio_mxn` a secas, que no dice de
// dónde salió ese número ni si hay una opción mejor.
const ResumenPrecios = ({ item }) => {
    const precio = item.precio_referencia_mxn ?? item.precio_mxn;
    if (precio == null) {
        return <IonNote color="medium">Sin precio ni tiendas registradas</IonNote>;
    }
    const tiendas = item.tiendas_con_precio ?? 0;
    return (
        <div className="chain" style={{ marginTop: 2 }}>
            <span className="chain__seg">
                {tiendas > 1 && 'desde '}
                <span className="mono" style={{ fontWeight: 700 }}>{pesosMxn(precio)}</span>
            </span>
            {tiendas > 1 && (
                <span className="chain__seg">
                    <span className="mono">{tiendas}</span>&nbsp;tiendas
                </span>
            )}
            {item.ahorro_mxn != null && (
                <span className="chain__seg" style={{ color: 'var(--ion-color-success-shade)' }}>
                    ahorras&nbsp;<span className="mono">{pesosMxn(item.ahorro_mxn)}</span>
                </span>
            )}
            {/* El descuento SIEMPRE con su tienda: una oferta es de un
                comercio concreto, no del producto. Un "−31.5%" suelto
                colgado del renglón se leía como si el modelo entero
                estuviera rebajado en todos lados. */}
            {item.mejor_descuento_pct != null && (
                <span className="chain__seg">
                    <IonBadge color="danger">−{item.mejor_descuento_pct}%</IonBadge>
                    {item.mejor_descuento_tienda && (
                        <>&nbsp;en {item.mejor_descuento_tienda}</>
                    )}
                    {item.mejor_descuento_vence && (
                        <>&nbsp;· hasta {item.mejor_descuento_vence}</>
                    )}
                </span>
            )}
        </div>
    );
};

// El estilo del toolbar de segmentos vive en CSS, no aquí: cambia según el modo
// (iOS = tarjeta flotante con pill; Material = barra a ancho completo con
// subrayado). Ver index.css (común + html.ios) y theme/material.css (html.md),
// y §5.3 del sistema de diseño. La clase `.toolbar-segment` que usan esos
// selectores la añade Ionic sola a todo IonToolbar que contenga un IonSegment.

const { kpis, proyectosPorEstado, porCultivo, porMunicipio, catalogo, auditoria } = dashboard;
const totalProyectos = proyectosPorEstado.reduce((s, e) => s + e.cantidad, 0);
const maxCultivo = Math.max(...porCultivo.map((c) => c.parcelas));
const maxMunicipio = Math.max(...porMunicipio.map((m) => m.parcelas));

// Mismo tono que ya usa Mi Perfil para cada rol (perfil.data.js::ROLES) — no
// se inventa una paleta aparte para esta lista.
const rolColor = Object.fromEntries(
    Object.entries(ROLES).map(([clave, { tono }]) => [clave, tono]),
);


// Tamaños tipográficos en rem: el ajuste "Tamaño de texto" de Accesibilidad
// reescala el font-size de la raíz, y un px fijo se lo salta (§12 del sistema
// de diseño). Los paddings SÍ siguen en px a propósito: alinean la card con el
// margen de 16px de las listas inset y no deben moverse con la escala.
const kpiValue = { fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.1, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' };
const kpiLabel = { fontSize: '0.75rem' };
// IonCol trae su propio padding responsivo (cambia por breakpoint vía
// --ion-grid-column-padding-*). Fijamos un valor en px inline, que gana por
// especificidad sobre esas variables y queda igual en cualquier dispositivo.
const kpiColStyle = { padding: 6, margin: 0, '--ion-grid-column-padding': '6px' };
// El borde de la card (grid padding 10px + col padding 6px = 16px) debe
// coincidir con el margen de 16px de las listas inset (ion-list[inset] en
// index.css), para que ambas cajas blancas queden alineadas al mismo borde.
// paddingTop/Bottom en 0: el vertical del grid también es responsivo por
// defecto (--ion-grid-padding-*) y no lo necesitamos aquí.
const kpiGridStyle = { paddingTop: 0, paddingBottom: 0, paddingLeft: 10, paddingRight: 10 };

const KpiCard = ({ icon, color, value, unit, label }) => (
    <IonCard className="ion-no-margin" style={{ height: '100%' }}>
        {/* ion-no-padding + padding fijo en px: el --padding-* por defecto de
            IonCardContent usa unidades relativas y escala con el breakpoint/
            tamaño de fuente, dando un padding inconsistente entre pantallas. */}
        <IonCardContent className="ion-no-padding" style={{ padding: 14 }}>
            <IonIcon icon={icon} color={color} style={{ fontSize: '1.25rem' }} aria-hidden="true" />
            <div style={{ marginTop: 6 }}>
                <IonText><span style={kpiValue}>{value}</span></IonText>{' '}
                {unit && <IonText color="medium">{unit}</IonText>}
            </div>
            <IonText color="medium"><p className="ion-no-margin" style={kpiLabel}>{label}</p></IonText>
        </IonCardContent>
    </IonCard>
);

const AdminResumenPage = () => {
    // La lista de usuarios es el estado autoritativo: los conteos se derivan de aquí.
    const [usuarios, setUsuarios] = useState([]);
    const [cargandoUsuarios, setCargandoUsuarios] = useState(true);
    const [errorAlta, setErrorAlta] = useState(null);
    // Usuario que se está editando (null = editor cerrado). Se guarda el objeto
    // entero, no solo el id: el formulario nace con sus valores actuales
    // dentro, que es lo que distingue editar de volver a capturar.
    const [editando, setEditando] = useState(null);
    const [presentAcciones] = useIonActionSheet();
    const { esInvitado, puedeAdministrar, perfil, rol } = useAuth();
    // Un técnico ve esta misma pantalla (puedeAdministrar incluye admin y
    // tecnico), pero con menos permiso dentro de ella: no puede crear ni
    // tocar cuentas de admin. Esto es solo la capa de UI — el backend
    // (auth/routes.py::crear_usuario_admin/togglear_activo_admin) es quien
    // de verdad lo exige; esto nomás evita que el técnico vea un botón que
    // el servidor le va a rechazar de todos modos.
    const esAdminReal = rol === 'admin';
    const [mostrarAlta, setMostrarAlta] = useState(false);
    const [segmento, setSegmento] = useState('operacion');
    const [cargando, handleRefresh] = useSimulatedLoad();
    const [presentAlert] = useIonAlert();
    const [presentToast] = useIonToast();

    // Usuarios eliminados (soft delete): vista propia, aparte de la lista
    // normal — nunca mezclada con Auditoría (eso es el log de acciones,
    // no el estado de una cuenta). Misma consulta que la lista normal,
    // solo invierte el filtro (?eliminados=1).
    const [verEliminadosUsuarios, setVerEliminadosUsuarios] = useState(false);
    const [usuariosElim, setUsuariosElim] = useState([]);
    const [cargandoUsuariosElim, setCargandoUsuariosElim] = useState(false);

    // Catálogo (bombas/paneles/controladores) — CRUD completo desde la app
    // Ionic (ni admin ni técnico tocan esto en Flask-Admin, ver
    // admin_panel.py). Un solo bloque de estado parametrizado por
    // `catalogoRecurso`, igual que utils/catalogoAdmin.js.
    const [catalogoRecurso, setCatalogoRecurso] = useState('bombas');
    const [catalogoItems, setCatalogoItems] = useState([]);
    const [cargandoCatalogo, setCargandoCatalogo] = useState(true);
    const [verEliminadosCatalogo, setVerEliminadosCatalogo] = useState(false);
    const [modalCatalogoAbierto, setModalCatalogoAbierto] = useState(false);
    const [itemCatalogoEditando, setItemCatalogoEditando] = useState(null);
    // Qué productos tienen desplegadas sus tiendas. Un Set y no un id solo:
    // comparar precios entre DOS productos exige poder ver los dos a la vez.
    const [enlacesAbiertos, setEnlacesAbiertos] = useState(() => new Set());
    const alternarEnlaces = (id) => setEnlacesAbiertos((prev) => {
        const siguiente = new Set(prev);
        if (siguiente.has(id)) siguiente.delete(id);
        else siguiente.add(id);
        return siguiente;
    });

    // Usuarios y auditoría: admin Y técnico entran (puedeAdministrar cubre
    // ambos) — lo que cambia es el permiso DENTRO de la pestaña, no si se
    // ve o no. Un técnico puede dar de alta/gestionar técnicos y
    // agricultores, pero nunca tocar cuentas de admin (ver esAdminReal).
    // Catálogo: mismo nivel que ya exige el backend (investigador_required
    // = admin y técnico), así que entra junto a Usuarios/Auditoría.
    const SEGMENTOS = useMemo(() => [
        { value: 'operacion', label: 'Operación', icon: statsChartOutline },
        ...(puedeAdministrar
            ? [
                { value: 'usuarios', label: 'Usuarios', icon: peopleOutline },
                { value: 'catalogo', label: 'Catálogo', icon: cubeOutline },
                { value: 'auditoria', label: 'Auditoría', icon: timeOutline },
            ]
            : []),
    ], [puedeAdministrar]);

    // No pone `cargandoUsuarios` en `true` aquí: el estado ya arranca en
    // `true` (useState de arriba) para la carga inicial. Recargas
    // posteriores (tras dar de alta) simplemente reemplazan la lista sin
    // volver a mostrar el esqueleto — evita el setState síncrono dentro del
    // efecto de montaje (react-hooks/set-state-in-effect).
    const cargarUsuarios = () => {
        apiFetch('/api/auth/admin/usuarios')
            .then(({ usuarios: lista }) => setUsuarios(lista))
            .catch(() => setUsuarios([]))
            .finally(() => setCargandoUsuarios(false));
    };

    useEffect(() => {
        if (puedeAdministrar) cargarUsuarios();
    }, [puedeAdministrar]);

    // Sin `setCargandoUsuariosElim(true)` en línea a propósito (mismo patrón
    // que MiResumenPage.jsx::cargarClima): un setState síncrono alcanzable
    // directo desde el cuerpo del efecto de abajo dispara
    // react-hooks/set-state-in-effect — se difiere un microtask con
    // `Promise.resolve().then(...)`.
    const cargarUsuariosElim = () =>
        Promise.resolve().then(() => setCargandoUsuariosElim(true))
            .then(() => apiFetch('/api/auth/admin/usuarios?eliminados=1'))
            .then(({ usuarios: lista }) => setUsuariosElim(lista))
            .catch(() => setUsuariosElim([]))
            .finally(() => setCargandoUsuariosElim(false));

    useEffect(() => {
        if (segmento === 'usuarios' && verEliminadosUsuarios) cargarUsuariosElim();
    }, [segmento, verEliminadosUsuarios]);

    // Baja (soft delete) de un usuario — distinto de `toggleActivo`: una
    // cuenta inactiva sigue en la lista normal (solo no puede iniciar
    // sesión), una eliminada desaparece de ahí y solo vive en "Eliminados".
    const eliminarUsuario = (u) =>
        presentAlert({
            header: 'Eliminar usuario',
            message: `${u.nombre} pasará a "Eliminados". Se puede restaurar después.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await apiFetch(`/api/auth/admin/usuarios/${u.id}`, { method: 'DELETE' });
                            setUsuarios((prev) => prev.filter((x) => x.id !== u.id));
                            presentToast({ message: 'Usuario eliminado.', duration: 2000, color: 'success' });
                        } catch (err) {
                            presentToast({ message: err.data?.error || 'No se pudo eliminar.', duration: 2600, color: 'danger' });
                        }
                    },
                },
            ],
        });

    const restaurarUsuario = async (u) => {
        try {
            await apiFetch(`/api/auth/admin/usuarios/${u.id}/restaurar`, { method: 'POST' });
            setUsuariosElim((prev) => prev.filter((x) => x.id !== u.id));
            cargarUsuarios();
            presentToast({ message: 'Usuario restaurado.', duration: 2000, color: 'success' });
        } catch (err) {
            presentToast({ message: err.data?.error || 'No se pudo restaurar.', duration: 2600, color: 'danger' });
        }
    };

    const eliminarUsuarioPermanente = (u) =>
        presentAlert({
            header: 'Eliminar permanentemente',
            message: `Esto borra a ${u.nombre} para siempre. No se puede deshacer.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await apiFetch(`/api/auth/admin/usuarios/${u.id}/permanente`, { method: 'DELETE' });
                            setUsuariosElim((prev) => prev.filter((x) => x.id !== u.id));
                            presentToast({ message: 'Usuario eliminado permanentemente.', duration: 2000, color: 'success' });
                        } catch (err) {
                            presentToast({ message: err.data?.error || 'No se pudo eliminar.', duration: 2600, color: 'danger' });
                        }
                    },
                },
            ],
        });

    // Catálogo: mismo ciclo (listar/crear/editar/eliminar/restaurar/
    // permanente) para los 3 recursos, parametrizado por `catalogoRecurso`
    // — ver utils/catalogoAdmin.js.
    // Mismo motivo que cargarUsuariosElim arriba: setState diferido para no
    // dispararse síncrono desde el cuerpo del efecto.
    const cargarCatalogo = () =>
        Promise.resolve().then(() => setCargandoCatalogo(true))
            .then(() => listarCatalogo(catalogoRecurso, { eliminados: verEliminadosCatalogo }))
            .then((lista) => setCatalogoItems(lista ?? []))
            .catch(() => setCatalogoItems([]))
            .finally(() => setCargandoCatalogo(false));

    useEffect(() => {
        if (segmento === 'catalogo') cargarCatalogo();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmento, catalogoRecurso, verEliminadosCatalogo]);

    const guardarItemCatalogo = async (datos) => {
        if (itemCatalogoEditando) {
            await actualizarItemCatalogo(catalogoRecurso, itemCatalogoEditando.id, datos);
        } else {
            await crearItemCatalogo(catalogoRecurso, datos);
        }
        cargarCatalogo();
        presentToast({ message: itemCatalogoEditando ? 'Guardado.' : 'Creado.', duration: 2000, color: 'success' });
    };

    const eliminarCatalogoItem = (item) =>
        presentAlert({
            header: 'Eliminar del catálogo',
            message: `${RECURSOS_CATALOGO[catalogoRecurso].tituloItem(item)} pasará a "Eliminados" y dejará de sugerirse en el dimensionador.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarItemCatalogo(catalogoRecurso, item.id);
                            setCatalogoItems((prev) => prev.filter((x) => x.id !== item.id));
                            presentToast({ message: 'Eliminado.', duration: 2000, color: 'success' });
                        } catch (err) {
                            presentToast({ message: err.data?.error || 'No se pudo eliminar.', duration: 2600, color: 'danger' });
                        }
                    },
                },
            ],
        });

    const restaurarCatalogoItem = async (item) => {
        try {
            await restaurarItemCatalogo(catalogoRecurso, item.id);
            setCatalogoItems((prev) => prev.filter((x) => x.id !== item.id));
            presentToast({ message: 'Restaurado.', duration: 2000, color: 'success' });
        } catch (err) {
            presentToast({ message: err.data?.error || 'No se pudo restaurar.', duration: 2600, color: 'danger' });
        }
    };

    const eliminarCatalogoItemPermanente = (item) =>
        presentAlert({
            header: 'Eliminar permanentemente',
            message: `Esto borra "${RECURSOS_CATALOGO[catalogoRecurso].tituloItem(item)}" para siempre. No se puede deshacer.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarItemCatalogoPermanente(catalogoRecurso, item.id);
                            setCatalogoItems((prev) => prev.filter((x) => x.id !== item.id));
                            presentToast({ message: 'Eliminado permanentemente.', duration: 2000, color: 'success' });
                        } catch (err) {
                            presentToast({ message: err.data?.error || 'No se pudo eliminar.', duration: 2600, color: 'danger' });
                        }
                    },
                },
            ],
        });

    const activos = useMemo(() => usuarios.filter((u) => u.activo).length, [usuarios]);
    const inactivos = usuarios.length - activos;
    const totalUsuarios = usuarios.length;

    /**
     * Menú de acciones de una fila. Es el único punto de entrada de la fila:
     * antes había un lápiz para editar y un interruptor que daba de alta o baja
     * al primer toque, sin preguntar.
     *
     * Aquí las acciones se NOMBRAN, y la que apaga una cuenta es `destructive`
     * con su propia confirmación — dejar sin acceso a alguien no es algo que
     * deba pasar por rozar un interruptor al hacer scroll.
     */
    const abrirAcciones = (u) => {
        const daDeBaja = u.activo;
        presentAcciones({
            header: u.nombre || u.email,
            subHeader: u.nombre ? u.email : undefined,
            buttons: [
                { text: 'Editar', handler: () => { setErrorAlta(null); setEditando(u); } },
                {
                    text: daDeBaja ? 'Dar de baja' : 'Reactivar',
                    role: daDeBaja ? 'destructive' : undefined,
                    handler: () => {
                        if (!daDeBaja) { toggleActivo(u.id); return; }
                        presentAlert({
                            header: '¿Dar de baja esta cuenta?',
                            message: `${u.nombre || u.email} dejará de poder entrar. `
                                + 'Puedes reactivarla después desde este mismo menú.',
                            buttons: [
                                { text: 'Cancelar', role: 'cancel' },
                                { text: 'Dar de baja', role: 'destructive', handler: () => toggleActivo(u.id) },
                            ],
                        });
                    },
                },
                { text: 'Cancelar', role: 'cancel' },
            ],
        });
    };

    // Alta o baja de un usuario (activar / desactivar). Revierte el estado
    // local si el servidor rechaza el cambio (p. ej. auto-desactivarse).
    const toggleActivo = (id) => {
        const usuario = usuarios.find((u) => u.id === id);
        if (!usuario) return;
        // Nadie se edita a sí mismo desde aquí, y un técnico no toca cuentas
        // de admin — el backend ya lo exige (400/403); esto solo evita la
        // llamada de antemano cuando ya sabemos que se va a rechazar.
        if (usuario.id === perfil?.id || (!esAdminReal && usuario.rol === 'admin')) return;
        const nuevoActivo = !usuario.activo;
        setUsuarios((prev) => prev.map((u) => (u.id === id ? { ...u, activo: nuevoActivo } : u)));
        apiFetch(`/api/auth/admin/usuarios/${id}/activo`, {
            method: 'PATCH',
            body: JSON.stringify({ activo: nuevoActivo }),
        }).catch(() => {
            setUsuarios((prev) => prev.map((u) => (u.id === id ? { ...u, activo: !nuevoActivo } : u)));
        });
    };

    // Alta de un usuario nuevo desde el prompt. El rol es texto libre en el
    // IonAlert (no soporta un select validado) — se normaliza contra los
    // roles reales antes de mandar, con el mismo fallback de antes si no
    // calza con ninguno.
    const altaUsuario = ({ nombre, apellidoPaterno, apellidoMaterno, email, password, rol }) => {
        const nombreLimpio = (nombre || '').trim();
        if (!nombreLimpio) return;
        const rolLimpio = ROLES_ASIGNABLES.includes((rol || '').trim().toLowerCase())
            ? rol.trim().toLowerCase()
            : 'agricultor';
        // Un técnico puede dar de alta técnicos/agricultores, pero nunca
        // otro admin — el backend lo exige igual (403), esto solo da el
        // mensaje al instante sin ir y volver al servidor.
        if (rolLimpio === 'admin' && !esAdminReal) {
            setErrorAlta('Solo un administrador puede dar de alta a otro administrador.');
            return;
        }
        setErrorAlta(null);
        apiFetch('/api/auth/admin/usuarios', {
            method: 'POST',
            body: JSON.stringify({
                nombre: nombreLimpio,
                apellido_paterno: (apellidoPaterno || '').trim() || null,
                apellido_materno: (apellidoMaterno || '').trim() || null,
                email: (email || '').trim().toLowerCase(),
                password: password || '',
                rol: rolLimpio,
            }),
        })
            .then(() => cargarUsuarios())
            .catch((err) => {
                setErrorAlta(err.status === 409
                    ? 'Ese correo ya tiene una cuenta.'
                    : (err.data?.detalle && Object.values(err.data.detalle)[0]?.[0]) || 'No se pudo dar de alta.');
            });
    };

    // Edición de un usuario existente (PATCH /api/auth/admin/usuarios/<id>).
    //
    // Se manda SOLO lo que cambió, no el formulario entero. Dos motivos: el
    // endpoint es un PATCH y así se comporta como tal, y sobre todo el correo
    // —que es identidad de acceso— no se toca si no se tocó, así que reenviarlo
    // igual no dispara la comprobación de duplicado ni queda registrado en
    // auditoría como si hubiera cambiado.
    const guardarUsuario = (u, datos) => {
        const nombreLimpio = (datos.nombre || '').trim();
        if (!nombreLimpio) return;

        const rolLimpio = ROLES_ASIGNABLES.includes((datos.rol || '').trim().toLowerCase())
            ? datos.rol.trim().toLowerCase()
            : u.rol;
        // Mismo aviso inmediato que en el alta: el backend lo rechaza igual
        // (403), pero decirlo aquí ahorra el viaje.
        if (rolLimpio === 'admin' && !esAdminReal) {
            setErrorAlta('Solo un administrador puede asignar el rol de administrador.');
            return;
        }

        const cambios = {};
        const siCambia = (clave, valor) => {
            const antes = u[clave] ?? '';
            if ((valor ?? '') !== antes) cambios[clave] = valor;
        };
        siCambia('nombre', nombreLimpio);
        siCambia('apellido_paterno', (datos.apellidoPaterno || '').trim() || null);
        siCambia('apellido_materno', (datos.apellidoMaterno || '').trim() || null);
        siCambia('email', (datos.email || '').trim().toLowerCase());
        siCambia('rol', rolLimpio);

        if (Object.keys(cambios).length === 0) { setEditando(null); return; }

        setErrorAlta(null);
        apiFetch(`/api/auth/admin/usuarios/${u.id}`, {
            method: 'PATCH',
            body: JSON.stringify(cambios),
        })
            .then(() => { setEditando(null); cargarUsuarios(); })
            .catch((err) => {
                setErrorAlta(
                    err.status === 409 ? 'Ese correo ya tiene una cuenta.'
                        : err.status === 403 ? (err.data?.error ?? 'No tienes permiso para ese cambio.')
                            : err.status === 400 ? (err.data?.error ?? 'Datos inválidos.')
                                : 'No se pudo guardar.',
                );
            });
    };

    // Guardia por ROL, no solo por cuenta. La pestaña ya está oculta para quien
    // no puede entrar (MainTabs), pero la ruta sigue existiendo: sin esto, un
    // enlace directo a /admin cargaría el panel entero.
    //
    // Nota para cuando haya backend: esto solo decide qué se PINTA. El filtro
    // real por rol lo tiene que imponer la API en cada endpoint — el cliente es
    // manipulable y no puede ser la única barrera.
    if (!puedeAdministrar) {
        return (
            <AppLayout title="Administración">
                <RequiereCuenta
                    titulo="Solo para personal"
                    mensaje={esInvitado
                        ? 'Este panel es para el equipo técnico y de administración de SIMDES.'
                        : 'Tu cuenta no tiene acceso a este panel. Pide a un administrador que te dé permiso.'}
                    // Con cuenta ya iniciada, volver al login no arregla nada:
                    // el problema es el permiso, no la sesión.
                    accion={esInvitado}
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Administración" onRefresh={handleRefresh} loading={cargando}>
            {/* KPIs de plataforma */}
            {cargando ? (
                <SkeletonKpis count={puedeAdministrar ? 9 : 7} size="4" />
            ) : (
                <IonGrid style={kpiGridStyle}>
                    <IonRow className="lq-stagger">
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={leafOutline} color="success" value={kpis.parcelas} label="Parcelas" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={documentTextOutline} color="primary" value={kpis.proyectos} label="Proyectos" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={flashOutline} color="warning" value={kpis.potenciaFvKwp} unit="kWp" label="Potencia prop." />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={cashOutline} color="success" value={`$${(kpis.inversionMxn / 1e6).toFixed(1)}M`} label="Inversión" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={documentTextOutline} color="medium" value={kpis.reportes} label="Reportes" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={sunnyOutline} color="warning" value={kpis.hspRegion} unit="HSP" label="Media región" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={waterOutline} color="primary" value={kpis.et0Region} unit="mm" label="ET0 región" />
                        </IonCol>
                        {puedeAdministrar && (
                            <>
                                <IonCol size="4" style={kpiColStyle}>
                                    <KpiCard icon={peopleOutline} color="primary" value={totalUsuarios} label="Usuarios" />
                                </IonCol>
                                <IonCol size="4" style={kpiColStyle}>
                                    <KpiCard icon={peopleOutline} color="success" value={activos} label="Activos" />
                                </IonCol>
                            </>
                        )}
                    </IonRow>
                </IonGrid>
            )}

            {/* Toolbar de segmentos: divide operación / usuarios / auditoría según el rol */}
            <IonToolbar>
                <IonSegment
                    value={segmento}
                    onIonChange={(e) => setSegmento(e.detail.value)}
                >
                    {SEGMENTOS.map((s) => (
                        <IonSegmentButton key={s.value} value={s.value}>
                            <IonIcon icon={s.icon} />
                            <IonLabel>{s.label}</IonLabel>
                        </IonSegmentButton>
                    ))}
                </IonSegment>
            </IonToolbar>

            {/* La barra de progreso de la pantalla NO vive aquí: va pegada a la
                barra de navegación (AppLayout loading={...} → AppHeader), que es
                donde la ponen iOS y Material. Colgada de este toolbar —que es de
                CONTENIDO, el de los segmentos— se leía como si estuviera
                cargando el segmento en vez de la pantalla. */}

            {/* Operación: proyectos, cultivos, municipios, catálogo (técnico + admin) */}
            {segmento === 'operacion' && (
                cargando ? (
                    <>
                        <SkeletonList title="Proyectos por estado" rows={proyectosPorEstado.length} />
                        <SkeletonList title="Parcelas por cultivo" rows={porCultivo.length} />
                        <SkeletonList title="Parcelas por municipio" rows={porMunicipio.length} />
                        <SkeletonList title="Catálogo de componentes" rows={3} />
                    </>
                ) : (
                    <>
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Proyectos por estado</IonLabel>
                            </IonListHeader>
                            {proyectosPorEstado.map((e, i) => (
                                <IonItem key={e.estado} lines={i === proyectosPorEstado.length - 1 ? 'none' : 'full'}>
                                    <IonLabel>
                                        <h3>{e.estado}</h3>
                                        <IonProgressBar value={e.cantidad / totalProyectos} color={e.color} style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end" color={e.color} style={{ fontSize: '1.125rem', fontWeight: 700 }}>
                                        {e.cantidad}
                                    </IonNote>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Parcelas por cultivo</IonLabel>
                            </IonListHeader>
                            {porCultivo.map((c, i) => (
                                <IonItem key={c.cultivo} lines={i === porCultivo.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={leafOutline} color="success" />
                                    <IonLabel>
                                        <h3>{c.cultivo}</h3>
                                        <IonProgressBar value={c.parcelas / maxCultivo} color="success" style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end">{c.parcelas}</IonNote>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Parcelas por municipio</IonLabel>
                            </IonListHeader>
                            {porMunicipio.map((m, i) => (
                                <IonItem key={m.municipio} lines={i === porMunicipio.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={locationOutline} color="primary" />
                                    <IonLabel>
                                        <h3>{m.municipio}</h3>
                                        <IonProgressBar value={m.parcelas / maxMunicipio} color="primary" style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end">{m.parcelas}</IonNote>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Catálogo de componentes</IonLabel>
                            </IonListHeader>
                            <IonItem>
                                <IonIcon slot="start" icon={hardwareChipOutline} color="medium" />
                                <IonLabel>Bombas</IonLabel>
                                <IonNote slot="end">{catalogo.bombas}</IonNote>
                            </IonItem>
                            <IonItem>
                                <IonIcon slot="start" icon={gridOutline} color="primary" />
                                <IonLabel>Paneles solares</IonLabel>
                                <IonNote slot="end">{catalogo.paneles}</IonNote>
                            </IonItem>
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={buildOutline} color="medium" />
                                <IonLabel>Controladores</IonLabel>
                                <IonNote slot="end">{catalogo.controladores}</IonNote>
                            </IonItem>
                        </IonList>
                    </>
                )
            )}

            {/* Usuarios: alta / baja (solo admin) */}
            {segmento === 'usuarios' && puedeAdministrar && verEliminadosUsuarios && (
                cargandoUsuariosElim ? (
                    <SkeletonList title="Usuarios eliminados" rows={2} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Usuarios eliminados</IonLabel>
                            <IonButtons slot="end">
                                <IonButton onClick={() => setVerEliminadosUsuarios(false)}>
                                    <IonIcon slot="start" icon={eyeOutline} />
                                    Ver activos
                                </IonButton>
                            </IonButtons>
                        </IonListHeader>
                        {usuariosElim.length === 0 && (
                            <IonItem lines="none">
                                <IonNote>No hay usuarios eliminados.</IonNote>
                            </IonItem>
                        )}
                        {usuariosElim.map((u, i) => (
                            <IonItem key={u.id} lines={i === usuariosElim.length - 1 ? 'none' : 'full'}>
                                <IonLabel>
                                    <h3 style={{ fontWeight: 600 }}>{u.nombre}</h3>
                                    <IonNote>{u.email}</IonNote>
                                </IonLabel>
                                <IonButtons slot="end">
                                    <IonButton onClick={() => restaurarUsuario(u)}>
                                        <IonIcon slot="start" icon={refreshOutline} />
                                        Restaurar
                                    </IonButton>
                                    <IonButton color="danger" onClick={() => eliminarUsuarioPermanente(u)}>
                                        <IonIcon slot="start" icon={trashOutline} />
                                        Eliminar
                                    </IonButton>
                                </IonButtons>
                            </IonItem>
                        ))}
                    </IonList>
                )
            )}

            {segmento === 'usuarios' && puedeAdministrar && !verEliminadosUsuarios && (
                cargandoUsuarios ? (
                    <SkeletonList title="Usuarios" rows={4} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Usuarios</IonLabel>
                            <IonButtons slot="end">
                                <IonButton onClick={() => setVerEliminadosUsuarios(true)}>
                                    <IonIcon slot="start" icon={eyeOffOutline} />
                                    Eliminados
                                </IonButton>
                                <IonButton onClick={() => setMostrarAlta(true)}>
                                    <IonIcon slot="start" icon={personAddOutline} />
                                    Dar de alta
                                </IonButton>
                            </IonButtons>
                        </IonListHeader>
                        {errorAlta && (
                            <IonItem lines="full">
                                <IonNote color="danger">{errorAlta}</IonNote>
                            </IonItem>
                        )}
                        <IonItem lines="full">
                            {/* Sin separadores decorativos (§3): cada dato es su
                                propio chip, con el número en mono. */}
                            <div className="chain">
                                <span className="chain__seg">
                                    <span className="mono">{activos}</span>&nbsp;activos
                                </span>
                                <span className="chain__seg">
                                    <span className="mono">{inactivos}</span>&nbsp;inactivos
                                </span>
                                <span className="chain__seg">
                                    <span className="mono">{totalUsuarios}</span>&nbsp;en total
                                </span>
                            </div>
                        </IonItem>
                        {usuarios.map((u, i) => {
                            const esUnoMismo = u.id === perfil?.id;
                            const fueraDeAlcance = !esAdminReal && u.rol === 'admin';
                            return (
                                <Fragment key={u.id}>
                                <IonItem
                                    lines={i === usuarios.length - 1 ? 'none' : 'full'}
                                    // Pulsar la fila abre la edición — salvo en
                                    // las dos que el servidor va a rechazar de
                                    // todos modos: tu propia cuenta (se cambia
                                    // en Mi Perfil) y, para un técnico, las de
                                    // admin. Sin `button` la fila ni siquiera
                                    // se ilumina, que es como se ve que ahí no
                                    // hay nada que tocar.
                                    button={!esUnoMismo && !fueraDeAlcance}
                                    detail={false}
                                    onClick={() => {
                                        if (esUnoMismo || fueraDeAlcance) return;
                                        setErrorAlta(null);
                                        setEditando(u);
                                    }}
                                >
                                    <IonLabel>
                                        <h3 style={{ fontWeight: 600 }}>
                                            {u.nombre}{esUnoMismo && <IonNote> (tú)</IonNote>}
                                        </h3>
                                        <IonNote>{u.email}</IonNote>
                                        <div style={{ marginTop: 4 }}>
                                            <IonBadge color={rolColor[u.rol] ?? 'medium'}>
                                                {ROLES[u.rol]?.label ?? u.rol}
                                            </IonBadge>{' '}
                                            <IonBadge color={u.activo ? 'success' : 'medium'}>
                                                {u.activo ? 'activo' : 'inactivo'}
                                            </IonBadge>
                                        </div>
                                    </IonLabel>
                                    {/* ── Un solo punto de entrada: los tres
                                        puntos ────────────────────────────────
                                        Antes la fila llevaba un lápiz Y un
                                        interruptor, los dos a la vista: dos
                                        controles distintos compitiendo en el
                                        mismo sitio, y el interruptor además
                                        ejecutaba un alta o baja de cuenta de un
                                        solo toque, sin preguntar.

                                        Con el menú, las acciones se NOMBRAN
                                        ("Editar", "Dar de baja") en vez de
                                        adivinarse por un glifo, caben las que
                                        vengan en el futuro sin ensanchar la
                                        fila, y la destructiva pide confirmación
                                        antes de correr. El glifo sigue la
                                        plataforma: horizontal en iOS, vertical
                                        en Material. */}
                                    {!esUnoMismo && !fueraDeAlcance && (
                                        <IonButton
                                            slot="end"
                                            fill="clear"
                                            className="sin-medallon"
                                            aria-label={`Acciones de ${u.nombre || u.email}`}
                                            onClick={(ev) => { ev.stopPropagation(); abrirAcciones(u); }}
                                        >
                                            <IonIcon
                                                slot="icon-only"
                                                ios={ellipsisHorizontal}
                                                md={ellipsisVertical}
                                                color="medium"
                                            />
                                        </IonButton>
                                    )}
                                    {!esUnoMismo && !fueraDeAlcance && (
                                        <IonButton
                                            slot="end"
                                            fill="clear"
                                            color="danger"
                                            onClick={(e) => { e.stopPropagation(); eliminarUsuario(u); }}
                                            aria-label={`Eliminar a ${u.nombre}`}
                                        >
                                            <IonIcon slot="icon-only" icon={trashOutline} />
                                        </IonButton>
                                    )}
                                </IonItem>
                                {/* El panel de edición vive DENTRO de la lista,
                                    justo bajo su fila: se despliega empujando lo
                                    de abajo en vez de tapar la pantalla. Ver
                                    components/EditarUsuarioPanel.jsx.

                                    `key` en el panel: al pasar de editar a una
                                    persona a otra, se REHACE y sus campos nacen
                                    con los valores de quien tocaste. */}
                                <EditarUsuarioPanel
                                    key={`panel-${u.id}-${editando?.id === u.id ? 'abierto' : 'cerrado'}`}
                                    usuario={editando?.id === u.id ? u : null}
                                    rolesAsignables={ROLES_ASIGNABLES}
                                    puedeAsignarAdmin={esAdminReal}
                                    error={errorAlta}
                                    onCerrar={() => { setEditando(null); setErrorAlta(null); }}
                                    onGuardar={(datos) => guardarUsuario(u, datos)}
                                />
                            </Fragment>
                            );
                        })}
                    </IonList>
                )
            )}

            {/* Catálogo: bombas / paneles / controladores, con su propia
                vista de "Eliminados" (soft delete) — admin y técnico. */}
            {segmento === 'catalogo' && puedeAdministrar && (
                <>
                    {/* ── Elegir recurso: píldoras, no un segundo segmento ────
                        Había un `IonSegment` DENTRO del segmento principal. Dos
                        barras de pestañas apiladas, con la misma forma y el
                        mismo subrayado, compiten entre sí: no se ve cuál manda
                        sobre cuál, y la de abajo parece que va a cambiar de
                        pantalla igual que la de arriba.

                        Son cosas distintas y ahora se ven distintas: arriba
                        NAVEGAS entre secciones; aquí FILTRAS qué parte del
                        catálogo estás mirando. Filtrar es lo que hacen las
                        píldoras —el mismo gesto que los chips que ya usa la app
                        para contar activos e inactivos—, así que reusa un
                        vocabulario que ya existe en vez de traer otro.

                        Y llevan el CONTEO: el número es la mitad de la
                        información cuando administras un catálogo, y antes
                        había que entrar en cada pestaña para saberlo. */}
                    <div className="filtro-pildoras" role="tablist" aria-label="Recurso del catálogo">
                        {Object.entries(RECURSOS_CATALOGO).map(([clave, { titulo }]) => (
                            <button
                                key={clave}
                                type="button"
                                role="tab"
                                aria-selected={catalogoRecurso === clave}
                                className={`pildora${catalogoRecurso === clave ? ' pildora--activa' : ''}`}
                                onClick={() => setCatalogoRecurso(clave)}
                            >
                                <IonIcon icon={ICONO_RECURSO_CATALOGO[clave]} aria-hidden="true" />
                                {titulo}
                                {catalogo?.[clave] != null && (
                                    <span className="pildora__cuenta mono">{catalogo[clave]}</span>
                                )}
                            </button>
                        ))}
                    </div>

                    {cargandoCatalogo ? (
                        <SkeletonList title={RECURSOS_CATALOGO[catalogoRecurso].titulo} rows={4} />
                    ) : (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>{RECURSOS_CATALOGO[catalogoRecurso].titulo}</IonLabel>
                                <IonButtons slot="end">
                                    <IonButton onClick={() => setVerEliminadosCatalogo((v) => !v)}>
                                        <IonIcon slot="start" icon={verEliminadosCatalogo ? eyeOutline : eyeOffOutline} />
                                        {verEliminadosCatalogo ? 'Ver activos' : 'Eliminados'}
                                    </IonButton>
                                    {!verEliminadosCatalogo && (
                                        <IonButton onClick={() => { setItemCatalogoEditando(null); setModalCatalogoAbierto(true); }}>
                                            <IonIcon slot="start" icon={addOutline} />
                                            Nuevo
                                        </IonButton>
                                    )}
                                </IonButtons>
                            </IonListHeader>
                            {catalogoItems.length === 0 && (
                                <IonItem lines="none">
                                    <IonNote>
                                        {verEliminadosCatalogo ? 'No hay eliminados.' : 'Sin registros todavía.'}
                                    </IonNote>
                                </IonItem>
                            )}
                            {catalogoItems.map((item, i) => (
                                <Fragment key={item.id}>
                                <IonItem
                                    lines={i === catalogoItems.length - 1 ? 'none' : 'full'}
                                    button={!verEliminadosCatalogo}
                                    detail={false}
                                    onClick={() => {
                                        if (verEliminadosCatalogo) return;
                                        setItemCatalogoEditando(item);
                                        setModalCatalogoAbierto(true);
                                    }}
                                >
                                    <IonLabel>
                                        <h3 style={{ fontWeight: 600 }}>
                                            {RECURSOS_CATALOGO[catalogoRecurso].tituloItem(item)}
                                        </h3>
                                        {/* Precio COMPARADO, no un número suelto: de
                                            cuántas tiendas sale, cuánto se ahorra
                                            eligiendo la más barata y si alguna trae
                                            descuento. Sin esto la tabla enseñaba un
                                            precio sin decir de dónde salía. */}
                                        <ResumenPrecios item={item} />
                                        {!item.activo && !verEliminadosCatalogo && (
                                            <div style={{ marginTop: 4 }}>
                                                <IonBadge color="medium">inactivo</IonBadge>
                                            </div>
                                        )}
                                    </IonLabel>
                                    {verEliminadosCatalogo ? (
                                        <IonButtons slot="end">
                                            <IonButton onClick={() => restaurarCatalogoItem(item)}>
                                                <IonIcon slot="start" icon={refreshOutline} />
                                                Restaurar
                                            </IonButton>
                                            <IonButton color="danger" onClick={() => eliminarCatalogoItemPermanente(item)}>
                                                <IonIcon slot="start" icon={trashOutline} />
                                                Eliminar
                                            </IonButton>
                                        </IonButtons>
                                    ) : (
                                        <>
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                onClick={(e) => { e.stopPropagation(); alternarEnlaces(item.id); }}
                                                aria-label={`Tiendas de ${RECURSOS_CATALOGO[catalogoRecurso].tituloItem(item)}`}
                                            >
                                                <IonIcon slot="start" icon={storefrontOutline} />
                                                {/* Con palabra y no solo el número:
                                                    un "1" suelto junto a un icono no
                                                    dice que ahí se agregan tiendas, y
                                                    se reportó no encontrar dónde
                                                    hacerlo. */}
                                                Tiendas ({item.enlaces?.length ?? 0})
                                            </IonButton>
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                color="danger"
                                                onClick={(e) => { e.stopPropagation(); eliminarCatalogoItem(item); }}
                                                aria-label="Eliminar"
                                            >
                                                <IonIcon slot="icon-only" icon={trashOutline} />
                                            </IonButton>
                                        </>
                                    )}
                                </IonItem>

                                {/* Tiendas donde comprarlo — se despliegan bajo
                                    su fila, sin tapar la lista (mismo criterio
                                    que el panel de edición de abajo).
                                    
                                    NO va envuelto en <IonItem>: ion-item
                                    maqueta su contenido con flex dentro de su
                                    shadow DOM y con una altura mínima propia,
                                    así que RECORTABA este bloque —lista de
                                    tiendas, formulario y todo— y parecía que
                                    los enlaces no existían. El panel de
                                    edición de abajo tampoco va envuelto, por
                                    lo mismo. */}
                                {!verEliminadosCatalogo && enlacesAbiertos.has(item.id) && (
                                    <div className="catalogo-enlaces-fila">
                                        <EnlacesProducto
                                            recurso={catalogoRecurso}
                                            producto={item}
                                            onCambio={cargarCatalogo}
                                        />
                                    </div>
                                )}

                                {/* Panel de EDICIÓN, bajo su propia fila. Ver
                                    components/CatalogoItemPanel.jsx: era un
                                    modal y tapaba el listado para editar una de
                                    sus filas. */}
                                <CatalogoItemPanel
                                    key={`cat-${catalogoRecurso}-${item.id}-${itemCatalogoEditando?.id === item.id ? 'abierto' : 'cerrado'}`}
                                    abierto={modalCatalogoAbierto && itemCatalogoEditando?.id === item.id}
                                    titulo={RECURSOS_CATALOGO[catalogoRecurso].titulo}
                                    campos={RECURSOS_CATALOGO[catalogoRecurso].campos}
                                    item={item}
                                    onGuardar={guardarItemCatalogo}
                                    onCerrar={() => { setModalCatalogoAbierto(false); setItemCatalogoEditando(null); }}
                                />
                            </Fragment>
                            ))}
                        </IonList>
                    )}

                    {/* Panel de ALTA. El de edición va dentro de la lista,
                        bajo la fila que se está editando (más arriba): un
                        formulario de edición tiene que abrirse donde está el
                        dato, no en una capa encima. El alta no tiene fila
                        propia todavía, así que se despliega al final del
                        listado, que es donde aparecerá el ítem nuevo. */}
                    <CatalogoItemPanel
                        key={`alta-${catalogoRecurso}-${modalCatalogoAbierto && !itemCatalogoEditando ? 'abierto' : 'cerrado'}`}
                        abierto={modalCatalogoAbierto && !itemCatalogoEditando}
                        titulo={RECURSOS_CATALOGO[catalogoRecurso].titulo}
                        campos={RECURSOS_CATALOGO[catalogoRecurso].campos}
                        item={null}
                        onGuardar={guardarItemCatalogo}
                        onCerrar={() => setModalCatalogoAbierto(false)}
                    />
                </>
            )}

            {/* Auditoría reciente (solo admin) */}
            {segmento === 'auditoria' && puedeAdministrar && (
                cargando ? (
                    <SkeletonList title="Auditoría reciente" rows={auditoria.length} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Auditoría reciente</IonLabel>
                        </IonListHeader>
                        {auditoria.map((a, i) => (
                            <IonItem key={`${a.fecha}-${i}`} lines={i === auditoria.length - 1 ? 'none' : 'full'}>
                                <IonIcon slot="start" icon={timeOutline} color="medium" />
                                <IonLabel>
                                    <h3>{a.accion}</h3>
                                    <IonNote>{a.usuario}</IonNote>
                                </IonLabel>
                                <IonNote slot="end">{a.fecha}</IonNote>
                            </IonItem>
                        ))}
                    </IonList>
                )
            )}

            <IonAlert
                isOpen={mostrarAlta}
                onDidDismiss={() => setMostrarAlta(false)}
                header="Dar de alta usuario"
                // Mismos topes que el backend (auth/schemas.py) — un IonAlert
                // no valida nada solo, así que sin `attributes.maxlength` no
                // había ningún límite hasta que el servidor lo rechazaba.
                inputs={[
                    { name: 'nombre', type: 'text', placeholder: 'Nombre', attributes: { maxlength: 150 } },
                    { name: 'apellidoPaterno', type: 'text', placeholder: 'Apellido paterno', attributes: { maxlength: 100 } },
                    { name: 'apellidoMaterno', type: 'text', placeholder: 'Apellido materno', attributes: { maxlength: 100 } },
                    { name: 'email', type: 'email', placeholder: 'Correo', attributes: { maxlength: 254 } },
                    { name: 'password', type: 'password', placeholder: 'Contraseña (mín. 8 caracteres)', attributes: { maxlength: 128 } },
                    { name: 'rol', type: 'text', placeholder: 'Rol: admin, tecnico o agricultor', attributes: { maxlength: 50 } },
                ]}
                buttons={[
                    { text: 'Cancelar', role: 'cancel' },
                    { text: 'Dar de alta', handler: (data) => altaUsuario(data) },
                ]}
            />
        </AppLayout>
    );
};

export default AdminResumenPage;
