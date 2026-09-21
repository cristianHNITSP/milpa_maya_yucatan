/**
 * La revisión de VARIOS candidatos del mismo producto, juntos — pedido
 * explícito: "una cosa es aprobar los links y otra por separado que se
 * modifiquen los cambios... una tabla comparativa para decir qué quiero
 * usar de cada tienda, y aparte qué tiendas sí saldrán".
 *
 * Reemplaza, para este caso (candidatos que YA sugieren un producto
 * existente), el "Revisar y aprobar" de uno en uno: antes, aprobar
 * CUALQUIER candidato agregaba SIEMPRE su tienda Y aplicaba sus specs a la
 * vez — dos decisiones distintas forzadas en una sola. Aquí son dos tabs:
 *
 *   "Tiendas"           — un checkbox por candidato: ¿se agrega como
 *                          tienda real (EnlaceProducto)? Nada más.
 *   "Especificaciones"  — una fila por campo, con lo que el producto tiene
 *                          AHORA y lo que trae cada candidato — un radio
 *                          por fila para elegir de dónde sale el valor
 *                          final. Marcar una tienda en la tab de al lado NO
 *                          decide esto, y elegir un valor aquí NO agrega
 *                          ninguna tienda sola.
 *
 * Los dos tabs comparten los MISMOS candidatos (checkbox y radios leen y
 * escriben el mismo estado) — es una sola decisión con dos vistas, no dos
 * formularios sueltos.
 *
 * Un solo "Guardar" al final manda las tres cosas juntas a
 * `comparar_y_aprobar_candidatos` (backend/app/catalogo/routes.py): los
 * campos elegidos, los candidatos a aprobar (tienda) y los candidatos a
 * descartar (revisados, sin tienda) — ver `compararYAprobarCandidatos` en
 * utils/catalogoAdmin.js.
 */
