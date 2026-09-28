import { useEffect, useRef, useState } from 'react';
import { IonButton, IonIcon } from '@ionic/react';
import { exitOutline, walkOutline } from 'ionicons/icons';
import { crearModoSuelo } from '../utils/modoSuelo';
import './ControlesSuelo.css';

// Táctil de verdad (dedo como puntero principal), no "tiene pantalla táctil":
// un portátil táctil camina con el teclado.
const esTactil = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * Lo que se ve del modo a pie (utils/modoSuelo.js): el aviso con su salida,
 * la ayuda de teclas en escritorio y el joystick en táctil. Vive dentro del
 * contenedor del mapa, como EstadoCargaMapa: es del mapa, no de la app.
 *
 * El motor existe mientras haya mapa y `habilitado` (fuera del modo dibujo):
 * él decide solo cuándo entra, al dejar la cámara al ras.
 */
export default function ControlesSuelo({ mapa, habilitado }) {
    const motorRef = useRef(null);
    const [activo, setActivo] = useState(false);

    useEffect(() => {
        if (!mapa || !habilitado) return undefined;
        const motor = crearModoSuelo(mapa);
        motorRef.current = motor;
        const quitar = motor.suscribir((e) => setActivo(e.activo));
        return () => {
            motor.destruir();
            quitar();
            motorRef.current = null;
        };
    }, [mapa, habilitado]);

    if (!activo) return null;
    const tactil = esTactil();
    return (
        <>
            <div className="suelo-aviso lq-enter" role="status">
                <IonIcon icon={walkOutline} aria-hidden="true" className="suelo-aviso__ic" />
                <span className="suelo-aviso__texto">
                    <span className="suelo-aviso__titulo">A pie</span>
                    {!tactil && (
                        <span className="suelo-aviso__ayuda">
                            WASD o flechas para caminar; Mayús para correr; arrastra para mirar; rueda para alejar la cámara
                        </span>
                    )}
                </span>
                <IonButton size="small" fill="clear" className="suelo-aviso__salir"
                    onClick={() => motorRef.current?.salir()} aria-label="Volver a la vista de mapa">
                    <IonIcon slot="icon-only" icon={exitOutline} />
                </IonButton>
            </div>
            {tactil && <Joystick motorRef={motorRef} />}
        </>
    );
}

/** Joystick virtual: a fondo corre (ver `joystick` en modoSuelo.js). */
function Joystick({ motorRef }) {
    const baseRef = useRef(null);
    const [pomo, setPomo] = useState({ x: 0, y: 0 });
    const idRef = useRef(null);

    const mover = (e) => {
        const r = baseRef.current.getBoundingClientRect();
        const radio = r.width / 2;
        let x = (e.clientX - (r.left + radio)) / radio;
        let y = (e.clientY - (r.top + radio)) / radio;
        const m = Math.hypot(x, y);
        if (m > 1) { x /= m; y /= m; }
        setPomo({ x, y });
        // Arriba en pantalla = adelante.
        motorRef.current?.joystick(x, -y);
    };
    const soltar = (e) => {
        if (e.pointerId !== idRef.current) return;
        idRef.current = null;
        setPomo({ x: 0, y: 0 });
        motorRef.current?.joystick(0, 0);
    };

    return (
        <div
            ref={baseRef}
            className="suelo-joystick"
            role="application"
            aria-label="Joystick para caminar"
            onPointerDown={(e) => {
                idRef.current = e.pointerId;
                e.currentTarget.setPointerCapture(e.pointerId);
                mover(e);
            }}
            onPointerMove={(e) => { if (e.pointerId === idRef.current) mover(e); }}
            onPointerUp={soltar}
            onPointerCancel={soltar}
        >
            <span
                className="suelo-joystick__pomo"
                style={{ left: `${50 + pomo.x * 32}%`, top: `${50 + pomo.y * 32}%` }}
            />
        </div>
    );
}
