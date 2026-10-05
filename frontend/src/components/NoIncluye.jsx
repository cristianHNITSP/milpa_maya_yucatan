import { useEffect, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline } from 'ionicons/icons';
import { apiFetch } from '../utils/apiCliente';
import './NoIncluye.css';

/**
 * "Este presupuesto no incluye": lo que el cálculo no cotiza porque no hay
 * con qué (conexiones, mano de obra, pozo, trámites, IVA, apoyos). A la
 * vista y no en letra chica: un instalador suma esas partidas, y sin
 * decirlo el total se lee como el precio de la obra entera (comparado con
 * un plano de Perfect Home).
 *
 * La lista vive en la base (`calculos.nota_presupuesto`, editable desde el
 * panel) y es la MISMA que imprime el documento. Se pide una vez por sesión.
 */
let pedida = null;
const notasDelServidor = () => {
    pedida ??= apiFetch('/api/calculos/no-incluye')
        .then((r) => r?.notas ?? [])
        .catch(() => { pedida = null; return []; });
    return pedida;
};

export default function NoIncluye() {
    const [notas, setNotas] = useState([]);
    useEffect(() => {
        let vivo = true;
        notasDelServidor().then((n) => { if (vivo) setNotas(n); });
        return () => { vivo = false; };
    }, []);
    if (!notas.length) return null;
    return (
        <section className="no-incluye" aria-labelledby="no-incluye-titulo">
            <p className="no-incluye__titulo" id="no-incluye-titulo">
                <IonIcon icon={alertCircleOutline} aria-hidden="true" />
                Este presupuesto no incluye
            </p>
            <ul className="no-incluye__lista">
                {notas.map((n) => <li key={n}>{n}</li>)}
            </ul>
        </section>
    );
}
