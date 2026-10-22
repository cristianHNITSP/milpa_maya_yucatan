/**
 * «Tu terreno»: la tarjeta con lo que el sitio dice de la parcela y de su pozo
 * (suelo, pendiente, agua cerca, profundidad del agua…). Independiente del
 * cálculo: orienta, no lo cambia. Los datos vienen de gis/sitio.py y son
 * aproximados.
 */
import { Seccion, SeccionTitulo, Rotulo, Nota, Renglon } from './bits/Seccion';
import AvisosSitio from './AvisosSitio';

export default function FichaSitio({ avisos = [], avisosPozo = [], className }) {
    // Los del pozo llevan su propia clave para no pisar a los del terreno.
    const lista = [
        ...avisos,
        ...avisosPozo.map((a) => ({ ...a, clave: `pozo:${a.clave}`, titulo: `En el pozo: ${a.titulo.charAt(0).toLowerCase()}${a.titulo.slice(1)}` })),
    ];
    if (!lista.length) return null;
    return (
        <Seccion className={`ficha-sitio${className ? ` ${className}` : ''}`}>
            <SeccionTitulo>
                <Rotulo>Tu terreno</Rotulo>
            </SeccionTitulo>
            <Renglon lines="none">
                <Rotulo className="ion-text-wrap">
                    <Nota>Lo que dicen los mapas de tu zona. Es aproximado y no cambia el cálculo.</Nota>
                    <AvisosSitio avisos={lista} />
                </Rotulo>
            </Renglon>
        </Seccion>
    );
}
