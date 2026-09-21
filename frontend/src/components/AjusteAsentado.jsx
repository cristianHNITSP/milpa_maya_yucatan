import { IonIcon, useIonAlert } from '@ionic/react';
import { lockClosedOutline, createOutline } from 'ionicons/icons';
import { Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';

/**
 * "Esto ya está decidido" — la cabecera de un ajuste que entró en el cálculo.
 *
 * ── El problema que resuelve ────────────────────────────────────────────
 *
 * El tipo de suelo y el método de riego de cada cultivo se eligen ANTES de
 * dimensionar: son entradas del cálculo. Pero en el detalle de una parcela ya
 * dimensionada seguían siendo campos vivos, así que se podían cambiar y
 * dejaban la propuesta describiendo un sistema que ya no correspondía a los
 * datos de la pantalla. Ni siquiera había forma de recalcular desde ahí.
 *
 * Un ajuste que ya entró en un cálculo no se toca por descuido: se cambia a
 * propósito, sabiendo que el cálculo deja de valer. Eso es lo que hace este
 * bloque — enseña lo que se eligió, dice por qué está cerrado, y abre solo si
 * se pide y se confirma.
 */
const AjusteAsentado = ({ resumen, onAbrir }) => {
    const [presentAlert] = useIonAlert();

    const abrir = () => presentAlert({
        header: 'Cambiar un dato del cálculo',
        message: 'La propuesta que tienes se hizo con el valor de ahora. Si lo '
            + 'cambias, deja de valer y hay que volver a calcular.',
        buttons: [
            { text: 'Dejarlo como está', role: 'cancel' },
            { text: 'Cambiarlo', handler: onAbrir },
        ],
    });

    return (
        <Renglon lines="full">
            <IonIcon slot="start" icon={lockClosedOutline} color="medium" />
            <Rotulo className="ion-text-wrap">
                {/* Lo que se eligió, con todas sus letras. Un campo bloqueado
                    que no dice su valor solo estorba. */}
                {resumen}
                <Nota>
                    Con esto se hizo tu propuesta. Cambiarlo obliga a volver a
                    dimensionar.
                </Nota>
            </Rotulo>
            <Boton variante="claro" tam="sm" icono={createOutline} slot="end" onClick={abrir}>
                
                Cambiar
            </Boton>
        </Renglon>
    );
};

export default AjusteAsentado;