import { useMemo, useState } from 'react';
import { IonIcon } from '@ionic/react';
import SpringCheck from './bits/SpringCheck';
import RubberSegment from './bits/RubberSegment';
import { closeOutline, listOutline, storefrontOutline, swapHorizontalOutline } from 'ionicons/icons';
import { avisoOk, avisoError } from '../utils/avisos';
import { compararYAprobarCandidatos } from '../utils/catalogoAdmin';
import './TablaComparativaCandidatos.css';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import SlideCommit from './bits/SlideCommit';
import { Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';

const pesos = (n) => (n == null ? null : `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`);

// Campos con COLUMNA propia en ProductoCandidato — el resto solo puede
// venir de `specs_detectadas` (JSONB). Mismo recorte que ya usa el backend
// (`_CAMPOS_COLUMNA_CANDIDATO`, catalogo/routes.py) — duplicado aquí porque
// el frontend no importa nada del backend, mismo criterio que el resto del
// proyecto.
const valorDelCandidato = (candidato, clave) => {
    if (clave === 'marca') return candidato.marca;
    if (clave === 'modelo') return candidato.modelo;
    if (clave === 'precio_mxn') return candidato.precio_mxn;
    return candidato.specs_detectadas?.[clave] ?? null;
};

const formatea = (valor, campo) => {
    if (valor === null || valor === undefined || valor === '') return null;
    if (campo.tipo === 'toggle') return valor ? 'Sí' : 'No';
    if (campo.tipo === 'select') {
        const opcion = campo.opciones?.find((o) => o.valor === valor);
        return opcion?.label ?? valor;
    }
    if (campo.clave === 'precio_mxn') return pesos(valor);
    return String(valor);
};

const TablaComparativaCandidatos = ({
    producto, candidatos, tipoProducto, campos, onGuardado, onCerrar, abierto = true,
}) => {
    const [tab, setTab] = useState('tiendas');
    // id -> boolean. Arranca con TODOS marcados: son tiendas que de verdad
    // se encontraron, el caso normal es querer listarlas — desmarcar es la
    // excepción, no al revés.
    const [seleccion, setSeleccion] = useState(() => Object.fromEntries(candidatos.map((c) => [c.id, true])));
    // clave de campo -> 'actual' | id de candidato. Arranca en 'actual'
    // para todos: nada se sobreescribe solo con solo abrir la tabla.
    const [elegido, setElegido] = useState({});
    const [guardando, setGuardando] = useState(false);

    // Solo los campos donde AL MENOS UN candidato trajo algo — una fila
    // vacía en las 6 columnas no ayuda a comparar nada, solo alarga la
    // tabla. `clave`/`descontinuado` no son cosas que un candidato pueda
    // sugerir (una es la llave interna del catálogo, la otra un estado que
    // decide el técnico), así que se saltan aunque técnicamente tengan
    // columna.
    const filas = useMemo(() => campos.filter((c) => {
        if (c.clave === 'clave' || c.clave === 'descontinuado') return false;
        return candidatos.some((cand) => {
            const v = valorDelCandidato(cand, c.clave);
            return v !== null && v !== undefined && v !== '';
        });
    }), [campos, candidatos]);

    const alternarTienda = (id) => setSeleccion((s) => ({ ...s, [id]: !s[id] }));

    const guardar = async () => {
        setGuardando(true);
        try {
            const aprobar = candidatos.filter((c) => seleccion[c.id]).map((c) => c.id);
            const descartar = candidatos.filter((c) => !seleccion[c.id]).map((c) => c.id);
            const camposFinales = {};
            for (const [clave, valor] of Object.entries(elegido)) {
                if (valor === 'actual' || valor == null) continue;
                const candidato = candidatos.find((c) => String(c.id) === String(valor));
                if (!candidato) continue;
                camposFinales[clave] = valorDelCandidato(candidato, clave);
            }
            await compararYAprobarCandidatos(tipoProducto, producto.id, {
                campos: camposFinales, aprobar, descartar,
            });
            avisoOk(aprobar.length > 0
                ? `${aprobar.length} tienda${aprobar.length === 1 ? '' : 's'} agregada${aprobar.length === 1 ? '' : 's'}.`
                : 'Comparación guardada.');
            onGuardado?.();
        } catch (err) {
            avisoError(err, 'No se pudo guardar la comparación.');
            // Y al control, que sacude y dice "No se pudo" (SlideCommit).
            throw err;
        } finally {
            setGuardando(false);
        }
    };

    const nAprobar = candidatos.filter((c) => seleccion[c.id]).length;

    return (
        // Mismo envoltorio y misma animación (`grid-template-rows: 0fr → 1fr`)
        // que el resto de paneles desplegables de la app (.panel-edicion, ver
        // EditarUsuarioPanel.css): se cose a su fila con el filo de arriba,
        // sin esquinas redondeadas y sin flotar como tarjeta aparte.
        <div className={`panel-edicion${abierto ? ' panel-edicion--abierto' : ''}`}>
            <div className="panel-edicion__caja">
                <div className="panel-edicion__cuerpo tabla-comparativa">
                    <div className="tabla-comparativa__cabecera">
                        <RubberSegment
                            pestanas
                            ancho
                            aria-label="Qué comparar"
                            value={tab}
                            onChange={(v) => setTab(v)}
                            items={[
                                { value: 'tiendas', label: 'Tiendas', icon: <IonIcon icon={storefrontOutline} aria-hidden="true" /> },
                                { value: 'specs', label: 'Especificaciones', icon: <IonIcon icon={swapHorizontalOutline} aria-hidden="true" /> },
                            ]}
                        />
                        {onCerrar && (
                            <Boton variante="claro" tam="sm" icono={closeOutline} onClick={onCerrar} aria-label="Cerrar comparación" />
                        )}
                    </div>

            {tab === 'tiendas' ? (
                <div className="tabla-comparativa__tiendas">
                    <Nota className="tabla-comparativa__nota">
                        Marcadas, se agregan como tienda real. Sin marcar, el
                        candidato queda revisado pero no se lista dónde comprar.
                    </Nota>
                    {candidatos.map((c) => (
                        <Renglon key={c.id} lines="full">
                            <SpringCheck
                                slot="start"
                                checked={Boolean(seleccion[c.id])}
                                onIonChange={() => alternarTienda(c.id)}
                                aria-label={`Agregar ${c.tienda || c.titulo_pagina || 'esta tienda'} como tienda`}
                            />
                            <Rotulo className="ion-text-wrap">
                                {c.tienda || c.titulo_pagina || c.url}
                                <Nota className="ion-text-wrap" style={{ display: 'block' }}>
                                    {c.precio_mxn != null ? pesos(c.precio_mxn) : 'Sin precio'}
                                </Nota>
                                {/* Las tiendas que "Buscar más tiendas" le encontró
                                    y siguen activas van CON él al aprobarlo
                                    (`_enlaces_del_candidato`, catalogo/routes.py).
                                    Antes se quedaban en el candidato y el producto
                                    salía con una sola tienda; reportado: "solo me
                                    salía una fuente". Para dejar una fuera: darla
                                    de baja en "Tiendas" del candidato. */}
                                {(() => {
                                    const extra = (c.fuentes_adicionales || [])
                                        .filter((f) => f.activo !== false && !f.enlace_muerto_en && f.url && f.url !== c.url);
                                    if (!extra.length) return null;
                                    return (
                                        <Nota className="ion-text-wrap" style={{ display: 'block' }}>
                                            {`+ ${extra.length} tienda${extra.length === 1 ? '' : 's'} más: `}
                                            {extra.map((f) => `${f.tienda || f.etiqueta || f.url}${f.precio_mxn != null ? ` ${pesos(f.precio_mxn)}` : ''}`).join(' · ')}
                                        </Nota>
                                    );
                                })()}
                            </Rotulo>
                        </Renglon>
                    ))}
                </div>
            ) : (
                <div className="tabla-comparativa__scroll">
                    {/* Mismo criterio que la nota de "Tiendas": decir el
                        efecto de elegir aquí, no solo dejarlo implícito en
                        el radio. Marcar una tienda al lado NO decide esto
                        (ver el docstring de arriba) y eso es fácil de dar
                        por hecho al revés. */}
                    <Nota className="tabla-comparativa__nota">
                        Por cada dato, elige de dónde sale el valor final.
                        "Actual" deja lo que el producto ya tiene; lo demás
                        no cambia solo con marcar una tienda en la otra
                        pestaña.
                    </Nota>
                    {/* Grid con flex, NO una <table> real: cada fila necesita
                        su PROPIO grupo de radio (elegir el valor de "marca" es
                        independiente de elegir el de "precio"), y un
                        grupo entre <tr> y <td> es HTML inválido —
                        el navegador lo saca de la tabla entera (movido fuera
                        con "foster parenting"), rompiendo el layout. Esto
                        logra la misma cuadrícula con divs, sin ese problema. */}
                    <div
                        className="tabla-comparativa__grid"
                        style={{ '--n-columnas': candidatos.length + 2 }}
                    >
                        <div className="tabla-comparativa__fila tabla-comparativa__fila--cabecera">
                            <div className="tabla-comparativa__celda">Campo</div>
                            <div className="tabla-comparativa__celda">Actual</div>
                            {candidatos.map((c) => (
                                <div key={c.id} className="tabla-comparativa__celda">
                                    {c.tienda || c.titulo_pagina || `Candidato #${c.id}`}
                                </div>
                            ))}
                        </div>
                        {filas.map((campo) => {
                            const valorActual = producto[campo.clave];
                            return (
                                <GrupoRadio
                                    key={campo.clave}
                                    value={elegido[campo.clave] ?? 'actual'}
                                    onIonChange={(e) => setElegido((s) => ({ ...s, [campo.clave]: e.detail.value }))}
                                    className="tabla-comparativa__fila"
                                >
                                    <div className="tabla-comparativa__celda tabla-comparativa__celda--campo">
                                        {campo.label}
                                    </div>
                                    <div className="tabla-comparativa__celda">
                                        <OpcionRadio value="actual" aria-label={`Mantener ${campo.label.toLowerCase()} actual`} />
                                        <span>{formatea(valorActual, campo) ?? 'Sin dato'}</span>
                                    </div>
                                    {candidatos.map((c) => {
                                        const valor = valorDelCandidato(c, campo.clave);
                                        const texto = formatea(valor, campo);
                                        return (
                                            <div key={c.id} className="tabla-comparativa__celda">
                                                {texto !== null && (
                                                    <>
                                                        <OpcionRadio value={String(c.id)} aria-label={`Usar ${campo.label.toLowerCase()} de ${c.tienda || c.url}`} />
                                                        <span>{texto}</span>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })}
                                </GrupoRadio>
                            );
                        })}
                        {filas.length === 0 && (
                            <div className="tabla-comparativa__vacio">
                                <IonIcon icon={listOutline} aria-hidden="true" />
                                Ninguno de estos candidatos trajo specs para comparar — solo tienda y precio.
                            </div>
                        )}
                    </div>
                </div>
            )}

                    <div className="tabla-comparativa__pie">
                        <Nota>
                            Se actualiza el producto ya existente en el catálogo.
                            {' '}
                            {nAprobar} de {candidatos.length} tienda{candidatos.length === 1 ? '' : 's'} se agregar{nAprobar === 1 ? 'á' : 'án'}.
                        </Nota>
                        {/* "Guardar" a secas no decía QUÉ se guarda: un
                            producto REAL del catálogo, en uso, no un
                            borrador — reportado: "no se entiende si estoy
                            actualizando un producto o guardando tiendas".
                            Mismo criterio que ya tiene CatalogoItemPanel
                            para el alta nueva (`textoGuardar="Aprobar"`,
                            CandidatosPanel.jsx) — el botón dice la acción,
                            no el verbo genérico del formulario. Y se DESLIZA
                            (bits/SlideCommit): cambia un producto en uso, así
                            que pide un gesto deliberado, no un toque que se
                            escape, y dice en el propio control si salió. */}
<SlideCommit
                            label="Desliza para actualizar el producto"
                            doneLabel="Producto actualizado"
                            errorLabel="No se pudo actualizar"
                            disabled={guardando}
                            onConfirm={guardar}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TablaComparativaCandidatos;
