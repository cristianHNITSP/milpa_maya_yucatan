import { Component } from 'react';
import { alertCircleOutline, refreshOutline } from 'ionicons/icons';
import BannerAviso from './BannerAviso';

/**
 * Frena un fallo de render para que no se lleve la aplicación entera.
 *
 * ── El problema que resuelve ────────────────────────────────────────────
 *
 * No había NINGUNO en toda la app, y en React eso tiene una consecuencia
 * concreta: cualquier excepción durante el render desmonta el árbol
 * completo y deja la pantalla EN BLANCO. No un error, no un mensaje: blanco.
 *
 * Reportado tal cual —"al dimensionar se queda en blanco la pantalla"— y la
 * causa daba igual: bastaba con que una cifra llegara en `null` donde el
 * código esperaba un número (`costoMxn.toLocaleString()` sobre null, por
 * ejemplo) para perder toda la sesión. Sin rastro de qué pasó, además: el
 * usuario ve blanco y quien da soporte no tiene nada que mirar.
 *
 * ── Por qué una CLASE ───────────────────────────────────────────────────
 *
 * Es el único caso en React que los hooks todavía no cubren:
 * `componentDidCatch` y `getDerivedStateFromError` no tienen equivalente
 * funcional. No es código heredado ni una preferencia — no hay otra forma.
 *
 * ── Dónde se pone ───────────────────────────────────────────────────────
 *
 * En capas, y a propósito: uno alrededor de cada página (el fallo se come la
 * página y las pestañas siguen) y otro alrededor de las partes que hacen
 * trabajo pesado y pueden traer datos raros —la propuesta del
 * dimensionamiento, sobre todo—, para que un fallo ahí deje el resto del
 * detalle en pie. Un límite muy arriba salva la app pero pierde el contexto;
 * uno muy abajo, al revés. Los dos.
 */
class LimiteDeError extends Component {
    constructor(props) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidCatch(error, info) {
        // A la consola con el árbol de componentes: sin esto, un fallo en
        // producción no deja ni una pista de DÓNDE ocurrió.
        // eslint-disable-next-line no-console
        console.error(`[fallo] ${this.props.donde ?? 'sin ubicar'}`,
                      error, info?.componentStack);
        this.props.onError?.(error, info);
    }

    reintentar = () => {
        this.setState({ error: null });
    };

    render() {
        const { error } = this.state;
        if (!error) return this.props.children;

        // `respaldo` para cuando quien envuelve sabe enseñar algo mejor que
        // un mensaje: un panel puede caerse y dejar el resto usable.
        if (this.props.respaldo) {
            return this.props.respaldo(error, this.reintentar);
        }

        // ── Una BANDA arriba, no una tarjeta en medio ───────────────────
        //
        // Era una tarjeta roja plantada donde estuviera el fallo: empujaba
        // el contenido hacia abajo y se llevaba la atención como si fuera lo
        // importante de la pantalla. Y sale más de lo que debería —un mapa
        // sin WebGL, una sección que no carga—, así que acababa siendo lo
        // primero que se ve.
        //
        // El aviso de que falta una parte va donde van los avisos de esta
        // aplicación: arriba, en la misma banda que el resto. Mismo
        // componente, no una copia (components/BannerAviso.jsx).
        return (
            <BannerAviso
                tono="fallo"
                titulo={`No se pudo mostrar ${this.props.donde || 'esta parte'}.`}
                cuerpo="El resto de la pantalla sigue funcionando."
                acciones={[{
                    texto: 'Reintentar',
                    icono: refreshOutline,
                    onClick: this.reintentar,
                }]}
                // El mensaje técnico, no escondido: quien reporta el fallo
                // puede copiarlo, y sin él soporte empieza a ciegas.
                pie={error?.message || 'Sin detalle.'}
                iconoPie={alertCircleOutline}
            />
        );
    }
}

export default LimiteDeError;
