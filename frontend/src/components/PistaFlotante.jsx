/**
 * Una pista del paso ("Mantén presionado un mecate…") o el último aviso del
 * mapa: sale entera un rato, se MINIMIZA sola a un icono flotante, y tocando
 * el icono se vuelve a leer (y se minimiza otra vez al tocarla). Pedido: "las
 * guías salen un rato y luego se minimizan y quedan como un icono flotante
 * que puedo consultar y minimizar cuando quiera".
 *
 * Cada texto nuevo vuelve a salir entero: un aviso nuevo no se queda escondido.
 */
import { useEffect, useState } from 'react';
import { IonIcon } from '@ionic/react';
import './PistaFlotante.css';

const VISIBLE_MS = 5000;

export default function PistaFlotante({ texto, icono, tono = 'medium', className = '', onAccion = null }) {
    // Minimizada = este texto ya se cerró (se guarda QUÉ texto, así uno
    // nuevo vuelve a salir sin un `setState` dentro de un efecto). Abierta a
    // mano (`fijada`), se queda hasta que se minimice a mano.
    const [cerradoPara, setCerradoPara] = useState(null);
    const [fijada, setFijada] = useState(false);
    const abierta = cerradoPara !== texto;
    useEffect(() => {
        if (!abierta || fijada) return undefined;
        const t = setTimeout(() => setCerradoPara(texto), VISIBLE_MS);
        return () => clearTimeout(t);
    }, [texto, abierta, fijada]);
    // Con `onAccion` (p. ej. "toca para verlo desde arriba"), tocarla abierta
    // HACE eso; minimizada, primero se abre.
    const alternar = () => {
        if (abierta && onAccion) { onAccion(); return; }
        if (abierta) { setCerradoPara(texto); setFijada(false); } else { setCerradoPara(null); setFijada(true); }
    };
    // La sombra va en la envoltura: el botón se RECORTA (clip-path) para
    // minimizarse y el recorte se comería su propia sombra.
    return (
        <span className={`pista-sombra ${className}`}>
            <button
                type="button"
                className={`pista pista--${tono}${abierta ? ' pista--abierta' : ''}`}
                aria-expanded={abierta}
                aria-label={abierta ? undefined : texto}
                onClick={alternar}
            >
                <span className="pista__icono"><IonIcon icon={icono} aria-hidden="true" /></span>
                <span className="pista__texto" role="status" aria-live="polite">{texto}</span>
            </button>
        </span>
    );
}
