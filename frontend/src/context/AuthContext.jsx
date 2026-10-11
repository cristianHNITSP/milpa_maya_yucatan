import { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Network } from '@capacitor/network';
import { detenerHub, hubConSesion } from '../utils/hubSocket';
import { apiFetch, alTerminarSesion, sesionRecuperada, reanudarInvitado } from '../utils/apiCliente';
import { avisoOk, avisoError, avisoInfo, presentarAviso } from '../utils/avisos';
import { cargarCatalogos } from '../utils/catalogos';
import { cargarPrimerosPasos } from '../utils/primerosPasos';
import { ROLES_ADMIN } from '../pages/data/perfil.data';

const AuthContext = createContext(null);

// Solo el modo INVITADO se persiste aquí. La sesión con cuenta ya no —con
// cookies HttpOnly la manda el servidor; el cliente solo pregunta "¿quién
// soy?" contra /api/auth/me al abrir (ver el efecto de más abajo). Guardar
// el invitado en claro sigue teniendo sentido: no pasa por el backend, así
// que no hay nada que el servidor pueda contestar por él.
const CLAVE_INVITADO = 'sesion-invitado';

/** Quita la marca local de invitado (la sesión ya es de una cuenta). */
function olvidarInvitado() {
    try { localStorage.removeItem(CLAVE_INVITADO); } catch { /* modo privado */ }
}

// ── Qué decirle a un invitado cuya sesión anterior no se pudo reanudar ────
// Reportado: "me dice que mi sesión caducó hace 30 días, pero la app no lleva
// ni semanas". El aviso era el mismo para todo. El backend dice el motivo
// (`/invitado/resume` → `motivo`, auth/routes.py::_resume_con_motivo) y solo
// se avisa cuando hay algo cierto y útil que decir:
//   · caducada   → sí, pasaron sus 30 días;
//   · adjudicada → ese invitado ya es una cuenta: que entre con ella;
//   · no_existe  → se borró por no haber guardado nada (al día siguiente):
//                  no se perdió trabajo, así que se sigue sin decir nada;
//   · sin_cookie → este navegador no la tiene (otra dirección, cookies
//                  borradas): se sigue con un invitado nuevo, sin alarma.
const AVISO_FIN_INVITADO = {
    caducada: 'Tu sesión sin cuenta cumplió sus 30 días. Seguimos con una nueva; lo que no se guardó con una cuenta ya no se conserva.',
    adjudicada: 'Esa sesión sin cuenta ya se convirtió en una cuenta. Entra con tu correo para verla.',
};

// Roles con acceso al panel de Administración — ROLES_ADMIN se importa de
// pages/data/perfil.data.js (derivado de ROLES[clave].administra), no se
// vuelve a declarar aquí: antes esta lista vivía SOLO en este archivo y
// AdminResumenPage.jsx tenía la suya propia para roles asignables
// (ROLES_ASIGNABLES) — dos listas que podían discrepar sin que nada avisara.
//
// ⚠️ Esto solo decide qué se PINTA. No es un control de acceso: el filtro real
// lo tiene que imponer la API en cada endpoint, porque el cliente es
// manipulable (ver el aviso del provider).

/**
 * Sesión de la app. Tres estados posibles:
 *
 *   null                            → sin sesión: se muestra la pantalla de acceso
 *   { tipo: 'invitado' }            → entró sin cuenta: navega y ve el mapa, pero
 *                                     las secciones con datos personales están
 *                                     bloqueadas (ver components/ui/RequiereCuenta)
 *   { tipo: 'usuario', perfil }     → sesión real contra /api/auth (JWT en
 *                                     cookies HttpOnly, ver docs/CLAUDE.md)
 *
 * Conectado a la API real: `iniciarSesion`/`cerrarSesion` hacen la petición
 * de verdad, y al MONTAR se pregunta /api/auth/me para restaurar la sesión
 * si la cookie sigue siendo válida — por eso existe `cargandoSesion`
 * (mientras se resuelve esa primera pregunta no se sabe todavía si hay
 * sesión o no, y mostrar el login de entrada sería un parpadeo falso para
 * quien sí la tenía).
 */
