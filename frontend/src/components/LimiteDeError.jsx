import { Component } from 'react';
import {
    IonCard, IonCardContent, IonButton, IonIcon, IonLabel, IonNote,
} from '@ionic/react';
import { alertCircleOutline, refreshOutline } from 'ionicons/icons';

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

        return (
            <IonCard>
                <IonCardContent>
                    <IonLabel className="ion-text-wrap">
                        <p>
                            <IonIcon icon={alertCircleOutline} color="danger" />{' '}
                            <strong>Algo falló al mostrar esta parte.</strong>
                        </p>
                        <IonNote>
                            {/* El mensaje técnico, no escondido: quien reporta
                                el fallo puede copiarlo, y sin él soporte
                                empieza a ciegas. */}
                            {error?.message || 'Sin detalle.'}
                        </IonNote>
                    </IonLabel>
                    <IonButton size="small" fill="outline" onClick={this.reintentar}>
                        <IonIcon slot="start" icon={refreshOutline} />
                        Reintentar
                    </IonButton>
                </IonCardContent>
            </IonCard>
        );
    }
}

export default LimiteDeError;
