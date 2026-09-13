// Las rampas de INCLINACIÓN de cámara, y nada más.
//
// Este archivo nació como "todos los números de los árboles en un solo sitio"
// y acabó siendo lo contrario: 32 constantes de las que 29 no las importaba
// nadie, y varias CONTRADECÍAN a la que sí estaba en uso —
// `ZOOM_MINIMO_ARBOLES` valía 14.5 aquí y 13 en utils/arbolesDatos.js;
// `TOPE_ARBOLES`, 7500·1.8 aquí y 6000·1.8 allí. Cada una con su párrafo
// explicando por qué era ese valor y no otro, lo que las hacía parecer vivas.
// Eso no es un sitio único: es una trampa para quien edite el número
// equivocado y no entienda por qué no cambia nada. Se borraron las 29 (entre
// ellas todo el juego del sprite, que ya no existe: la banda lejana usa la
// copa de un solo lóbulo, ver utils/arbolesCapa3d.js).
//
// Los tres que quedan son los únicos con dos consumidores de verdad, y por
// eso siguen aquí y no dentro de uno de ellos: si cada capa tuviera su propia
// rampa, la escena se acostaría a trozos.
//
//   · utils/arbolesCapa3d.js::ajustarDetallePorInclinacion  (árboles)
//   · utils/infraCapa3d.js::ajustarVolumen                  (antenas, silos)
//   · components/MapView.jsx::alInclinar                    (edificios)
//
// Lo demás vive junto a la lógica que lo usa, que es donde se puede cambiar
// sin adivinar si alguien más lo lee.

// ── Rampa de volumen por inclinación ────────────────────────────────────
//
// Por debajo de este pitch (grados) la vista es de pájaro y el volumen se
// achata hacia el suelo: mirando en picado, un objeto de pie solo tapa lo que
// hay debajo y se lee peor que su propia huella.
export const PITCH_SIN_VOLUMEN = 10;

// Y a partir de aquí, volumen pleno. Entre los dos se interpola lineal, y
// cada capa anima ese factor con la misma curva cúbica.
export const PITCH_VOLUMEN_PLENO = 30;

// ── Desvanecido de la vegetación 3D por zoom ────────────────────────────
//
// Dónde termina el desvanecido: vegetación 3D en cero, manda el tinte plano
// del dosel. NO es un número inventado — es el zoom mínimo que Overture Maps
// documenta para su tileset de edificios ("el mínimo de zoom 10 se eligió
// porque los edificios no son útiles a zooms más bajos para la mayoría de los
// usos", docs.overturemaps.org/schema/reference/core/max_zoom/). Pedido
// explícito: que el límite de las copas sea el MISMO que ya usa Ciudad 3D
// para sus edificios, no uno propio inventado para árboles.
//
// El arranque del desvanecido es `ZOOM_MINIMO_ARBOLES` (utils/arbolesDatos.js,
// 13): de ahí hacia abajo el follaje se encoge en vez de desaparecer de
// golpe, que era lo reportado como "ya no permites a cierta altura nada de
// vegetación y eso está mal".
export const ZOOM_DESVANECE_ARBOLES = 10;
