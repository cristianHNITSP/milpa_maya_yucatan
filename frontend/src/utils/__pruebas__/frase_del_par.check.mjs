// El aviso de lo que pasó con el PAR (parcela + su cálculo).
//
// Los dos fallos que esta prueba fija salieron en una pasada real de
// navegador sobre la parcela "parcela tec":
//
//     1 «parcela tec» y su cálculo a la papelera.
//     1 «parcela tec» y su cálculo recuperada.
//
// Un contador delante de un nombre propio, y un participio femenino
// singular para un sujeto mixto ("la parcela Y su cálculo" → masculino
// plural). Ver utils/confirmarBorradoPar.js::fraseDeResultado.
import { fraseDeResultado } from '../confirmarBorradoPar.js';
import { enSingular } from '../accionMasiva.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const igual = (a, b) => assert(a === b, `\n  esperado: ${b}\n  obtenido: ${a}`);

// ── Una sola: el nombre, sin contador ───────────────────────────────────
igual(fraseDeResultado({
    verbo: 'a la papelera', cuantas: 1,
    singular: '«parcela tec»', plural: 'parcelas',
    pares: 0, parSingular: 'su cálculo', parPlural: 'sus cálculos',
}), '«parcela tec» a la papelera.');

// ── Una sola con su par: el participio concuerda en masculino plural ────
igual(fraseDeResultado({
    verbo: 'recuperada', verboPar: 'recuperados', cuantas: 1,
    singular: '«parcela tec»', plural: 'parcelas',
    pares: 1, parSingular: 'su cálculo', parPlural: 'sus cálculos',
}), '«parcela tec» y su cálculo recuperados.');

// Sin `verboPar` manda `verbo` — es lo correcto para una frase
// preposicional, que no concuerda con nada.
igual(fraseDeResultado({
    verbo: 'a la papelera', cuantas: 1,
    singular: '«parcela tec»', plural: 'parcelas',
    pares: 1, parSingular: 'su cálculo', parPlural: 'sus cálculos',
}), '«parcela tec» y su cálculo a la papelera.');

// ── Varias: ahí SÍ va el contador, y el par también se cuenta ───────────
igual(fraseDeResultado({
    verbo: 'borrada del todo', verboPar: 'borrados del todo', cuantas: 3,
    singular: '«x»', plural: 'parcelas',
    pares: 2, parSingular: 'su cálculo', parPlural: 'sus cálculos',
}), '3 parcelas y sus cálculos borrados del todo.');

// El par puede ser MENOS que lo principal: tres parcelas de las que solo
// una tenía cálculo. El servidor devuelve el conteo exacto justo para no
// mentir aquí (ver `_dar_de_baja_parcela`).
igual(fraseDeResultado({
    verbo: 'a la papelera', cuantas: 3,
    singular: '«x»', plural: 'parcelas',
    pares: 1, parSingular: 'su cálculo', parPlural: 'sus cálculos',
}), '3 parcelas y su cálculo a la papelera.');

// Y cero pares no nombra al par: pedir "y su cálculo" no garantiza que
// hubiera cálculo que llevarse.
igual(fraseDeResultado({
    verbo: 'recuperadas', cuantas: 2,
    singular: '«x»', plural: 'parcelas',
    pares: 0, parSingular: 'su cálculo', parPlural: 'sus cálculos',
}), '2 parcelas recuperadas.');

// ── Y el aviso de las acciones MASIVAS ──────────────────────────────────
//
// Mismo fallo, otro sitio: el masivo decía «1 eliminadas.» porque el
// participio llega en plural y con uno nadie lo bajaba a singular. Visto
// tal cual en el navegador, seleccionando una sola parcela.
// Ver utils/accionMasiva.js::enSingular.
igual(enSingular('eliminadas'), 'eliminada');
igual(enSingular('eliminados'), 'eliminado');
igual(enSingular('restaurados'), 'restaurado');
igual(enSingular('descartados'), 'descartado');
// Solo la PRIMERA palabra, que es la que concuerda.
igual(enSingular('eliminados permanentemente'), 'eliminado permanentemente');
igual(enSingular('eliminadas permanentemente'), 'eliminada permanentemente');
// Y con el conteo del par pegado detrás, que es como lo arman los seis
// masivos de parcelas/proyectos.
igual(enSingular('restauradas, con 2 cálculos'), 'restaurada, con 2 cálculos');
igual(enSingular('borradas del todo, con 1 cálculo'), 'borrada del todo, con 1 cálculo');
// Lo que ya está en singular no se toca.
igual(enSingular('eliminada'), 'eliminada');

console.log('OK frase_del_par: 6 casos + 9 de participio masivo');
