/**
 * "Nueva parcela": ir al mapa en modo de trazado. Un solo sitio para el «+»
 * del Dock (MainTabs) y cualquier otro botón que lo pida.
 *
 * Si la ubicación ya está concedida, el mapa arranca ahí. No se PIDE aquí:
 * el permiso se pide en su tarjeta, con su explicación; robarle el diálogo a
 * un botón de "Nueva parcela" es justo lo que hace que la gente diga que no.
 * Sin permiso, se sigue igual que siempre.
 */
import { ESTADO, consultarPermiso, ubicacionActual } from './permisoUbicacion';
import { pedirModoDibujo } from './parcelasGuardadas';

export async function arrancarNuevaParcela(router) {
    let centro = null;
    if (await consultarPermiso() === ESTADO.CONCEDIDO) {
        // Con TOPE: `getCurrentPosition` puede tardar sus buenos segundos con
        // el GPS frío o bajo techo, y esto está en el camino de un botón. La
        // ubicación es una comodidad —centra el mapa—, no un requisito.
        centro = await Promise.race([
            ubicacionActual(),
            new Promise((r) => setTimeout(() => r(null), 2500)),
        ]);
    }
    pedirModoDibujo(centro);
    // 'forward', no 'root'/'replace': con esa tripleta el StackManager de
    // Ionic no intercambia la página visible del outlet y
    // `useIonViewWillEnter` de MapPage nunca dispara — ver el comentario
    // grande en MecateCard.jsx::irAEditar, mismo bug, mismo arreglo.
    router.push('/map', 'forward');
}