// El invitado no pasa por el backend, así que su restauración es puramente
// local — se resuelve en el estado inicial (síncrono, como antes), no en un
// efecto. Función aparte porque la necesitan DOS useState de abajo (sesión Y
// si hace falta preguntar /api/auth/me) y tiene que ser la MISMA lectura
// para las dos, no una por cada uno.
function eraInvitado() {
    try {
        return localStorage.getItem(CLAVE_INVITADO) === '1';
    } catch {
        // Modo privado / cuota llena: se sigue de largo como si no hubiera
        // nada guardado, no es motivo para romper el arranque.
        return false;
    }
}

export const AuthProvider = ({ children }) => {
    // `puedeDimensionar: true` de entrada al restaurar: la marca local dice
    // que hubo sesión de invitado, y el efecto de abajo la confirma o la
    // renueva en el acto. Arrancar en `false` hacía parpadear el muro de
    // "Necesitas una cuenta" en Mis Parcelas durante esa ida y vuelta, en
    // una sesión que casi siempre sigue viva.
    const [sesion, setSesion] = useState(
        () => (eraInvitado() ? { tipo: 'invitado', puedeDimensionar: true } : null));
    // Si ya se restauró como invitado no hay nada que preguntarle al
    // servidor — arranca "no cargando" de una. Si no, sigue sin saberse si
    // hay sesión hasta que /api/auth/me conteste (ver el efecto de abajo).
    const [cargandoSesion, setCargandoSesion] = useState(() => !eraInvitado());

    // Catálogos de cultivo/método de riego (utils/catalogos.js) — con o sin
    // sesión, porque hasta un invitado trazando una parcela necesita ver los
    // chips de cultivo (ver PintorMecates.jsx). Pero NO antes de que se sepa
    // cuál de las dos: `sesion` sigue en `null` mientras se está en la
    // pantalla de acceso (ni cuenta ni "Entrar sin cuenta" todavía), y
    // pedirlos ahí disparaba tráfico contra el backend antes de que la
    // persona hubiera decidido nada — reportado tal cual, viendo la petición
    // en la consola desde el login. `cargarCatalogos()` ya es idempotente
    // (`cargaIniciada`, ver ese archivo), así que no importa que este efecto
    // vuelva a correr en cada cambio de sesión.
    useEffect(() => {
        if (sesion) cargarCatalogos();
    }, [sesion]);

    // El hub de avisos solo se conecta con sesión (cuenta o invitado): sin
    // cookie contesta 401 y el socket reintentaba en bucle. Ver utils/hubSocket.js.
    useEffect(() => {
        hubConSesion(Boolean(sesion));
    }, [sesion]);

    // Primeros pasos (utils/primerosPasos.js) — se recalculan cada vez que
    // cambia la sesión: login, registro, logout (perfil → null, limpia los
    // avisos) y también cuando ProfilePage.jsx actualiza el perfil en
    // memoria (actualizarPerfil, más abajo), que es justo el momento en que
    // el paso "Completa tu información" puede dejar de aplicar.
    useEffect(() => {
        cargarPrimerosPasos(
            sesion?.tipo === 'usuario' ? sesion.perfil : null,
            sesion?.tipo === 'invitado',
        );
    }, [sesion]);

    // La sesión actual, para leerla desde callbacks estables sin volverlos a
    // crear en cada cambio (revalidarSesion se engancha a eventos del SO que
    // viven toda la vida del provider).
    const sesionRef = useRef(sesion);
    useEffect(() => { sesionRef.current = sesion; }, [sesion]);

    // Contador monotónico: cada llamada a `revalidarSesion` toma su número y,
    // al resolverse su promesa, comprueba que siga siendo la última. Sustituye
    // a los flags `vivo`/`vigente` por-llamada — con revalidaciones disparadas
    // por eventos (no solo al montar) puede haber dos en vuelo a la vez.
    const revalidacionRef = useRef(0);
    const ultimaRevalidacionRef = useRef(0);

    /**
     * Pregunta `/api/auth/me` y reconcilia el estado de sesión con lo que
     * conteste el servidor — la ÚNICA autoridad. Se llama:
     *   · al montar (`inicial: true`, es la que apaga `cargandoSesion`);
     *   · al volver la pestaña a primer plano y al recuperar la red (efecto
     *     de abajo) — así una sesión que murió mientras la app estaba en
     *     segundo plano se detecta al volver, no en la siguiente petición
     *     suelta que reviente sin explicación.
     *
     * Reglas, iguales para invitado y cuenta:
     *   · 200            → se refresca el perfil, mismo tipo de sesión.
     *   · 401 (tras el refresco que `apiFetch` ya intenta solo) → la sesión
     *     murió de verdad: cuenta → `null` (a la pantalla de acceso);
     *     invitado → se intenta REANUDAR el mismo (`/invitado/resume`) y, si
     *     no, uno nuevo.
     *   · Cualquier otro fallo (sin `status`: corte de red, API caída un
     *     instante) → NO se toca nada. Un parpadeo de conexión no cierra
     *     sesión de nadie.
     */
    // El invitado anterior no se pudo reanudar: según el motivo, a la
    // pantalla de acceso (ya es una cuenta) o un invitado NUEVO, avisando
    // solo si hay algo cierto que contar (AVISO_FIN_INVITADO). Lo llaman la
    // revalidación y cualquier petición que se topó con el 401 (al recargar
    // salen varias a la vez: `/me`, `/gis/parcelas`, `/reportes/sin-leer`),
    // así que hay UNO en vuelo: antes cada una avisaba por su cuenta, una
    // mandaba al login y otra abría el invitado nuevo.
    const sustitucionRef = useRef(null);
    const sustituirInvitado = useCallback((motivo) => {
        if (sustitucionRef.current) return sustitucionRef.current;
        detenerHub();
        if (motivo === 'adjudicada') {
            olvidarInvitado();
            avisoInfo(AVISO_FIN_INVITADO.adjudicada);
            setSesion(null);
            return Promise.resolve();
        }
        if (AVISO_FIN_INVITADO[motivo]) avisoInfo(AVISO_FIN_INVITADO[motivo]);
        sustitucionRef.current = apiFetch('/api/auth/invitado', { method: 'POST' })
            .then(({ user }) => setSesion({ tipo: 'invitado', perfil: user, puedeDimensionar: true }))
            .catch(() => setSesion({ tipo: 'invitado', perfil: null, puedeDimensionar: false }))
            .finally(() => { sustitucionRef.current = null; });
        return sustitucionRef.current;
    }, []);

    const revalidarSesion = useCallback(({ inicial = false } = {}) => {
        const actual = sesionRef.current;
        // Sin sesión que revalidar: solo el arranque tiene que resolver
        // `cargandoSesion` (para dejar de tapar la app con el spinner).
        if (!actual && !inicial) return;

        const nro = (revalidacionRef.current += 1);
        const vigente = () => revalidacionRef.current === nro;

        apiFetch('/api/auth/me')
            .then(({ user }) => {
                if (!vigente()) return undefined;
                // Manda el SERVIDOR, no la marca local: un invitado que se
                // registró es ya una cuenta aunque la marca siguiera puesta
                // (reportado: tras crear la cuenta y recargar, la app lo
                // seguía tratando de invitado y le pedía "crea una cuenta").
                if (user?.es_invitado) {
                    setSesion({ tipo: 'invitado', perfil: user, puedeDimensionar: true });
                } else {
                    olvidarInvitado();
                    setSesion({ tipo: 'usuario', perfil: user });
                }
                return undefined;
            })
            .catch((error) => {
                if (!vigente()) return undefined;
                if (error?.status !== 401) return undefined; // red/servidor: no se toca nada

                if (actual?.tipo === 'invitado') {
                    // Reanudar el MISMO invitado con la cookie de larga vida
                    // (`/invitado/resume`, auth/routes.py) — reengancha su
                    // fila y su trazo. Solo si eso también falla se abre uno
                    // NUEVO, y se avisa según el motivo real (ver arriba).
                    // `apiFetch('/me')` ya lo intentó si trae `motivoInvitado`.
                    const reanudado = error.motivoInvitado
                        ? Promise.reject(error.motivoInvitado)
                        : reanudarInvitado().then(({ user }) => user);
                    return reanudado
                        .then((user) => {
                            if (vigente()) setSesion({ tipo: 'invitado', perfil: user, puedeDimensionar: true });
                        })
                        .catch((fallo) => sustituirInvitado(typeof fallo === 'string' ? fallo : fallo?.data?.motivo));
                }
                // Cuenta: 401 real = sesión terminada. A la pantalla de
                // acceso. (En el arranque sin sesión, `/me` da 401 y esto es
                // justo lo correcto: `null` y se ve el login.)
                setSesion(null);
                return undefined;
            })
            .finally(() => {
                if (vigente()) {
                    ultimaRevalidacionRef.current = Date.now();
                    if (inicial) setCargandoSesion(false);
                }
            });
    }, [sustituirInvitado]);

    // Al montar: una sola vez. El invitado que restauró `eraInvitado()` de
    // forma optimista se confirma aquí igual que una cuenta — no validarlo
    // dejaba la marca local diciendo "eres invitado" con la cookie ya muerta,
    // sin salida hasta salir a mano.
    useEffect(() => {
        revalidarSesion({ inicial: true });
    }, [revalidarSesion]);

    // ── Revalidar al volver a primer plano y al recuperar la red ────────────
    //
    // El servidor decide cuándo una sesión terminó (invitado a las 5 h, o
    // cualquiera revocada desde otro dispositivo). Sin esto, la app se entera
    // recién en la siguiente petición que reviente — que puede ser un botón a
    // mitad de un flujo, sin contexto. Con esto, al volver del segundo plano o
    // al reconectar se comprueba de una y, si murió, se pasa al acceso (o se
    // reanuda el invitado) limpiamente.
    useEffect(() => {
        const MIN_ENTRE_REVALIDACIONES = 15_000; // no repetir si acaba de pasar (visible + red suelen dispararse juntos)
        const revalidarSiToca = () => {
            if (document.visibilityState !== 'visible') return;
            if (Date.now() - ultimaRevalidacionRef.current < MIN_ENTRE_REVALIDACIONES) return;
            revalidarSesion();
        };

        document.addEventListener('visibilitychange', revalidarSiToca);
        let quitarRed;
        Network.addListener('networkStatusChange', (estado) => {
            if (estado.connected) revalidarSiToca();
        }).then((h) => { quitarRed = h; }).catch(() => {});

        return () => {
            document.removeEventListener('visibilitychange', revalidarSiToca);
            quitarRed?.remove?.();
        };
    }, [revalidarSesion]);

    /**
     * @param {string} identificador correo O username — el backend acepta
     * cualquiera de los dos (ver LoginSchema/login() en auth/routes.py).
     * @returns {Promise<{ ok: true } | { ok: false, error: string }>} el error
     * viene en español y listo para pintar; la pantalla de acceso no traduce
     * nada.
     */
    const iniciarSesion = useCallback(async (identificador, password, recordar = true) => {
        try {
            const { user } = await apiFetch('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ identificador: String(identificador || '').trim(), password, recordar }),
            });
            olvidarInvitado();
            setSesion({ tipo: 'usuario', perfil: user });
            // Vuelve a armar el aviso de "sesión terminada": se dispara una
            // sola vez por sesión para no soltar cinco toasts cuando caen
            // cinco consultas a la vez (ver utils/apiCliente.js).
            sesionRecuperada();
            // El saludo por nombre no es adorno: confirma CON QUÉ CUENTA
            // entraste, que es justo lo que uno duda cuando comparte el
            // aparato o tiene una cuenta de prueba y otra real.
            avisoOk(`Hola, ${user?.nombre || 'de nuevo'}`);
            return { ok: true };
        } catch (err) {
            // El error de acceso NO va en toast: se devuelve para que la
            // pantalla lo pinte junto al formulario. Un aviso que se va solo a
            // los dos segundos es el sitio equivocado para algo que hay que
            // leer antes de volver a escribir la contraseña.
            //
            // 423 = cuenta bloqueada temporalmente por intentos fallidos
            // (ver app/auth/routes.py, MAX_INTENTOS_FALLIDOS) — sí conviene
            // decir POR QUÉ, a diferencia de credenciales simplemente malas.
            if (err.status === 423) {
                return { ok: false, error: 'Cuenta bloqueada temporalmente por varios intentos fallidos. Intenta en unos minutos.' };
            }
            // Mismo mensaje genérico para "no existe" y "contraseña mala" —
            // distinguirlos le confirma a un atacante qué correos existen.
            // El backend YA responde así (A07); aquí solo se respeta.
            return { ok: false, error: 'Correo o contraseña incorrectos.' };
        }
    }, []);

    /** @returns {Promise<{ ok: true } | { ok: false, error: string }>} */
    const registrarse = useCallback(async (nombre, apellidoPaterno, apellidoMaterno, correo, password, aceptaDatos) => {
        try {
            const { user } = await apiFetch('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({
                    nombre: String(nombre || '').trim(),
                    apellido_paterno: String(apellidoPaterno || '').trim() || null,
                    apellido_materno: String(apellidoMaterno || '').trim() || null,
                    email: String(correo || '').trim().toLowerCase(),
                    password,
                    // Consentimiento del aviso de datos. El servidor lo exige
                    // (RegisterSchema) y guarda la fecha y la versión aceptada,
                    // así que no basta con que la casilla frene el formulario:
                    // tiene que VIAJAR o no queda constancia de nada.
                    acepta_datos: aceptaDatos === true,
                }),
            });
            // Si venía de invitado, su fila ES ahora la cuenta: la marca
            // local de invitado sobra (con ella, al recargar volvía a ser
            // invitado).
            olvidarInvitado();
            setSesion({ tipo: 'usuario', perfil: user });
            avisoOk('Cuenta creada. Ya estás dentro.');
            return { ok: true };
        } catch (err) {
            // Igual que al entrar: el fallo se pinta en el formulario, no en un
            // aviso pasajero.
            if (err.status === 409) {
                return { ok: false, error: 'Ese correo ya tiene una cuenta.' };
            }
            // 400 trae el detalle de marshmallow (p. ej. "contraseña muy
            // corta") — es un mensaje seguro de mostrar tal cual, no filtra
            // nada sensible, solo reglas de formato ya visibles en el form.
            const detalle = err.data?.detalle;
            const primerError = detalle && Object.values(detalle)[0]?.[0];
            return { ok: false, error: primerError || 'No se pudo crear la cuenta. Intenta de nuevo.' };
        }
    }, []);

    // Actualiza el perfil en memoria tras un PATCH /api/auth/me exitoso
    // (ProfilePage.jsx) — sin esto, el resto de la app (PreferenciasMenu.jsx,
    // el chip de rol) seguiría mostrando los datos de antes de guardar
    // hasta la próxima recarga.
    // También al INVITADO: tiene fila en el servidor, y lo que guarde (su
    // ubicación, su decisión de compartirla) pasa a su cuenta al registrarse.
    const actualizarPerfil = useCallback((user) => {
        setSesion((s) => (s ? { ...s, perfil: user } : s));
    }, []);

    /**
     * Entrar sin cuenta.
     *
     * Ahora pide una sesión de verdad al backend
     * (`POST /api/auth/invitado`): una fila de usuario con rol `invitado`,
     * para que quien entra así pueda TRAZAR SU PARCELA Y DIMENSIONARLA, que
     * es lo que vino a hacer. Antes esto era una marca en `localStorage` y
     * nada más: el invitado podía mirar el mapa y se topaba con un muro en
     * cuanto intentaba algo, porque sin sesión no hay `usuario_id` del que
     * colgar una parcela.
     *
     * Lo que sigue sin poder hacer es GUARDAR (el backend contesta 409 con
     * `necesita_cuenta`, ver `rechazo_de_invitado`). Su trabajo no se
     * pierde: al registrarse, esa misma fila se convierte en la cuenta.
     *
     * Si la petición falla se cae al modo de antes —mirar y navegar— en vez
     * de dejar a alguien fuera de la aplicación por no poder abrirle una
     * sesión temporal. `puedeDimensionar` dice cuál de los dos es, para que
     * la pantalla no ofrezca lo que en ese momento no funciona.
     */
    const entrarComoInvitado = useCallback(async () => {
        let perfil = null;
        let puedeDimensionar = false;
        try {
            const datos = await apiFetch('/api/auth/invitado', { method: 'POST' });
            perfil = datos?.user ?? null;
            puedeDimensionar = true;
        } catch (error) {
            // Con el servicio de invitados caído se sigue en modo mirar, que
            // es lo que esta pantalla hacía hasta ahora. Pero si la respuesta
            // no LLEGÓ (iPhone al volver de otra app, ver apiCliente.js::
            // LIMITE_MS), puede que el invitado sí se haya creado y sus
            // cookies llegado: se pregunta antes de abrir otro, y si tampoco
            // hay respuesta, que lo diga el botón.
            if (error?.sinRespuesta) {
                const yo = await apiFetch('/api/auth/me').catch(() => null);
                if (!yo?.user?.es_invitado) throw error;
                perfil = yo.user;
                puedeDimensionar = true;
            }
        }
        try {
            localStorage.setItem(CLAVE_INVITADO, '1');
        } catch {
            // Sin storage persistente el modo invitado no sobrevive un
            // refresco, pero sigue sirviendo para esta sesión de pestaña.
        }
        setSesion({ tipo: 'invitado', perfil, puedeDimensionar });
        return puedeDimensionar;
    }, []);

    const cerrarSesion = useCallback(() => {
        // Se mira ANTES de borrar la marca: después ya no habría forma de
        // saber si esto era una sesión o un invitado.
        const esInvitado = sesion?.tipo === 'invitado';
        try {
            localStorage.removeItem(CLAVE_INVITADO);
        } catch {
            // idem arriba
        }
        // El socket de avisos se cierra ANTES de revocar el token: se
        // autenticó con la cookie que está a punto de dejar de valer, y si
        // se dejara abierto seguiría recibiendo eventos de una sesión ya
        // cerrada hasta que el hub notara el vencimiento. Además evita el
        // bucle de reconexión contra un 401.
        detenerHub();
        // Best-effort: revoca el token en el servidor (lo mete a la
        // blocklist) y limpia las cookies. Si la red falla a mitad de
        // cierre de sesión, el usuario igual sale de la app — no tiene
        // sentido bloquear la salida por eso.
        // ── El invitado NO cierra sesión, porque no tiene ────────────────
        //
        // Entrar sin cuenta es puramente local: no hay cookie, no hay token y
        // el servidor no sabe que ese navegador existe. Aun así se le pedía la
        // revocación igual, que respondía 401 —lógico, no hay nada que
        // revocar— y el aviso lo contaba como una sesión cerrada con problemas.
        // Reportado: "no tengo perfil, le doy a salir y lo cuenta como si
        // hubiera cerrado sesión".
        //
        // Para el invitado, salir es exactamente lo que dice: dejar el modo
        // invitado. El aviso NO depende del servidor (no hay "sesión cerrada
        // con problemas" que reportar), pero sí se le pide al backend que
        // revoque el token Y borre la cookie de resumen (`invitado_resume`,
        // ver auth/routes.py::logout) — en un aparato compartido no debe
        // quedar con qué reanudar la sesión del invitado anterior. Silencioso:
        // si falla (p. ej. token ya vencido), el usuario sale igual.
        if (esInvitado) {
            apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
            avisoOk('Saliste del modo invitado.');
        } else {
            // Con sesión de verdad, el aviso se da SEGÚN LO QUE RESPONDA el
            // servidor, no antes de preguntar. Salir de la app es local y pasa
            // igual, pero revocar el token es lo que de verdad cierra la
            // sesión: si eso falla, el token sigue siendo válido en el
            // servidor hasta que caduque, y quien lo tenga puede seguir
            // usándolo. Decir "sesión cerrada" ahí sería mentir sobre lo único
            // que importa de cerrar sesión.
            apiFetch('/api/auth/logout', { method: 'POST' })
                .then(() => avisoOk('Sesión cerrada.'))
                .catch((err) => avisoError(err, 'Saliste de la app, pero no se pudo cerrar la sesión en el servidor.'));
        }

        // Se rebobina la URL a la raíz ANTES de tirar la sesión.
        //
        // Sin esto: al cerrar sesión, App desmonta el router (pasa a mostrar el
        // login) pero la barra de direcciones se queda donde estabas. Al volver
        // a entrar, el router se monta de nuevo LEYENDO esa URL, así que
        // aterrizabas en /admin en vez del mapa — y como invitado, directo al
        // cartel de bloqueo de una pestaña que ni siquiera se le muestra.
        //
        // `replaceState` y no `pushState`: cerrar sesión no es un paso de
        // navegación, no debe quedar en el historial ni poder deshacerse con el
        // botón atrás. Y no notifica a React Router (solo escucha `popstate`),
        // así que no dispara una navegación en el router que está a punto de
        // desmontarse. Desde '/' el <Redirect> de App lleva al mapa.
        try {
            window.history.replaceState(null, '', '/');
        } catch {
            // Entornos sin History API (o con origen restringido): como mucho se
            // vuelve a entrar en la ruta anterior. No es motivo para no salir.
        }
        setSesion(null);
        // Depende de `sesion` porque ahora la lee para saber si esto es un
        // invitado. Con la lista vacía se quedaría con la sesión del primer
        // render —null— y todo el mundo saldría como invitado.
    }, [sesion?.tipo]);

    // ── Te sacaron de aquí ──────────────────────────────────────────────
    //
    // Cerrar la sesión desde otro dispositivo dejaba a este DENTRO: cada
    // pantalla enseñaba su propio aviso rojo al fallar su consulta y la
    // persona seguía viendo botones que ya no hacían nada. `/api/auth/me`
    // solo se consulta al montar, así que nadie se enteraba de que la
    // sesión había dejado de valer a mitad de uso.
    //
    // El cliente HTTP avisa cuando un 401 sobrevive al reintento de
    // refresco (utils/apiCliente.js) y aquí se hace lo único razonable:
    // decirlo y mandar al login. Sin `cerrarSesion()`, que llamaría a
    // /logout con una cookie que ya no vale para revocar un token que ya
    // está revocado.
    useEffect(() => alTerminarSesion(({ revocada, comprometida, error, invitado, motivo }) => {
        // Un invitado llega aquí SOLO si tampoco se pudo reanudar (apiCliente
        // ya intentó `/invitado/resume`): lo resuelve `sustituirInvitado` con
        // el motivo REAL — antes decía "caducó (30 días)" a todos.
        if (invitado && !revocada) {
            sustituirInvitado(motivo);
            return;
        }
        detenerHub();
        if (comprometida) {
            // Un aviso que se queda: quien lo lee puede ser el dueño, y lo
            // que importa es que sepa que alguien tenía una copia de su
            // acceso y que puede cambiar la contraseña.
            presentarAviso({
                header: 'Cerramos tu sesión por seguridad',
                message: error?.data?.error
                    ?? 'Alguien usó una copia de tu acceso. Vuelve a entrar y, si no reconoces esto, cambia tu contraseña.',
                color: 'warning',
                duration: 15000,
            });
        } else avisoInfo(revocada
            ? 'Tu sesión se cerró desde otro dispositivo. Vuelve a entrar.'
            : sesionRef.current?.tipo === 'invitado'
                ? 'Tu sesión sin cuenta ya no está disponible. Puedes entrar de nuevo sin cuenta.'
                : 'Tu sesión terminó. Vuelve a entrar para continuar.');
        try {
            window.history.replaceState(null, '', '/');
        } catch {
            // Mismo caso que en cerrarSesion(): como mucho se vuelve a
            // entrar en la ruta anterior.
        }
        setSesion(null);
    }), [sustituirInvitado]);

    const value = useMemo(() => ({
        sesion,
        cargandoSesion,
        perfil: sesion?.tipo === 'usuario' ? sesion.perfil : null,
        // El perfil de CUALQUIER sesión, invitado incluido. `perfil` es solo
        // el de una cuenta (muchas pantallas lo leen como "tiene cuenta");
        // esto es para lo que también vale sin ella: la ubicación, dónde abre
        // el mapa. Sin él, el invitado nunca veía la pregunta de ubicación ni
        // se le guardaba (su `perfil` es null).
        perfilSesion: sesion?.perfil ?? null,
        autenticado: sesion?.tipo === 'usuario',
        esInvitado: sesion?.tipo === 'invitado',
        // Un invitado CON sesión de verdad contra el backend puede trazar su
        // parcela y calcularla (`POST /api/auth/invitado`). Es lo que separa
        // al invitado de hoy del de antes, que era una marca en el navegador
        // y no podía hacer nada.
        //
        // Hace falta como dato aparte porque las pantallas que hoy se
        // bloquean con `esInvitado` fueron escritas cuando eso significaba
        // "solo mirar". Ahora no: hay cosas que sí puede (sus parcelas) y
        // cosas que no (guardar el proyecto, tener una segunda). Sin
        // distinguirlo, la aplicación le ofrece dimensionar y luego le
        // esconde el sitio donde vive lo que dimensionó.
        invitadoPuedeDimensionar: sesion?.tipo === 'invitado' && sesion?.puedeDimensionar === true,
        haySesion: sesion != null,
        rol: sesion?.tipo === 'usuario' ? sesion.perfil?.rol ?? null : null,
        puedeAdministrar:
            sesion?.tipo === 'usuario' && ROLES_ADMIN.includes(sesion.perfil?.rol),
        iniciarSesion,
        registrarse,
        actualizarPerfil,
        entrarComoInvitado,
        cerrarSesion,
    }), [sesion, cargandoSesion, iniciarSesion, registrarse, actualizarPerfil, entrarComoInvitado, cerrarSesion]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
