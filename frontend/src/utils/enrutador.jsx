/* eslint-disable react-refresh/only-export-components -- hooks y componentes del enrutador van juntos: comparten el contexto de la página. */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Redirect, Router, matchPath, useHistory, useLocation } from 'react-router';
import { createBrowserHistory } from 'history';
import { confirmarDescarte } from './confirmarDescarte';

/**
 * El enrutador de la app, sin Ionic: react-router + "páginas vivas".
 *
 * ── Páginas vivas ───────────────────────────────────────────────────────
 * Una pantalla se monta la primera vez que se visita y DESPUÉS se queda
 * montada y oculta (`hidden`) al irte: conserva su estado, su scroll y, sobre
 * todo, el mapa de MapLibre, que tarda en crearse. Es lo que hacía
 * `IonRouterOutlet`.
 *
 * ⚠️ No se usa `<Activity>` de React 19.2: al ocultarla desmonta los EFECTOS de
 * la pantalla, y el mapa se crea y se destruye en efectos — cada cambio de
 * pestaña lo volvería a crear de cero.
 *
 * ── Avisos de entrada y salida ──────────────────────────────────────────
 * `useAlEntrar` y `useAlSalir` reemplazan a `useIonViewWillEnter/WillLeave`:
 * `useAlEntrar` corre cuando la pantalla pasa a estar a la vista (también la
 * primera vez); `useAlSalir`, cuando deja de estarlo.
 */

// Como el IonReactRouter de antes: el aviso de "hay cambios sin guardar" lo
// dibuja nuestro diálogo (confirmarDescarte), no `window.confirm`.
export const historial = createBrowserHistory({
    getUserConfirmation: (mensaje, callback) => { confirmarDescarte({ mensaje }).then(callback); },
});

export const Enrutador = ({ children }) => <Router history={historial}>{children}</Router>;

/** Navegar. Mismo gesto que `useIonRouter().push(ruta, 'forward')`; la dirección ya no hace falta. */
export function useRouter() {
    const h = useHistory();
    return useMemo(() => ({
        push: (ruta) => h.push(ruta),
        replace: (ruta) => h.replace(ruta),
        goBack: () => h.goBack(),
    }), [h]);
}

const CtxPagina = createContext({ activa: true });

/** Corre `cb` cada vez que la pantalla pasa a estar a la vista (incluida la primera). */
export function useAlEntrar(cb) {
    const { activa } = useContext(CtxPagina);
    const vivo = useRef(cb);
    useEffect(() => { vivo.current = cb; });
    useEffect(() => { if (activa) vivo.current(); }, [activa]);
}

/** Corre `cb` cuando la pantalla deja de estar a la vista. */
export function useAlSalir(cb) {
    const { activa } = useContext(CtxPagina);
    const vivo = useRef(cb);
    const antes = useRef(activa);
    useEffect(() => { vivo.current = cb; });
    useEffect(() => {
        if (antes.current && !activa) vivo.current();
        antes.current = activa;
    }, [activa]);
}

/**
 * Las pantallas. `rutas`: `[{ id, path, render }]` o `[{ id, path, redirect }]`;
 * gana la primera que casa (como un `Switch`). Una URL que no casa con nada va
 * a `alternativa`: sin eso quedaba el contenedor vacío, una pantalla en blanco
 * sin error en consola (pasaba con `/login` tras salir del panel de Flask).
 */
export function PaginasVivas({ rutas, alternativa }) {
    const { pathname } = useLocation();
    const actual = rutas.find((r) => matchPath(pathname, { path: r.path, exact: true }));
    const [vistas, setVistas] = useState(() => new Set());
    const idActual = actual && !actual.redirect ? actual.id : null;
    if (idActual && !vistas.has(idActual)) setVistas(new Set(vistas).add(idActual));

    // El redireccionamiento va AL LADO de las pantallas, no en su lugar: si no, al
    // pasar por una URL desconocida se desmontaban todas y el mapa se recreaba.
    const destino = !actual ? alternativa : actual.redirect;
    return (
        <div className="paginas-vivas">
            {destino && <Redirect to={destino} />}
            {rutas.filter((r) => vistas.has(r.id)).map((r) => (
                <CtxPagina.Provider key={r.id} value={{ activa: r.id === idActual }}>
                    <div className="pagina-viva" hidden={r.id !== idActual}>{r.render()}</div>
                </CtxPagina.Provider>
            ))}
        </div>
    );
}
