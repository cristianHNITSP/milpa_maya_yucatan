import { useEffect, useRef } from 'react';
import { IonSearchbar, IonButton, IonIcon, IonNote } from '@ionic/react';
import './PanelDeBusqueda.css';

/**
 * El buscador de escritorio, con sus herramientas al lado.
 *
 * ── Solo en el ordenador ────────────────────────────────────────────────
 *
 * Vive dentro de `.desktop-page-head`, que está oculto por debajo del corte
 * de escritorio (theme/desktop-nav.css). En el teléfono la búsqueda se abre
 * desde la barra de navegación —a la derecha en Android, a la izquierda en
 * iOS, cada plataforma como manda la suya— y eso no se toca: son gestos
 * distintos para pantallas distintas.
 *
 * Aquí hay sitio de sobra y un teclado delante, así que el campo va grande y
 * acompañado en vez de escondido tras un icono.
 *
 * ── El atajo ────────────────────────────────────────────────────────────
 *
 * `/` enfoca el campo, que es la tecla que usan para esto casi todas las
 * herramientas de escritorio, y `Escape` lo vacía y suelta el foco. Sin
 * atajo, un buscador de ordenador obliga a soltar el teclado y buscar el
 * campo con el ratón para cada consulta.
 *
 * Se ignora mientras se escribe en otro campo: si no, la barra espaciadora
 * del vecino se convierte en un salto al buscador.
 */
const PanelDeBusqueda = ({
    valor,
    onCambio,
    placeholder = 'Buscar',
    // Cuántas cosas quedan tras filtrar. Es la mitad del valor de un
    // buscador: sin ella hay que contar la lista a ojo para saber si el
    // filtro hizo algo.
    resultados = null,
    herramientas = [],
}) => {
    const campoRef = useRef(null);

    useEffect(() => {
        const enTeclado = (e) => {
            const foco = document.activeElement;
            const escribiendo = foco && (
                foco.tagName === 'INPUT'
                || foco.tagName === 'TEXTAREA'
                || foco.isContentEditable
                || foco.tagName === 'ION-SEARCHBAR'
                || foco.tagName === 'ION-INPUT'
            );
            if (e.key === '/' && !escribiendo) {
                e.preventDefault();
                campoRef.current?.setFocus?.();
            }
            if (e.key === 'Escape' && escribiendo) {
                onCambio('');
                foco.blur?.();
            }
        };
        window.addEventListener('keydown', enTeclado);
        return () => window.removeEventListener('keydown', enTeclado);
    }, [onCambio]);

    return (
        <div className="panel-busqueda">
            <div className="panel-busqueda__campo">
                <IonSearchbar
                    ref={campoRef}
                    value={valor}
                    placeholder={placeholder}
                    debounce={150}
                    onIonInput={(e) => onCambio(e.detail.value ?? '')}
                    onIonClear={() => onCambio('')}
                />
                {/* La pista del atajo, dentro del campo y apagada. Solo
                    mientras está vacío: con texto escrito estorba, y ahí lo
                    que importa es cuántos resultados quedan. */}
                {!valor && <span className="panel-busqueda__atajo" aria-hidden="true">/</span>}
            </div>

            {valor !== '' && resultados !== null && (
                <IonNote className="panel-busqueda__cuenta">
                    {resultados === 0
                        ? 'Nada coincide'
                        : `${resultados} ${resultados === 1 ? 'resultado' : 'resultados'}`}
                </IonNote>
            )}

            {herramientas.length > 0 && (
                <div className="panel-busqueda__herramientas">
                    {herramientas.map((h) => (
                        <IonButton
                            key={h.texto}
                            size="small"
                            fill={h.activo ? 'solid' : 'clear'}
                            onClick={h.onClick}
                            title={h.ayuda ?? h.texto}
                            aria-pressed={h.activo != null ? Boolean(h.activo) : undefined}
                        >
                            {h.icono && <IonIcon slot="start" icon={h.icono} />}
                            {h.texto}
                        </IonButton>
                    ))}
                </div>
            )}
        </div>
    );
};

export default PanelDeBusqueda;
