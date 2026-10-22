"""Texto del manual. Cada afirmación sale del código de la app Ionic
(frontend/src) o de los catálogos de la base, no de memoria."""


def escribir(m):
    # ── 1 ────────────────────────────────────────────────────────────────
    m.capitulo("Introducción")
    m.seccion("¿Qué es SIMDES?")
    m.parrafo("SIMDES es una aplicación para dimensionar sistemas de riego solar fotovoltaico en "
              "milpas mayas de Yucatán. Marcas tu parcela en el mapa, dices qué siembras y cómo lo "
              "riegas, señalas dónde está tu pozo, y la aplicación calcula cuánta agua necesita cada "
              "día, contra qué altura empuja la bomba, cuántos paneles hacen falta, qué equipos del "
              "catálogo cumplen, cuánto puede costar y a qué horas conviene regar.")
    m.parrafo("SIMDES dimensiona y propone. No controla ni vigila equipos ya instalados: no recibe "
              "datos de bombas ni de paneles en operación.")
    m.parrafo("Después de entrar, la aplicación abre en el mapa:")
    m.imagen("la pantalla del mapa al entrar a la aplicación", captura="mapa-al-entrar.png", ancho_mm=185.9,
             pie="Mapa al entrar a la aplicación.")

    m.seccion("Cómo leer este manual")
    m.parrafo("Los capítulos siguen el orden en que se usa la aplicación: entrar, moverse por ella, "
              "usar el mapa, marcar una parcela, registrarla, calcular su sistema de riego, generar "
              "su documento y revisar el resumen. Al final están las preferencias, el trabajo sin "
              "internet, el panel de administración, las guías que te acompañan dentro de la "
              "aplicación (capítulo 15) y una lista de mensajes con lo que conviene hacer.")
    m.parrafo("Los nombres de botones, pestañas y pantallas van en **negrita**, escritos tal como "
              "aparecen en la aplicación. Cada imagen va justo después del párrafo que la anuncia.")

    m.seccion("Accesos y permisos de los roles")
    m.parrafo("Lo que ves depende del tipo de cuenta con la que entras:")
    m.tabla(["Tipo de cuenta", "Dónde abre", "Qué puede hacer"], [
        ["Sin cuenta (invitado)", "Mapa",
         "Ver el mapa, marcar **una** parcela, calcular su sistema de riego y generar su documento. "
         "No guarda propuestas y no tiene Mi Resumen, Mi perfil ni notificaciones."],
        ["Agricultor", "Mapa",
         "Todo lo anterior, con hasta 6 parcelas o proyectos dimensionados en el piloto, "
         "propuestas guardadas, documentos, resumen y perfil."],
        ["Técnico", "Dashboard",
         "Todo lo del agricultor, más el panel de **Administración** (operación, usuarios, "
         "catálogo, candidatos, agronomía y auditoría) y la pestaña **Alertas** de Mi Resumen."],
        ["Administrador y super administrador", "Panel interno",
         "Entran directo al panel web interno de administración, fuera de esta aplicación."],
        ["Sin rol asignado", "Mapa",
         "La cuenta existe pero no tiene permisos de trabajo. Un administrador tiene que asignarle un rol."],
    ], [40, 25, 120])

    m.seccion("Palabras que usa la aplicación")
    m.tabla(["Palabra", "Qué significa"], [
        ["Mecate", "Cuadro de tierra de 20 × 20 m (400 m²). Es la unidad con la que se marca y se "
                   "reparte la parcela. Un mecate se puede partir en partes más chicas."],
        ["Zona de riego", "Los mecates que riega un mismo pozo con su bomba y sus paneles. Una parcela "
                          "puede tener varias zonas y cada una se calcula como un sistema aparte."],
        ["Déficit hídrico", "El agua al día que el cultivo necesita y la lluvia no alcanza a dar, en m³/día."],
        ["CDT", "Carga dinámica total: la altura contra la que empuja la bomba, sumando la profundidad "
                "del agua, lo que se pierde en la tubería y la presión que pide el riego, en metros."],
        ["HSP", "Horas solares pico: las horas de sol de un día contadas como si el sol diera a pleno."],
        ["kWp", "Potencia de los paneles en condiciones de prueba."],
        ["Caudal", "El agua que da la bomba, en m³/h."],
        ["Kc y ET0", "ET0 es el agua que el clima evapora al día de un pasto bien regado. Kc es cuánta "
                     "agua gasta tu cultivo comparado con ese pasto. Kc × ET0 es el agua a reponer, y "
                     "de ahí sale el tamaño de la bomba y de los paneles."],
        ["Tubería y manguera", "**Tubería** (PVC): lleva el agua del pozo hasta la orilla de cada bloque "
                               "de mecates. **Manguera**: reparte el agua entre los mecates, ya dentro del "
                               "bloque. Se compran aparte."],
        ["Cinta y goteros", "En goteo, la cinta es la manguera delgada que va a lo largo de cada hilera; "
                            "trae un gotero cada tantos centímetros. Esa separación cambia el agua que "
                            "pasa por la cinta, y entra en el cálculo."],
        ["Temporada de siembra", "Cuándo siembras: con las lluvias (temporal) o en secas, con riego "
                                 "(otoño-invierno). **No sé / todo el año** calcula para la siembra más "
                                 "exigente del año."],
        ["Nivel freático", "La profundidad a la que está el agua bajo tierra."],
        ["Prudente y optimista", "Los dos juegos de supuestos con que se calcula todo. **Prudente**: poca "
                                 "lluvia aprovechable y paneles con polvo; sale un sistema con margen. "
                                 "**Optimista**: los supuestos del estudio de Valladolid, con más lluvia "
                                 "útil y paneles limpios; sale más barato y con menos margen."],
        ["Cálculo sin guardar", "El resultado de **Calcular** que todavía no es una propuesta. Se "
                                "conserva aunque cierres la ventana."],
        ["Propuesta", "El cálculo guardado de una parcela. Con ella se generan los documentos PDF."],
    ], [38, 147])

    m.seccion("En qué aparatos funciona")
    m.parrafo("SIMDES funciona en el navegador, en Android y en iOS. En un teléfono las pestañas van "
              "en una barra abajo; en una pantalla ancha van en un raíl a la izquierda. Los controles "
              "toman el aspecto propio de cada sistema, pero están en los mismos lugares y hacen lo "
              "mismo.")

    # ── 2 ────────────────────────────────────────────────────────────────
    m.capitulo("Entrar a la aplicación")
    m.seccion("La pantalla de acceso")
    m.parrafo("Sin una sesión abierta, la aplicación muestra la pantalla de acceso con el logotipo "
              "del CICY, la marca SIMDES y tres caminos: entrar con tu cuenta, entrar sin cuenta o "
              "crear una cuenta:")
    m.imagen("la pantalla de acceso", captura="pantalla-acceso.png", ancho_mm=182.7)

    m.seccion("Entrar con tu cuenta")
    m.pasos([
        "Escribe tu correo o tu nombre de usuario en **Correo o usuario**.",
        "Escribe tu contraseña en **Contraseña**. El ojo de la derecha la muestra o la oculta.",
        "Deja marcado **Mantener sesión iniciada** si el aparato es tuyo.",
        "Toca **Entrar**.",
    ])
    m.parrafo("Con **Mantener sesión iniciada** marcado, la sesión dura 90 días. Sin marcar dura un "
              "día y se borra al cerrar el navegador: es la opción para una computadora compartida.")
    m.parrafo("Si falta un dato, la pantalla lo dice debajo de los campos, y lo mismo si el correo o "
              "la contraseña no coinciden:")
    m.imagen("el mensaje de error al entrar", captura="error-al-entrar.png", ancho_mm=185.9)
    m.parrafo("La pantalla a la que llegas depende de tu tipo de cuenta (sección 1.3).")

    m.seccion("Entrar sin cuenta")
    m.parrafo("**Entrar sin cuenta** abre la aplicación en modo invitado. Puedes marcar una parcela, "
              "calcular su sistema de riego y generar su documento. Lo que no puedes es guardar "
              "propuestas ni tener más de una parcela.")
    m.lista([
        "Mi Resumen, Mi perfil y las notificaciones muestran **Necesitas una cuenta**, con el botón **Entrar con mi cuenta**.",
        "Si pasas 5 horas sin usar la aplicación, la sesión se cierra; al volver en el mismo navegador se reabre con la misma parcela.",
        "Lo que hiciste se conserva 30 días, para que puedas pasarlo a una cuenta.",
    ])

    m.seccion("Crear una cuenta")
    m.parrafo("Toca **¿No tienes cuenta? Crear una**. Se abre el formulario de registro:")
    m.imagen("el formulario Crear cuenta", captura="crear-cuenta.png", ancho_mm=184.8,
             pie="Formulario para crear cuenta.")
    m.pasos([
        "Escribe tu **Nombre**. Los apellidos son opcionales.",
        "Escribe tu **Correo**.",
        "Escribe una **Contraseña** de al menos 8 caracteres y repítela en **Repite la contraseña**.",
        "Marca **Acepto que se guarden mis parcelas y mis datos de contacto para calcular mis propuestas de riego**.",
        "Toca **Crear cuenta**.",
    ])
    m.parrafo("Si algo no está bien, el formulario lo dice antes de enviar:")
    m.tabla(["Mensaje", "Qué hacer"], [
        ["Escribe tu nombre.", "El nombre es obligatorio."],
        ["Ese correo no parece completo.", "Revisa que lleve arroba y dominio, por ejemplo nombre@correo.com."],
        ["La contraseña necesita al menos 8 caracteres.", "Usa una contraseña más larga (máximo 128)."],
        ["Las dos contraseñas no coinciden.", "Escribe la misma en los dos campos."],
        ["Para crear una cuenta hay que aceptar el uso de tus datos.", "Marca la casilla de consentimiento, o entra sin cuenta."],
    ], [75, 110])
    m.parrafo("**Ya tengo cuenta**, arriba del formulario, vuelve a la pantalla de acceso.")

    m.seccion("Pasar tu trabajo de invitado a una cuenta")
    m.parrafo("Cuando un invitado genera su documento aparece el aviso **Guarda lo que acabas de "
              "hacer**, con **Crear mi cuenta** y **Ahora no**:")
    m.imagen("el aviso Guarda lo que acabas de hacer", captura="aviso-guarda.png", ancho_mm=185.9,
             pie="Aviso «Guarda lo que acabas de hacer».")
    m.parrafo("Al crear la cuenta desde ahí, la parcela y su cálculo pasan tal como están a tu "
              "cuenta nueva: no hay que volver a marcar ni a calcular. El mismo camino está en la "
              "campana de avisos, en el paso **Crea una cuenta y no pierdas tu parcela**.")
    m.nota("No cierres la sesión de invitado antes de registrarte: la cuenta se crea sobre esa "
           "sesión y así conserva la parcela.")

    m.seccion("Permiso de ubicación")
    m.parrafo("La primera vez la aplicación pregunta **¿En qué municipio estás?**. Con tu ubicación "
              "llena tu municipio, abre el mapa cerca de ti y enseña el clima de tu zona:")
    m.imagen("el aviso ¿En qué municipio estás?", captura="aviso-municipio.png", ancho_mm=185.9,
             pie="Aviso «¿En qué municipio estás?».")
    m.lista([
        "**Usar mi ubicación** pide el permiso al aparato.",
        "**Elegir mi municipio** abre la lista de municipios de Yucatán.",
        "**Ahora no** sigue sin ubicación: puedes buscar el lugar en el mapa y marcar las esquinas a mano.",
    ])
    m.parrafo("Si negaste el permiso antes, el aviso explica dónde cambiarlo: en el navegador, desde "
              "el candado de la barra de direcciones; en el teléfono, desde sus ajustes. Si el permiso "
              "está dado pero no llega ninguna posición, aparece **Tu aparato no dio la ubicación** con "
              "**Intentar otra vez**.")

    m.seccion("Mantenimiento")
    m.parrafo("Antes de un mantenimiento programado aparece un aviso con la cuenta atrás en segundos: \"Guarda lo que "
              "estés haciendo. La aplicación se recargará sola cuando empiece.\" Durante el "
              "mantenimiento la aplicación muestra **Estamos en mantenimiento** con el botón "
              "**Reintentar ahora**:")
    m.imagen("la pantalla Estamos en mantenimiento", "recorte")

    # ── 3 ────────────────────────────────────────────────────────────────
    m.capitulo("Moverse por la aplicación")
    m.seccion("Pestañas (Dock)")
    m.tabla(["Pestaña", "Para qué sirve"], [
        ["Mapa", "Explorar Yucatán, consultar datos del terreno y marcar parcelas nuevas."],
        ["Mis Parcelas", "Ver, calcular, editar y eliminar tus parcelas."],
        ["Mi Resumen", "Tus cifras, tus proyectos, el clima de tu municipio y tus documentos."],
        ["Dashboard", "Panel de administración. Solo aparece para el técnico."],
        ["Mi perfil", "Tus datos, tu contraseña y tus sesiones abiertas."],
    ], [40, 145])
    m.parrafo("En el teléfono las pestañas van en la barra de abajo:")
    m.imagen("la barra de pestañas en el teléfono", captura="pestanas-telefono.png", ancho_mm=73.2)
    m.parrafo("En una pantalla ancha van en el raíl de la izquierda. Abajo del raíl están la campana "
              "de **Avisos**, el engranaje de **Preferencias** y **Mi perfil**:")
    m.imagen("el raíl lateral en escritorio", captura="rail-escritorio.png", ancho_mm=57.7)

    m.seccion("La barra superior")
    m.parrafo("En el teléfono, cada pantalla tiene arriba su título, la campana de avisos con el "
              "número de avisos sin leer y un menú de avatar. En el Mapa hay además una lupa "
              "para buscar lugares:")
    m.imagen("la barra superior con la campana y el menú", captura="barra-superior.png", ancho_mm=90.9)
    m.parrafo("El menú cumple la función de abrir un «Submenú de preferencias»:")
    m.imagen("el submenú de preferencias", captura="submenu-preferencias.png", ancho_mm=90.3)

    m.seccion("Actualizar una lista")
    m.parrafo("En Mis Parcelas, Mi Resumen y Administración puedes jalar la lista hacia abajo para "
              "actualizarla. El indicador dice **Desliza para actualizar** y, al pasar el punto, "
              "**Sigue para actualizar**.")

    m.seccion("Avisos")
    m.parrafo("La campana abre el panel de **Avisos**. Los avisos se agrupan por tipo:")
    m.imagen("el panel de Avisos")
    m.tabla(["Grupo", "Qué avisa"], [
        ["Parcelas", "Propuestas nuevas o actualizadas. Las que no has visto llevan la etiqueta **Nuevo**."],
        ["Reportes", "Documentos PDF: **Preparando tu propuesta**, **Tu propuesta está lista** o "
                     "**No se pudo generar la propuesta**, con **Volver a generar**. El documento de una "
                     "sola zona lleva la etiqueta **Zona N**."],
        ["Sin conexión", "Descargas para trabajar sin internet que ya tienen una versión nueva."],
        ["Primeros pasos", "**Agrega tu municipio**, **Completa tu información** y **Dimensiona tu "
                           "primera parcela**. Al invitado: **Crea una cuenta y no pierdas tu parcela**."],
    ], [35, 150])
    m.parrafo("**Ver todas las notificaciones** abre la página con todas, en páginas. Sin avisos, el "
              "panel dice **Todavía no tienes avisos**.")
    m.subtitulo("Los avisos de arriba")
    m.parrafo("Lo que acaba de pasar (por ejemplo, \"Datos del punto copiados\") sale en un "
              "aviso corto arriba de la pantalla, a veces con la carita de la hoja que acompaña las "
              "guías. Se va solo; para quitarlo antes, deslízalo hacia arriba:")
    m.imagen("un aviso arriba de la pantalla con Deshacer", "recorte")
    m.parrafo("Si el aviso trae **Deshacer** (por ejemplo, al mandar una parcela a la papelera), una "
              "barra debajo enseña cuánto tiempo queda para arrepentirte.")

    m.seccion("Salir de una pantalla con cambios")
    m.parrafo("Si sales de una pantalla con cambios sin guardar, la aplicación pregunta antes de "
              "perderlos. En Mi perfil, por ejemplo, ofrece **Seguir editando** y **Descartar**:")
    m.imagen("el aviso de cambios sin guardar", "recorte")

    # ── 4 ────────────────────────────────────────────────────────────────
    m.capitulo("El mapa")
    m.seccion("Vista general")
    m.parrafo("El mapa muestra el estado de Yucatán en relieve e inclinado. Abre donde lo dejaste la "
              "última vez; si es la primera, sobre tu municipio o sobre todo el estado. No se puede "
              "salir de los límites de Yucatán:")
    m.imagen("el mapa con sus controles")
    m.parrafo("Los controles van en una columna a la derecha. Si la pantalla no alcanza para todos, "
              "los que no caben pasan al botón de tres rayas (**Más controles**), al final de la "
              "columna. Las tarjetas que aparecen sobre el mapa no se enciman: si una tapa a otra, "
              "se retira la más antigua.")

    m.seccion("Buscar un lugar")
    m.pasos([
        "Toca la lupa (arriba en el teléfono, o **Buscar lugar** en los controles del mapa).",
        "Escribe un municipio, pueblo, comisaría o unas coordenadas.",
        "Toca el resultado. El mapa viaja hasta ese punto.",
    ])
    m.parrafo("Las búsquedas recientes quedan en la lista para volver a usarlas:")
    m.imagen("el buscador de lugares", "media")

    m.seccion("Tipos de mapa")
    m.parrafo("Los botones de tipo de mapa cambian el fondo:")
    m.imagen("los botones Ver satélite, Ver topográfico y Ver ciudad 3D", "recorte")
    m.lista([
        "**Ver satélite**: la foto satelital, con el mayor detalle que exista para cada lugar. Las "
        "zonas que ya miraste se guardan en el aparato y se siguen viendo sin internet; si te "
        "acercas más de lo guardado, se amplía la foto que hay.",
        "**Ver topográfico**: el mapa con curvas de nivel.",
        "**Ver ciudad 3D**: edificios, calles y agua en tres dimensiones, con muelles, malecones, "
        "andadores y plazas.",
    ])
    m.parrafo("Si el servidor no tiene los datos de Ciudad 3D en ese momento, su botón se apaga y "
              "el mapa avisa: \"Ciudad 3D no está disponible ahora mismo. Se muestra Satélite.\"")

    m.seccion("Vegetación")
    m.parrafo("El botón de la hoja muestra u oculta la vegetación: la altura de los árboles, pintada "
              "por colores, con su referencia de color abajo:")
    m.imagen("el mapa con la vegetación y su referencia")
    m.parrafo("Al acercarte, las copas de los árboles se ven en tres dimensiones (**Árboles 3D**). "
              "Los ajustes del mapa dicen si el servidor tiene este dato (sección 13.1).")

    m.seccion("Capas de datos")
    m.parrafo("El botón **Capas de datos** abre la lista de datos que se pueden pintar sobre el mapa:")
    m.imagen("la lista Capas de datos", "media")
    m.tabla(["Capa", "Unidad", "Para qué sirve"], [
        ["Aptitud agrícola", "0–100", "Qué tan buena es la tierra para sembrar."],
        ["Irradiación solar", "HSP/día", "Cuánto sol hay para los paneles."],
        ["Precipitación", "mm/mes", "Cuánto llueve."],
        ["Evapotranspiración (ET0)", "mm/mes", "Cuánta agua se evapora."],
        ["Evaporación", "mm/mes", "Evaporación medida en las estaciones."],
        ["Nivel freático", "m de profundidad", "A qué profundidad está el agua."],
    ], [50, 35, 100])
    m.parrafo("Con una capa puesta, la misma lista ofrece **Subir opacidad**, **Bajar opacidad** y "
              "**Quitar la capa**. La referencia de color se puede plegar y desplegar:")
    m.imagen("una capa de datos puesta con su referencia de color")

    m.seccion("Datos de un punto")
    m.parrafo("Toca cualquier punto del mapa. Abajo aparecen chips con sus coordenadas, la altura de "
              "la vegetación, el valor de la capa de datos puesta y el lugar más cercano:")
    m.imagen("los chips con los datos del punto", "recorte")
    m.parrafo("Desde ahí puedes copiar los datos (\"Datos del punto copiados\") o compartirlos, si "
              "el aparato lo permite.")

    m.seccion("Tus parcelas en el mapa")
    m.parrafo("El botón **Mis parcelas**, en la columna de la derecha, enseña dónde están tus "
              "parcelas. Al tocarlo aparece la lista de las más cercanas, con su municipio y a "
              "cuántos kilómetros están; con varias, **Ver todas en el mapa** las encuadra juntas:")
    m.imagen("la lista Tus parcelas desde el botón Mis parcelas", "media")
    m.parrafo("Al tocar una parcela en el mapa, unas esquinas se cierran sobre ella, su contorno se "
              "dibuja y arriba aparece una etiqueta con su nombre y sus hectáreas. La tarjeta de "
              "abajo dice si ya está calculada y trae **Ver más información**, que abre su detalle "
              "(capítulo 8):")
    m.imagen("una parcela seleccionada con su etiqueta y su tarjeta")

    m.seccion("Créditos y fallos del mapa")
    m.parrafo("El botón de información, abajo a la izquierda, abre los créditos de los datos abiertos "
              "y del software con que se construye el mapa. Si el navegador descarta el dibujo del "
              "mapa, aparece \"El navegador se llevó el dibujo del mapa.\" con **Volver a cargar el mapa**.")

    # ── 5 ────────────────────────────────────────────────────────────────
    m.capitulo("Marcar una parcela")
    m.seccion("Empezar a marcar")
    m.parrafo("Toca **Marcar parcela** en el mapa, o el botón **+** de Mis Parcelas. Abajo aparece el "
              "panel de trazado, que va diciendo qué falta:")
    m.imagen("el panel de trazado al empezar", "recorte")
    m.parrafo("Si todavía no tienes parcelas, una guía con una mano te enseña a marcarla paso a paso "
              "(sección 15.2). Para verla otra vez, toca **¿Cómo se marca? Ver el tutorial** en el "
              "panel, o **Guíame paso a paso** en el foco de consejos.")

    m.seccion("Trazar a mano")
    m.pasos([
        "Toca el mapa en cada esquina de tu parcela, en orden.",
        "Con tres esquinas o más, el panel muestra la superficie en mecates y en hectáreas.",
        "Toca la primera esquina, o **Unir el trazo**, para cerrar la figura.",
    ])
    m.imagen("un trazo con sus esquinas y la superficie")
    m.parrafo("El trazo se revisa mientras lo haces:")
    m.tabla(["Mensaje", "Qué pasa y qué hacer"], [
        ["El contorno se cruza", "Dos lados se cruzan. Deshaz la última esquina y colócala en otro sitio."],
        ["Área demasiado grande", "Pasa de 2,500 mecates. Traza una parcela más chica."],
        ["Toca un punto dentro del estado de Yucatán.", "La esquina cayó fuera del estado."],
        ["Ahí no se puede sembrar. Toca un punto de tierra firme.", "La esquina cayó sobre agua."],
        ["El suelo está inundado y es zona protegida.", "Manglar: busca tierra firme."],
        ["El suelo se inunda y no sirve para milpa.", "Humedal: busca tierra firme."],
    ], [75, 110])

    m.seccion("Usar un tamaño predefinido")
    m.parrafo("Antes de tocar la primera esquina, **Tamaño** ofrece parcelas rectangulares ya hechas: "
              "1, 2, 4, 6, 8, 10, 12, 12.5 o 16 mecates. Elige uno y toca el mapa donde quieras "
              "colocarlo. **Trazar a mano** quita el tamaño elegido:")
    m.imagen("la lista Tamaño de la parcela", "media")

    m.seccion("Corregir el trazo")
    m.parrafo("Los botones de deshacer y rehacer quitan o devuelven la última esquina. Con el trazo "
              "cerrado, el botón de editar abre **Editar el trazo**:")
    m.imagen("la lista Editar el trazo", "recorte")
    m.lista([
        "**Mover**: arrastra la parcela entera a otro sitio.",
        "**Rotar**: gira la parcela.",
        "**Ajustar rejilla**: gira la cuadrícula de mecates para que se acomode a la forma del "
        "trazo. Aparecen el **ajuste automático** y un **ángulo aleatorio (experimental)**.",
    ])
    m.parrafo("Cada modo se termina con el botón de palomita (**Listo**):")
    m.imagen("el trazo con la rejilla en ajuste")

    m.seccion("Pasar al registro")
    m.parrafo("Con el trazo cerrado y válido, toca **Dimensionar**. Se abre el registro de la parcela "
              "(capítulo 6). **Salir** abandona el trazado.")

    # ── 6 ────────────────────────────────────────────────────────────────
    m.capitulo("Registrar la parcela")
    m.seccion("Los cinco pasos")
    m.parrafo("El registro es una ventana de cinco pasos con una barra de avance arriba: **Lo que "
              "marcaste**, **Qué siembras**, **Cómo riegas**, **Marca tu pozo** (opcional) y **Datos "
              "de la parcela**. **Atrás** vuelve al paso anterior y **Continuar** pasa al siguiente. "
              "Si todavía no se puede seguir, debajo del botón se dice por qué: por ejemplo, \"Asigna "
              "al menos un cultivo para continuar\".")

    m.seccion("Paso 1: Lo que marcaste")
    m.parrafo("Muestra la **Superficie** en mecates, a cuánto **Equivale** en hectáreas y cuántas "
              "**Esquinas marcadas** tiene. Debajo, un dibujo explica cómo riega un sistema solar: el "
              "sol da en los paneles, los paneles mueven la bomba del pozo y la bomba sube el agua a "
              "las mangueras:")
    m.imagen("el paso 1, Lo que marcaste")

    m.seccion("Paso 2: Qué siembras")
    m.parrafo("Aquí repartes qué se siembra en cada mecate. Abajo del mapa está la paleta de cultivos, "
              "cada uno con su color y su icono: Calabaza, Chile habanero, Frijol, Frutales, Hortalizas, "
              "Maíz / Milpa, Pastizal y **Sin usar**:")
    m.imagen("el paso 2 con mecates pintados")
    m.pasos([
        "Toca un cultivo de la paleta.",
        "Toca o arrastra sobre los cuadros del mapa para pintarlos con ese cultivo.",
        "Toca el mismo cultivo otra vez para soltarlo.",
    ])
    m.parrafo("En una pantalla táctil, un dedo pinta, dos dedos mueven y giran el mapa, y mantener "
              "presionado un mecate abre sus acciones. Con el ratón, el mapa se mueve como siempre.")
    m.parrafo("El chip de avance dice **Faltan N mecates por repartir** o **Ya repartiste todos los "
              "mecates de tu parcela**, y debajo cuántos m² llevas repartidos. En **Ya repartido**, "
              "tocar un cultivo lo quita de todos sus mecates.")
    m.subtitulo("Partir un mecate")
    m.parrafo("Sin cultivo en la mano, toca un mecate: se marca y muestra sus medidas. **Partir** "
              "ofrece **En 4 (cuadro)**, **A la mitad ↕**, **A la mitad ↔**, **En 4 franjas ↕**, **En 4 "
              "franjas ↔** y **En 16 (cuadrícula)**. **Quitar** suelta la selección:")
    m.imagen("el menú Partir este mecate", "media")
    m.subtitulo("Otros controles del paso")
    m.lista([
        "**Bloquear la cámara mientras pintas**: el mapa no se mueve al arrastrar el dedo.",
        "**Ver foto satelital** o **Ver edificios 3D**: cambia el fondo sin salir del paso.",
        "Deshacer y rehacer el último cambio.",
        "**Ajustar rejilla**: igual que en el trazado (sección 5.5).",
    ])
    m.parrafo("Si el borde del trazo deja tierra que ningún mecate cubre, el paso lo avisa con los m² "
              "que quedan fuera. Si pasa de la cuarta parte de la parcela, recomienda ajustar la rejilla.")

    m.seccion("Paso 3: Cómo riegas")
    m.parrafo("Un dibujo compara la aspersión, que moja toda la tierra, con el goteo, que moja una "
              "franja a lo largo de cada manguera. El mapa enseña qué método lleva cada cultivo:")
    m.imagen("el paso 3, Cómo riegas")
    m.lista([
        "Con **Regar todos los cultivos igual** marcado, elige un solo método en **Con qué se riega "
        "todo**: Aspersión, Goteo, Microaspersión o Manual.",
        "Desmarcado, aparece **Cómo riegas cada cultivo** para elegir un método por cultivo. Con "
        "dos métodos el riego tarda más, porque los turnos van uno tras otro.",
    ])
    m.parrafo("Si algún cultivo va por goteo, aparece **¿Cada cuánto trae goteros tu manguera?**. "
              "Elige la separación que tiene tu manguera o **Todavía no lo sé**, que usa la cinta más "
              "común y lo dice en la propuesta:")
    m.imagen("la pregunta ¿Cada cuánto trae goteros tu manguera?", "media")
    m.parrafo("Al tocar **Continuar**, la aplicación confirma **¿Ya terminaste de elegir el riego?**, "
              "porque de eso depende la presión y el equipo. **Revisar de nuevo** se queda en el paso.")

    m.seccion("Paso 4: Marca tu pozo")
    m.parrafo("Este paso es opcional, pero sin pozo el cálculo usa una tubería de referencia y no la "
              "de tu terreno. Toca el mapa donde está tu pozo, dentro o fuera del trazo:")
    m.imagen("el paso 4 con el pozo marcado y el recuadro del equipo")
    m.parrafo("El recuadro punteado es el espacio que hay que dejar libre para los paneles y el "
              "equipo. Los paneles no se ponen sobre mecates sembrados, porque les darían sombra: si "
              "el pozo cae sobre siembra, el equipo se corre a la tierra libre más cercana. El paso "
              "dice cuántos metros de tubería hay hasta el trazo, medidos en escuadra, como se abre "
              "una zanja.")
    m.subtitulo("Si el punto no sirve")
    m.tabla(["Aviso", "Qué hacer"], [
        ["Fuera de Yucatán, agua, manglar o humedal", "Toca un punto de tierra firme."],
        ["Ese punto cae sobre un mecate con cultivo asignado.", "**Elegir otro punto**, o **Mi pozo sí está ahí** si de verdad está ahí."],
        ["Ese hueco alcanza para unos N de los M paneles…", "Prueba un punto con más espacio libre alrededor."],
        ["El pozo de la Zona N queda a X m de tubería del primer mecate sembrado.",
         "Aviso, no bloqueo: pasa de 60 m de tubería que no riegan nada. Si hay agua más cerca del cultivo, el sistema sale más barato."],
    ], [80, 105])
    m.subtitulo("Los modos del paso")
    m.lista([
        "**Mover el pozo**: toca o arrastra para cambiar el punto. **Quitar el punto** lo borra.",
        "**Ajustar mecates** (con varias zonas): toca un mecate para que lo riegue la bomba de la zona "
        "activa. Los que muevas a mano se quedan así; tocar el aviso vuelve al reparto automático.",
        "**Quitar tubería**: toca un mecate sembrado para que la tubería no le llegue, y otra vez "
        "para devolvérsela. Lo que quites deja de contar para esa bomba.",
        "**Orientación del equipo**: hacia dónde va el equipo desde el pozo (Norte, Noreste, Este, "
        "Sureste, Sur, Suroeste, Oeste o Noroeste).",
    ])
    m.imagen("el modo Quitar tubería con mecates sin tubería", "media")
    m.subtitulo("Varias zonas")
    m.parrafo("Si la parcela se riega desde más de un pozo, toca **Anexar otra infraestructura**. "
              "Aparece otra zona con su propio pozo, su bomba y sus paneles; los chips **Zona 1**, "
              "**Zona 2**… cambian la zona activa y **Quitar Zona N** la elimina. Los mecates se "
              "reparten solos al pozo más cercano:")
    m.imagen("el paso 4 con dos zonas y sus pozos")

    m.seccion("Paso 5: Datos de la parcela")
    m.parrafo("Escribe un **Nombre** de hasta 40 caracteres, por ejemplo \"Parcela del cenote\". El "
              "**Municipio** se llena solo según dónde está el trazo:")
    m.imagen("el paso 5, Datos de la parcela", "media")
    m.subtitulo("¿Cuándo siembras?")
    m.parrafo("Tu cultivo no bebe igual todo su ciclo: recién sembrado pide poco y crecido, lo más. "
              "Por eso el paso pregunta la temporada:")
    m.lista([
        "**No sé / todo el año**: lo más seguro. El sistema aguanta aunque siembres en lo más seco.",
        "**Con las lluvias (temporal)**: siembra de mayo a junio.",
        "**En secas, con riego (otoño-invierno)**: siembra de octubre a marzo.",
    ])
    m.parrafo("Con una sola temporada el sistema sale más chico y más barato, y aguanta la siembra "
              "más exigente de esa temporada. El detalle de la parcela la muestra y permite cambiarla "
              "(sección 8.3).")
    m.imagen("la pregunta ¿Cuándo siembras?", "media")
    m.parrafo("Toca **Guardar**. Si quedan mecates sin cultivo ni **Sin usar**, antes pregunta **Quedan "
              "mecates sin repartir**: puedes guardar así y repartirlos más tarde. Al terminar, la "
              "aplicación confirma que la parcela quedó guardada en Mis Parcelas. Guardar todavía no calcula el sistema de "
              "riego: eso es un paso aparte (capítulo 8).")

    m.seccion("Salir sin terminar")
    m.parrafo("**Cancelar** (en el paso 1) o cerrar la ventana con trabajo hecho pregunta **¿Descartar "
              "esta parcela?**. Se pierde el reparto de cultivos; el trazo del mapa se queda como está.")

    # ── 7 ────────────────────────────────────────────────────────────────
    m.capitulo("Mis Parcelas")
    m.seccion("La lista")
    m.parrafo("Cada parcela es una tarjeta con un croquis en tres dimensiones de sus mecates, el número de parcela, los chips "
              "de cultivos con su icono, el método de riego (o **N riegos** si hay varios), su estado, su "
              "nombre y su municipio:")
    m.imagen("la lista de Mis Parcelas")
    m.tabla(["Estado", "Qué muestra la tarjeta"], [
        ["Borrador", "**Superficie**, **Equivale a** y **Falta calcular**."],
        ["Calculado o Recalculado", "**Potencia FV** en kWp, **Agua al día** en m³ y el costo aproximado en MXN."],
    ], [45, 140])
    m.parrafo("La tarjeta también avisa de lo que conviene hacer:")
    m.lista([
        "**Tienes un cálculo sin guardar**: hiciste un cálculo y no lo guardaste. Ábrelo en **Ver más información** para guardarlo.",
        "**Hay que volver a calcular**: el trazo cambió después del cálculo.",
        "**Conviene volver a calcular**: el cálculo mejoró desde que se hizo el tuyo.",
    ])
    m.imagen("una tarjeta con el aviso Tienes un cálculo sin guardar", "media")
    m.parrafo("**Ver más información** abre el detalle y el cálculo de la parcela (capítulo 8).")

    m.seccion("Buscar")
    m.parrafo("La barra de búsqueda filtra por nombre, municipio o cultivo y dice cuántas parcelas "
              "coinciden.")

    m.seccion("El menú de la tarjeta")
    m.parrafo("Los tres puntos de la tarjeta abren sus acciones:")
    m.imagen("el menú de acciones de una parcela", "media")
    m.tabla(["Acción", "Qué hace"], [
        ["Calcular / Recalcular", "Abre **Ver más información** y calcula en cuanto abre. Está apagada si falta superficie o ubicación."],
        ["Editar", "Abre la parcela en el mapa para cambiar el reparto de mecates. El trazo no se toca."],
        ["Volver a trazar", "Vuelves a marcar las esquinas. Los mecates que queden fuera pierden su "
                            "cultivo y hay que volver a calcular."],
        ["Mover el pozo y la bomba", "Abre el paso 4 del registro. Con varias zonas, primero pregunta "
                                     "**¿Cuál bomba deseas mover?**."],
        ["Eliminar", "Pregunta **¿Mandar a la papelera?**. El aviso de confirmación trae **Deshacer**."],
    ], [45, 140])
    m.imagen("la pregunta ¿Cuál bomba deseas mover?", "recorte")

    m.seccion("Elegir varias parcelas")
    m.pasos([
        "Toca **Seleccionar**.",
        "Marca las parcelas.",
        "Toca **Eliminar (N)** en la barra de abajo, o **Cancelar**.",
    ])
    m.imagen("la lista en modo selección con la barra de acciones", "media")

    m.seccion("Parcelas eliminadas")
    m.parrafo("**Parcelas eliminadas** muestra lo que mandaste a la papelera. **Restaurar** la "
              "devuelve; **Eliminar** la borra para siempre y no se puede deshacer. **Todas** y "
              "**Ninguna** marcan en bloque, y la barra de abajo ofrece **Restaurar (N)** y **Eliminar "
              "para siempre (N)**. En una pantalla táctil, deslizar una fila también la restaura. "
              "**Ver mis parcelas** vuelve a la lista:")
    m.imagen("la lista de Parcelas eliminadas", "media")

    m.seccion("El límite del piloto")
    m.parrafo("Durante el piloto cada cuenta puede tener hasta 6 parcelas o proyectos dimensionados. "
              "Al entrar a Mis Parcelas la primera vez aparece el aviso **Límite de parcelas**; los "
              "espacios sin tarjeta de la lista son lo que te queda libre. Al llegar al límite, el "
              "detalle dice que elimines el dimensionamiento de otra parcela para hacer sitio.")

    # ── 8 ────────────────────────────────────────────────────────────────
    m.capitulo("Calcular el sistema de riego")
    m.seccion("El detalle de la parcela")
    m.parrafo("**Ver más información** abre la ventana de la parcela. Arriba van su nombre y su número, y "
              "los botones **Guíame en esta pantalla** (la carita de la hoja, sección 15.4), **Editar la "
              "parcela**, **Eliminar parcela** y cerrar:")
    m.imagen("el detalle de una parcela recién abierto")

    m.seccion("El mapa del detalle")
    m.parrafo("El mapa muestra la parcela en tres dimensiones con sus cultivos y, cuando hay "
              "cálculo, el sistema dibujado: la tubería (PVC) desde el pozo hasta la orilla de cada "
              "bloque, la manguera que reparte el agua entre los mecates, las cintas con sus goteros "
              "pegados al suelo o los aspersores, y el equipo de cada zona (la fila de paneles sobre su "
              "estructura, el controlador y el cabezal del pozo). Los mecates **Sin usar** no llevan color "
              "ni icono: solo la cuadrícula blanca. La referencia de abajo explica cada línea, y los chips "
              "dicen cuántas piezas lleva, por ejemplo \"12 aspersores, en 3 sectores\".")
    m.parrafo("Toca una pieza, o pasa el cursor sobre ella, para ver sus números. Los paneles dicen "
              "los kWp del arreglo, la potencia que dan a la bomba y la energía al día y al año; la "
              "bomba dice su caudal, contra cuántos metros de carga empuja, la profundidad del pozo, "
              "la presión del riego y qué bomba comprar:")
    m.imagen("el globo con los datos de los paneles", "media")
    m.imagen("el globo con los datos de la bomba", "media")
    m.parrafo("Un gotero dice cada cuánto van los goteros y las cintas, y si es la separación que "
              "elegiste o la más común; también qué riega y en qué turno. Un tramo de tubería dice si "
              "va desde el pozo, al bloque, o si es manguera.")
    m.parrafo("Si la parcela no tiene pozo marcado aparece **No sabemos dónde está tu pozo. Toca para "
              "marcarlo**, que abre la edición de la parcela.")

    m.seccion("Cultivos y datos de la parcela")
    m.parrafo("**Cultivos** lista cada cultivo con su Kc, sus mecates y su superficie. Arriba explica "
              "qué es el Kc: cuánta agua gasta cada cultivo comparado con un pasto bien regado. Se "
              "multiplica por la ET0 (lo que el clima evapora al día) y eso es el agua a reponer, de "
              "donde sale el tamaño de la bomba y de los paneles. **¿Qué es…?** abre la explicación "
              "completa. Si falta la fecha de siembra, avisa que se usa un Kc plano todo el año.")
    m.parrafo("**Parcela** muestra el municipio, la superficie, el riego, la tubería al pozo, "
              "**Cuándo siembras** y el estado del proyecto. **Cambiar**, junto a la temporada, abre "
              "el paso 5 del registro para elegir otra.")
    m.parrafo("Con una sola zona, el lápiz de **Tubería al pozo** permite corregir la distancia: la "
              "**Medida de tu trazo**, o una distancia típica (Pegado a la parcela 15 m, Cerca 30 m, A "
              "media distancia 60 m, Lejos 120 m, Muy lejos 250 m). Con varias zonas se muestra la "
              "tubería de cada una:")
    m.imagen("la edición de Tubería al pozo", "recorte")

    m.seccion("Ajustes que cambian el cálculo")
    m.subtitulo("Cuánto moja el goteo")
    m.parrafo("Solo con goteo. **¿Cómo es tu tierra?** (Arenoso o muy pedregoso, Ligero tira a "
              "arenoso, Intermedio, Intermedio tira a barroso, Pesado o barroso) y **¿Qué tan juntas "
              "van tus hileras?** deciden cuánto se abre el agua y cuánta cinta hace falta. Si ya "
              "tienes el riego puesto, **Ya tengo el riego puesto, prefiero medir** permite escribir "
              "lo medido:")
    m.imagen("el panel Cuánto moja el goteo")
    m.subtitulo("Riego por cultivo")
    m.parrafo("Cambia el método de cada cultivo sin volver al registro. Con dos métodos, la bomba se "
              "dimensiona a la presión mayor.")
    m.subtitulo("Accesorios de la tubería")
    m.parrafo("Cuando no hay recorrido dibujado desde el pozo, **¿Cómo va la tubería del pozo a la "
              "parcela?** ofrece **Del pozo a la parcela, derecho**, **Con una vuelta** y **Con varias "
              "vueltas**. **Más opciones: contar mis propios accesorios** permite contar codos, "
              "válvulas y filtros:")
    m.imagen("el panel Accesorios de la tubería", "media")
    m.subtitulo("Guardar los ajustes")
    m.parrafo("Elegir una opción no la guarda: el panel avisa que falta guardarla. Toca **Guardar los "
              "ajustes** en el pie. Si la parcela ya tiene propuesta, primero pregunta **Cambiar un "
              "dato del cálculo**, porque la propuesta deja de valer:")
    m.imagen("la pregunta Cambiar un dato del cálculo", "recorte")

    m.seccion("Con qué se va a calcular")
    m.parrafo("Antes de calcular, la ventana enseña los datos de clima para las coordenadas de tu "
              "parcela: **HSP**, **ET0**, **Precipitación** y **Nivel freático**. Son estimados que "
              "interpolan las estaciones y los pozos de CONAGUA más cercanos, no mediciones en tu "
              "terreno:")
    m.imagen("la sección Con qué se va a calcular", "media")
    m.parrafo("Si falta algo, **Antes de calcular** dice qué falta, dónde se arregla y por qué "
              "importa, con el botón **Editar la parcela**.")

    m.seccion("Calcular")
    m.parrafo("Toca **Calcular** en el pie de la ventana. Está apagado mientras haya ajustes sin "
              "guardar, datos faltantes o si llegaste al límite del piloto:")
    m.imagen("el pie con Guardar los ajustes y Calcular", "recorte")
    m.parrafo("Al terminar, la aplicación avisa: \"Cálculo listo. Se conserva aunque cierres; "
              "guárdalo como propuesta para quedártelo.\"")

    m.seccion("Cálculo sin guardar y propuesta guardada")
    m.parrafo("Arriba de las cifras, una franja dice de dónde salen:")
    m.imagen("la franja Cálculo sin guardar", "recorte")
    m.lista([
        "**Cálculo sin guardar**, con su fecha: lo que acabas de calcular. Se conserva aunque cierres "
        "la ventana o la aplicación, hasta 14 días, y deja de valer si cambias la parcela.",
        "**Ver lo guardado** descarta el cálculo sin guardar y vuelve a la propuesta que ya tenías.",
        "**Propuesta guardada**, con su fecha: las cifras de tu propuesta.",
    ])
    m.parrafo("Mientras se recalcula, un aviso dice que las cifras de abajo son del cálculo anterior.")

    m.seccion("Zonas y supuestos")
    m.parrafo("Con varias zonas, una barra fija arriba tiene una pestaña por zona. Cada zona es un "
              "sistema completo con su bomba, sus paneles, su tubería y sus aspersores o mangueras; "
              "su detalle se carga al abrir la pestaña. La segunda barra cambia entre **Prudente** y "
              "**Optimista**:")
    m.imagen("las barras de zonas y de supuestos", "recorte")
    m.parrafo("Cada zona avisa lo que le falta: que no tiene mecates sembrados, que falta decir qué "
              "se siembra o con qué se riega, que tiene mecates sin tubería o que falta su pozo.")

    m.seccion("Leer la propuesta")
    m.parrafo("Las cifras principales van en tarjetas. El símbolo junto a algunas explica qué es y "
              "para qué sirve saberlo:")
    m.imagen("las tarjetas de la propuesta")
    m.tabla(["Cifra", "Qué dice"], [
        ["Déficit hídrico (m³/día)", "El agua al día que hay que poner con riego."],
        ["Carga dinámica total (m)", "La altura total contra la que empuja la bomba."],
        ["HSP promedio (h/día)", "Las horas de sol pleno con que se calcula."],
        ["Precipitación (mm/mes)", "La lluvia con que se calcula."],
        ["Potencia fotovoltaica (kWp)", "Los paneles que hacen falta."],
        ["Caudal de la bomba (m³/h)", "El agua que da la bomba por hora."],
    ], [60, 125])
    m.parrafo("Debajo, en texto: la **Presión de riego** con su desglose (emisor, filtrado y "
              "distribución); a qué caudal trabaja la bomba y en cuántas horas completa el agua del "
              "día; los metros de **Tubería (del pozo a la orilla)** y de dónde salen; entre qué valores queda "
              "el agua según lo que se sabe de tu parcela; y el **Suelo que moja el riego**. Los avisos "
              "en rojo señalan problemas del cálculo.")
    m.parrafo("**Riego de la Zona N** dice cómo se riega por dentro: con aspersión, cuántos aspersores, "
              "a cada cuántos metros, cuánto moja cada uno y en cuántos turnos; con goteo, cuántos metros "
              "de cinta y rollos, cada cuánto va una línea, cada cuántos centímetros un gotero y cuántos "
              "goteros son:")
    m.imagen("el renglón Riego de la Zona con aspersores o goteros", "recorte")
    m.parrafo("Si el pozo de la zona queda a más de 60 m de tubería del primer mecate sembrado, un aviso "
              "lo dice con lo que cuesta esa tubería que no riega.")
    m.parrafo("**Lo que la bomba tiene que dar** resume la altura y el caudal mínimos. Con esos dos "
              "números puedes comprobar si una bomba sirve aunque no esté en el catálogo.")
    m.subtitulo("Cuánto hace falta de cada cosa")
    m.parrafo("Esta sección lista los materiales con su cantidad y cómo se sacó. Arriba los junta en "
              "una línea, porque cada uno se compra aparte: por ejemplo, \"En total: 140 m de tubería "
              "(del pozo a la orilla), 260 m de manguera (entre los mecates) y 1,800 m de cinta (con "
              "los goteros)\":")
    m.tabla(["Material", "Qué es"], [
        ["Tubería (del pozo a la orilla de cada bloque)", "PVC enterrado desde el pozo hasta donde empieza cada bloque de mecates."],
        ["Manguera dentro de los mecates", "Reparte el agua entre los mecates, desde la orilla del bloque."],
        ["Cinta de goteo", "Solo con goteo: la cinta de cada hilera, con su separación entre goteros y entre cintas."],
    ], [70, 115])
    m.imagen("la sección Cuánto hace falta de cada cosa", "media")
    m.parrafo("Debajo, **Este presupuesto no incluye** dice qué queda fuera del costo calculado, para "
              "que lo cotices aparte.")

    m.seccion("Cómo se calculó")
    m.parrafo("La sección plegable **Cómo se calculó** (con varias zonas, **Cómo se calculó la Zona N**) "
              "enseña el camino completo, desde los datos de tu parcela hasta los paneles, con los valores "
              "que de verdad entraron en cada fórmula:")
    m.imagen("la sección Cómo se calculó desplegada")
    m.parrafo("Si no se pudo traer, lo dice (\"No se pudo traer el paso a paso\"); las cifras de la "
              "propuesta siguen completas. Una propuesta muy antigua puede decir **Sin memoria de "
              "cálculo**: vuelve a calcularla para tenerla.")

    m.seccion("Cuándo regar")
    m.parrafo("**Cuándo regar** está siempre abierta, debajo de la propuesta, y es de toda la parcela. "
              "Arriba se elige el mes; abre en el mes actual.")
    m.parrafo("**El sol de tu parcela** es una sola gráfica, igual para todas las zonas: a qué hora sale y "
              "se pone el sol, y la franja en que da más fuerte:")
    m.imagen("la gráfica El sol de tu parcela")
    m.parrafo("Con varias zonas sigue **Toda la parcela**: qué bomba prende primero, cuál se apaga al "
              "último y a qué hora queda todo apagado. Las pestañas **Todas**, **Zona 1**, **Zona 2**… "
              "enseñan todas las zonas o solo una.")
    m.parrafo("Cada zona tiene su tarjeta, con su nombre en cada dato:")
    m.imagen("la tarjeta de horario de una zona")
    m.lista([
        "**Prende la bomba**: la hora en que el sol ya le da para que la cinta reparta parejo o el "
        "aspersor lance su chorro. En los meses que piden todo el sol del día, dice que se prenda en "
        "cuanto saque agua.",
        "**Apágala**: la hora en que se completa el agua del día, aunque siga habiendo sol.",
        "**Tiempo de riego** y la tabla de **turnos**: a qué hora abre y cierra cada turno y cuánto dura. "
        "Los primeros duran más porque a esa hora el sol da menos.",
        "**Si llovió**: con cuántos milímetros de lluvia en las últimas 24 horas no se prende la bomba, "
        "cuántos m³ dejó esa lluvia sobre lo sembrado de la zona y, si llovió la mitad, a qué hora apagar.",
    ])
    m.parrafo("Un milímetro de lluvia es un litro de agua sobre cada metro cuadrado. Para medirla basta "
              "un vaso recto de boca ancha al descubierto: los milímetros de agua en el fondo son los de la "
              "lluvia.")
    m.parrafo("Debajo, dos gráficas de la zona: **Sus paneles y cuándo prender** (lo que dan sus paneles "
              "a cada hora contra lo que pide su bomba) y **Agua del día y hora de apagar** (el agua que "
              "lleva sacada, con la línea del día completo y la de la mitad):")
    m.imagen("las gráficas de paneles y de agua del día de una zona")
    m.parrafo("**Todo el año** lista cada mes con su hora de prender y apagar, el agua y la lluvia con "
              "la que no se riega. Al final van los **Consejos** y **Lo que ahorras regando con sol**: "
              "energía solar, CO₂ frente a la red y diésel frente a una planta, por zona y en total.")

    m.seccion("Lo que se compra para todas las zonas")
    m.parrafo("Con varias zonas, al final va la compra: para cada zona, la bomba que dé cierto caudal "
              "a cierta altura y los paneles por tantos kWp; y **En total**, cuántas bombas y "
              "controladores, el costo y el rango razonable. Si a alguna zona le falta precio, avisa "
              "que el total se queda corto:")
    m.imagen("la compra por zonas con el total")

    m.seccion("Costo y equipos que cumplen")
    m.parrafo("Mientras el cálculo no está guardado, **Resumen del costo** desglosa por categoría "
              "cuántos equipos cumplen y su precio de en medio, y suma **Lo que puede costar**. Si hay "
              "diferencia, dice cuánto sería a precio normal y entre qué valores es razonable esperar "
              "el gasto:")
    m.imagen("la sección Resumen del costo")
    m.parrafo("**Ver los equipos que cumplen** abre la ventana **Equipos que cumplen**: todos cubren "
              "lo que la zona necesita, ordenados por marca, sin recomendación. Cada categoría trae sus "
              "tiendas y precios, el estimado de esa parte y de dónde salieron los precios. Con varias "
              "zonas va **zona por zona**: para cada una, la bomba y los paneles que requiere, sus equipos "
              "y su estimado, y al final **En total**:")
    m.imagen("la ventana Equipos que cumplen")
    m.parrafo("También se muestra la **Limpieza de paneles sugerida**, cada cuántos días según el "
              "clima, y un aviso si los precios se movieron desde que se calculó.")

    m.seccion("Guardar la propuesta")
    m.parrafo("Toca **Guardar la propuesta**. Se guarda exactamente lo que viste: cada zona con los "
              "dos juegos de supuestos, su memoria y su horario. El botón cambia a **Propuesta "
              "guardada** sin cerrar la ventana, y la tarjeta pasa a **Calculado** o **Recalculado**:")
    m.imagen("el pie después de guardar la propuesta", "recorte")
    m.parrafo("Sin cuenta, el botón dice **Generar mi documento** (sección 9.5).")

    m.seccion("Recalcular")
    m.parrafo("**Recalcular**, en el pie, vuelve a calcular con los datos de hoy. Conviene cuando la "
              "tarjeta o el detalle dicen **Hay que volver a calcular** (cambió el trazo), **Conviene "
              "volver a calcular** (mejoró el cálculo) o que los precios se movieron. El resultado es "
              "un cálculo sin guardar hasta que lo guardes.")

    m.seccion("Eliminar desde el detalle")
    m.parrafo("La papelera del encabezado avisa que la parcela pasará a **Eliminadas** y que se puede "
              "restaurar después.")

    # ── 9 ────────────────────────────────────────────────────────────────
    m.capitulo("Documentos PDF")
    m.seccion("Generar el documento")
    m.parrafo("Con la propuesta guardada, toca **Generar el documento** en el pie del detalle. Sin "
              "propuesta, el botón está apagado y dice \"Guarda la propuesta y aquí podrás generar su "
              "PDF\". Aparece un diálogo:")
    m.imagen("el diálogo Generar el documento", "media")
    m.lista([
        "**Incluir el detalle del cálculo (fórmulas y valores)**: añade la memoria de cálculo de cada zona.",
        "**Además, un documento por cada zona**: solo con varias zonas.",
        "**Recordar lo del detalle para mis próximos proyectos**: guarda tu elección.",
    ])
    m.parrafo("Toca **Generar**. La aplicación avisa \"Tu documento se está generando. Se avisa al "
              "terminar.\" o, con documentos por zona, cuántos se están generando.")

    m.seccion("Descargar el documento")
    m.parrafo("La campana avisa **Preparando tu propuesta** y luego **Tu propuesta está lista**; toca "
              "el aviso para descargar. Si falló, **No se pudo generar la propuesta** trae **Volver a "
              "generar**. Todos tus documentos están también en Mi Resumen, pestaña **Reportes**:")
    m.imagen("el aviso Tu propuesta está lista", "recorte")

    m.seccion("Qué trae el documento")
    m.parrafo("El documento sigue el diseño de la aplicación. Lleva portada, contenido y estos capítulos:")
    m.imagen("la portada del documento PDF")
    m.tabla(["Capítulo del PDF", "Qué contiene"], [
        ["Tu parcela", "Lo que se siembra y cómo se riega, los pozos y lo que riega cada uno, y los dos juegos de supuestos."],
        ["Resumen y lista de compra", "Lo que se compra con supuestos prudentes y optimistas, y cuál elegir."],
        ["Zona 1, Zona 2…", "El agua mes a mes, contra qué empuja la bomba, la bomba y los paneles, "
                            "**Cómo se conecta** (el sistema dibujado de lado y desde arriba, con la "
                            "tubería de PVC, la manguera y sus metros), la tubería y el riego, los avisos, el equipo que cumple, cuánto cuesta y qué "
                            "cambia con supuestos optimistas."],
        ["Cuándo regar", "Las horas de sol de la parcela una sola vez; para cada zona, cuándo prender y "
                         "apagar, sus gráficas, sus turnos, qué hacer si llueve y el horario mes a mes; "
                         "cuándo queda todo apagado, consejos y el plus ecológico."],
        ["Memoria de cálculo", "Solo si pediste el detalle del cálculo: el paso a paso de cada zona."],
        ["Precios y avisos", "De dónde salieron los precios y qué revisar antes de comprar."],
    ], [48, 137])
    m.imagen("una página de zona del documento PDF")

    m.seccion("Cuándo se genera uno nuevo")
    m.parrafo("Pedir otra vez el mismo documento sin cambios devuelve el que ya existe: \"Ya tenías "
              "este documento: lo encuentras en tus documentos.\" Después de recalcular y guardar se "
              "genera uno nuevo con las cifras nuevas. El documento de una zona es aparte del de toda "
              "la parcela.")
    m.parrafo("Si el proyecto de un documento ya no existe, el documento se puede descargar pero no "
              "volver a generar.")

    m.seccion("Documento sin cuenta")
    m.parrafo("El invitado no guarda propuestas: su botón es **Generar mi documento**, que crea el PDF "
              "del cálculo. Al terminar aparece **Guarda lo que acabas de hacer** (sección 2.5).")

    # ── 10 ───────────────────────────────────────────────────────────────
    m.capitulo("Mi Resumen")
    m.seccion("Encabezado y pestañas")
    m.parrafo("Arriba va tu foto, un saludo con tu nombre y tu municipio; el técnico ve además su rol. "
              "Debajo, las pestañas **Resumen**, **Proyectos**, **Clima**, **Reportes** y, para el "
              "técnico, **Alertas**:")
    m.imagen("el encabezado y las pestañas de Mi Resumen", "recorte")

    m.seccion("Resumen")
    m.parrafo("Cuatro cifras: **Parcelas**, **Superficie total** en ha, **Potencia propuesta** en kWp e "
              "**Inversión estimada** en MXN. Debajo, **Mis proyectos** y **Último proyecto calculado**, "
              "con su déficit hídrico, CDT, potencia FV, paneles y bombas que cumplen y costo estimado; "
              "**Ver el dimensionamiento** abre su detalle:")
    m.imagen("la pestaña Resumen")
    m.parrafo("Sin parcelas, la pestaña invita a trazar una desde Mis Parcelas.")

    m.seccion("Proyectos")
    m.parrafo("**Proyectos calculados** lista tus proyectos. En cada uno puedes abrir el "
              "dimensionamiento (lleva a su parcela en Mis Parcelas), generar su documento o "
              "eliminarlo. **Todos** y **Ninguno** marcan en bloque; los eliminados se restauran o se "
              "borran para siempre desde **Proyectos eliminados**:")
    m.imagen("la pestaña Proyectos")

    m.seccion("Clima")
    m.parrafo("Promedios históricos de HSP, ET0, precipitación y nivel freático del municipio de tu "
              "perfil, o de donde está tu parcela. Si el municipio no tiene pozos de CONAGUA con "
              "mediciones propias, avisa que el nivel freático es un estimado de los pozos más "
              "cercanos. Sin municipio, **Elegir municipio** abre el buscador:")
    m.imagen("la pestaña Clima")

    m.seccion("Reportes")
    m.parrafo("**Documentos generados** lista tus PDF con su fecha y tamaño; el de una sola zona dice "
              "**· Zona N** junto al nombre. Toca uno para "
              "descargarlo. La papelera lo manda a **Eliminados** sin borrar el archivo; desde ahí se "
              "restaura o se borra para siempre, lo que sí quita el PDF del servidor:")
    m.imagen("la pestaña Reportes con los documentos")

    m.seccion("Alertas")
    m.parrafo("Solo para el técnico. La insignia de la pestaña cuenta las alertas: **Parcelas sin "
              "dimensionar** (falta calcular el sistema de riego) y **Proyectos en borrador** "
              "(empezados y sin calcular, se terminan desde la parcela):")
    m.imagen("la pestaña Alertas", "media")

    # ── 11 ───────────────────────────────────────────────────────────────
    m.capitulo("Mi perfil")
    m.seccion("Tu foto y tus datos")
    m.parrafo("Arriba va tu foto con tu nombre. Toca la foto para **Elegir de la galería** o **Quitar "
              "foto**; la imagen no debe pasar de 4 MB:")
    m.imagen("la pantalla Mi perfil")
    m.parrafo("**Datos personales** tiene tu **Usuario**. Tu nombre y tus apellidos vienen de tu cuenta "
              "y no se cambian desde aquí. **Contacto** tiene **Correo electrónico**, **Teléfono**, "
              "**Organización** (opcional) y **Municipio**.")

    m.seccion("Municipio")
    m.parrafo("Elige tu municipio de la lista o toca **Detectarlo con mi ubicación**. Si tu ubicación "
              "no cae en ningún municipio de Yucatán, la pantalla pide elegirlo de la lista:")
    m.imagen("el campo Municipio con Detectarlo con mi ubicación", "recorte")

    m.seccion("Guardar los cambios")
    m.parrafo("Al cambiar algo aparece abajo **Tienes cambios sin guardar** con el botón **Guardar**. "
              "Cambiar tu usuario o tu correo pide tu contraseña actual en **Confirma tu contraseña**:")
    m.imagen("la barra Tienes cambios sin guardar", "recorte")
    m.tabla(["Mensaje", "Qué hacer"], [
        ["Perfil actualizado.", "Nada: se guardó."],
        ["Revisa los campos marcados antes de guardar.", "Corrige los campos en rojo."],
        ["Contraseña incorrecta.", "Escribe tu contraseña actual."],
        ["Ese usuario o correo ya está en uso.", "Elige otro."],
    ], [80, 105])

    m.seccion("Cambiar la contraseña")
    m.pasos([
        "En **Contraseña**, toca **Cambiar contraseña**.",
        "Escribe la contraseña actual, la nueva (al menos 8 caracteres, distinta de la actual) y confírmala.",
        "Toca **Actualizar contraseña**.",
    ])
    m.parrafo("Al cambiarla se cierran tus demás sesiones abiertas:")
    m.imagen("la ventana Cambiar contraseña", "media")

    m.seccion("Sesiones activas")
    m.parrafo("**Sesiones activas** lista los aparatos donde tienes la sesión abierta; el tuyo dice "
              "**Esta sesión**. Puedes cerrar una sola o **Cerrar todas las demás sesiones**:")
    m.imagen("la lista Sesiones activas", "media")
    m.parrafo("**Salir de este dispositivo** cierra tu sesión en el aparato que usas.")
    m.parrafo("Si alguien usa una copia de tu acceso desde otro aparato, la aplicación cierra la "
              "sesión y avisa **Cerramos tu sesión por seguridad**: \"Alguien usó una copia "
              "de tu acceso. Vuelve a entrar y, si no reconoces esto, cambia tu contraseña.\"")

    # ── 12 ───────────────────────────────────────────────────────────────
    m.capitulo("Preferencias")
    m.seccion("Abrir las preferencias")
    m.parrafo("En el teléfono, menú de tres puntos y **Preferencias**; en escritorio, el engranaje del "
              "raíl. Arriba van tu nombre y tu correo:")
    m.imagen("el menú Preferencias")

    m.seccion("Apariencia")
    m.lista([
        "**SIMDES Default**: la paleta CICY mate, con modo claro y oscuro.",
        "**SIMDES Deep**: azul profundo, oscuro siempre.",
        "**SIMDES Selva**: verde bosque con oliva y oro, con modo claro y oscuro.",
        "Modo **Sistema** (sigue al aparato), **Claro** u **Oscuro**. Con SIMDES Deep no aplica.",
    ])

    m.seccion("General")
    m.parrafo("**Idioma**: Español. English y Maya todavía no están disponibles. **Notificaciones**: "
              "avisos de mantenimiento estimado y de propuestas nuevas; apagadas, no llega ninguno.")

    m.seccion("Mapa y datos")
    m.lista([
        "**Ajustes avanzados del mapa**: el tema del mapa, la vegetación, las capas de datos, el cielo y las nubes (sección 13.1).",
        "**Descargas para trabajar sin internet** (sección 13.2).",
        "**Usar solo lo descargado**: para probar el mapa sin internet sin desconectarte de verdad.",
    ])

    m.seccion("Ayuda")
    m.lista([
        "**Consejos automáticos**: la hoja abre consejos sola cuando te quedas quieto. Apagado, solo "
        "salen al tocar el foco.",
        "**Voz de Hojita**: lee en voz alta las guías y los consejos (sección 15.5).",
    ])

    m.seccion("Accesibilidad")
    m.lista([
        "**Tamaño de texto**: agranda o achica la letra de toda la aplicación.",
        "**Alto contraste**: colores más marcados y sin efectos de cristal.",
        "**Texto en negrita**: engrosa la letra sin cambiar su tamaño.",
        "**Reducir movimiento**: quita animaciones y transiciones. Se aplica del todo al recargar; "
        "la aplicación ofrece **Recargar ahora**.",
    ])
    m.parrafo("Si cambiaste algo, junto al título **Accesibilidad** aparece el botón **Restablecer**. "
              "Pregunta **Restablecer accesibilidad** y devuelve texto, contraste y movimiento a sus "
              "valores por defecto. El tema no cambia:")
    m.imagen("la sección Accesibilidad", "media")

    m.seccion("Acerca de y salir")
    m.parrafo("**Acerca de SIMDES** muestra la versión, qué hace la plataforma, el correo de soporte y "
              "el sitio web. **Salir** cierra la sesión.")

    # ── 13 ───────────────────────────────────────────────────────────────
    m.capitulo("El mapa sin internet")
    m.seccion("Ajustes del mapa")
    m.parrafo("**Ajustes del mapa** reúne:")
    m.lista([
        "**Vegetación en el mapa**: dice si hay **Árboles 3D** (copas en tres dimensiones al "
        "acercarte) o si el servidor no tiene ese dato ahora mismo.",
        "**Tema del mapa**: **Natural** (equipo y cultivo con su aspecto real) o **Industrial**.",
        "**Capas de datos**: **Mostrar capa de datos** y su **Opacidad**.",
        "**Cielo**: el cielo con su luz al inclinar la cámara; apagado, el horizonte queda liso.",
        "**Nubes y lluvia**: nubes desde lo alto y de vez en cuando un chubasco, más seguido donde "
        "el mes es más lluvioso. Sin cielo no hay nubes, así que se apaga con él.",
    ])
    m.imagen("la ventana Ajustes del mapa")
    m.subtitulo("El tema Industrial")
    m.parrafo("El tema **Industrial**, inspirado en Arknights: Endfield, viste el mapa entero: el "
              "terreno en curvas de nivel sobre una retícula, acentos amarillos, y el equipo "
              "(bomba, controlador, paneles y aspersores) en módulos industriales. Al tocar una "
              "parcela, además de las esquinas y la etiqueta, aparecen anillos en el suelo:")
    m.imagen("el mapa con el tema Industrial")
    m.parrafo("Con el tema Industrial, **Cielo** y **Nubes y lluvia** quedan apagados y lo dicen: "
              "\"Desactivado con el tema Industrial: el mapa usa su propio fondo.\" Al volver a "
              "Natural regresan como estaban.")

    m.seccion("Descargas sin conexión")
    m.parrafo("**Descargas sin conexión** guarda en el aparato datos de todo el estado para usar el "
              "mapa en campo, sin señal. Arriba dice cuánto **Espacio para descargas** hay:")
    m.imagen("la ventana Descargas sin conexión")
    m.tabla(["Descarga", "Qué trae"], [
        ["Vegetación", "Dosel y uso de suelo de todo el estado."],
        ["Ciudad 3D", "Edificios, calles y agua."],
        ["Negocios", "El DENUE de INEGI de todo el estado."],
        ["Capas de datos", "Las capas del mes actual para todo el estado."],
    ], [45, 140])
    m.parrafo("Cada descarga dice su tamaño y se baja una vez. Si se interrumpe queda **Pausada**, con "
              "su avance, y se reanuda al tocarla. Ya descargada dice **Disponible sin "
              "conexión**. Si el servidor tiene una versión nueva, lo avisa aquí y en la campana: "
              "bórrala y vuelve a descargarla.")
    m.parrafo("El mapa guarda aparte las zonas que ya visitaste; se liberan solas si una descarga no "
              "cabe o si pasan tres semanas sin usarse.")
    m.tabla(["Mensaje", "Qué hacer"], [
        ["No hay espacio suficiente…", "Borra otra descarga y vuelve a intentarlo."],
        ["No se pudo descargar… Revisa tu conexión.", "Conéctate a internet y vuelve a tocar la descarga."],
    ], [80, 105])

    # ── 14 ───────────────────────────────────────────────────────────────
    m.capitulo("Administración")
    m.seccion("Entrar al panel")
    m.parrafo("El técnico entra por la pestaña **Dashboard**, que abre **Administración**. Arriba van "
              "las cifras de la plataforma: parcelas, proyectos, potencia propuesta, inversión, "
              "reportes, HSP media de la región, ET0 de la región, usuarios y usuarios activos. Una "
              "cuenta sin permiso ve **Solo para personal**:")
    m.imagen("el panel Administración con sus cifras")
    m.parrafo("Las pestañas del panel son **Operación**, **Usuarios**, **Catálogo**, **Candidatos**, "
              "**Agronomía** y **Auditoría**.")

    m.seccion("Operación")
    m.parrafo("Gráficas de la plataforma: **Proyectos por estado**, **Parcelas por cultivo**, "
              "**Parcelas por municipio**, **Altas por mes (últimos 12)** y **Superficie contra "
              "potencia propuesta**. Pasa el cursor o toca una marca para ver su valor:")
    m.imagen("las gráficas de Operación")

    m.seccion("Usuarios")
    m.parrafo("La lista muestra cada cuenta con su tipo y su estado. Los tres puntos de una cuenta "
              "ofrecen **Editar**, **Dar de baja** (deja de poder entrar; se puede reactivar) o "
              "**Reactivar**, y eliminar:")
    m.imagen("la lista de Usuarios")
    m.subtitulo("Dar de alta un usuario")
    m.pasos([
        "Toca **Dar de alta**.",
        "Escribe nombre, apellidos y correo.",
        "Escribe una contraseña de al menos 8 caracteres, o toca **Generar segura** (se copia sola).",
        "Elige el rol; por defecto es Agricultor. Solo un administrador puede dar de alta a otro administrador.",
        "Toca **Dar de alta**.",
    ])
    m.imagen("el formulario Dar de alta usuario")
    m.parrafo("**Editar** abre la ficha en solo lectura; toca **Editar** para cambiarla. Se guarda "
              "solo lo que cambies. **Eliminados** lista las cuentas eliminadas para restaurarlas o "
              "borrarlas para siempre.")

    m.seccion("Catálogo")
    m.parrafo("Elige el recurso: **Bombas**, **Paneles solares**, **Controladores** o **Accesorios**. "
              "Cada producto muestra su precio y tiendas, y chips como **Descontinuada**, **Puede "
              "agotarse** o **Sin tienda**:")
    m.imagen("la pestaña Catálogo")
    m.lista([
        "**Nuevo** abre el formulario de alta. Los campos con asterisco son obligatorios.",
        "**Buscar** busca candidatos nuevos en la web; los hallazgos se revisan en **Candidatos**.",
        "**Dónde comprarlo** administra las tiendas de un producto: agregar tienda, precio de lista, "
        "descuento, fecha de fin de oferta y nota; ver precios anteriores; eliminar y restaurar tiendas.",
        "**Buscar más tiendas** busca otras tiendas del mismo producto.",
        "**Historial de cambios** guarda cada versión; **Volver a esta** la restaura.",
        "Eliminar del catálogo deja de ofrecer el producto en cálculos nuevos; las parcelas que ya lo "
        "usan lo conservan. Borrar para siempre solo funciona si ninguna parcela lo usa.",
    ])
    m.imagen("la ficha de un producto con sus tiendas")

    m.seccion("Candidatos")
    m.parrafo("Productos y tiendas que encontró la búsqueda automática, pendientes de revisión. Se "
              "filtran con **Solo Península de Yucatán**, **Listos para aprobar**, **Vistos en más de "
              "una tienda** y **Tipo de producto**:")
    m.imagen("la pestaña Candidatos")
    m.lista([
        "**Revisar y aprobar** agrega el producto al catálogo real.",
        "**Revisar y actualizar** cambia la ficha de un producto que ya existe.",
        "**Guardar (sigue pendiente)** guarda tus correcciones sin aprobar.",
        "Descartar lo saca de la lista, con un motivo opcional.",
        "Los enlaces del candidato se agregan, eliminan y restauran; el historial registra cuándo un "
        "enlace dejó de responder, volvió o se encontró una tienda nueva.",
    ])
    m.parrafo("La comparación elige, dato por dato, de dónde sale el valor final, y qué tiendas se "
              "agregan como tiendas reales:")
    m.imagen("la tabla comparativa de candidatos")

    m.seccion("Agronomía")
    m.parrafo("Los datos con que se calcula el agua: **Cultivos y Kc**, **Métodos de riego** y "
              "**Parámetros del cálculo** (cada uno por escenario). Los cambios valen para los cálculos "
              "nuevos:")
    m.imagen("la pestaña Agronomía")

    m.seccion("Auditoría")
    m.parrafo("**Auditoría reciente** registra quién hizo qué. Se filtra por ámbito: **Todo**, "
              "**Sesión**, **Usuarios**, **Catálogo**, **Parcelas**, **Proyectos** y **Reportes**:")
    m.imagen("la pestaña Auditoría")

    # ── 15 ───────────────────────────────────────────────────────────────
    m.capitulo("Las guías y la ayuda")
    m.parrafo("La aplicación trae guías que te llevan de la mano: te dicen qué tocar, esperan a que lo "
              "hagas y siguen. Las presenta **Hojita**, una hoja con carita que cambia de ánimo según "
              "lo que pasa. Todas se pueden saltar, ocultar o dejar a medias y retomar después.")

    m.seccion("La bienvenida")
    m.parrafo("La primera vez que abres el mapa aparece **¡Hola! Bienvenido a SIMDES**: un recorrido "
              "corto que explica para qué sirve la aplicación, por qué hace falta calcular el riego y "
              "dónde están el buscador, **Marcar parcela**, las capas del mapa, **Mis parcelas** y "
              "las secciones:")
    m.imagen("el recorrido ¡Hola! Bienvenido a SIMDES")
    m.parrafo("Durante el recorrido lo que se señala se ve en gris y no responde: solo se enseña dónde "
              "está; se usa al terminar. **Siguiente** y **Atrás** recorren los pasos. Al final, "
              "**¿Marcamos tu primera parcela?** ofrece **Sí, guíame**, que empieza la guía del trazo.")

    m.seccion("La guía para marcar tu parcela")
    m.parrafo("Arranca sola la primera vez que marcas sin tener parcelas, o con **Sí, guíame**, con "
              "**¿Cómo se marca? Ver el tutorial** o con **Guíame paso a paso**. Una burbuja dice qué "
              "hacer y una mano enseña el gesto en el mapa. La guía avanza cuando de verdad lo haces:")
    m.imagen("la burbuja de la guía con la mano señalando el mapa")
    m.tabla(["Parte", "Qué enseña"], [
        ["Tu lugar", "Buscar tu pueblo, comisaría o un negocio cercano, o ir a donde estás con tu "
                     "ubicación. Si no te encuentra, **Lo busco yo**; al llegar, **Ya estoy aquí**. "
                     "Revisa que ahí no haya casas, calles, agua ni otras parcelas."],
        ["Las esquinas", "Marcar cuatro esquinas, cerrar el contorno en la que dice **Aquí empecé**, "
                         "deshacer y cerrarlo con **Unir el trazo**."],
        ["Por tamaño", "Elegir un tamaño en mecates y colocarlo de un toque."],
        ["Mover y girar", "Arrastrar la parcela y girarla con el botón de editar."],
        ["Ahora haz TU parcela", "Dejarla como es tu terreno y tocar **Dimensionar**."],
    ], [40, 145])
    m.parrafo("Si ya tenías un trazo, la guía lo quita para practicar en limpio; lo recuperas con "
              "Deshacer, o tocas **Saltar** para no tocarlo. Si la parcela de práctica cae sobre la "
              "ciudad o sobre otra parcela, la guía te ayuda a llevarla a un lugar libre.")
    m.subtitulo("Los botones de la burbuja")
    m.lista([
        "**‹ Paso anterior** y **Saltar este paso**: atrás o adelante.",
        "**Repetir la explicación**: vuelve a enseñar el paso.",
        "**Ocultar**: esconde la guía para que trabajes. Queda una pastilla **Guía** que dice "
        "**¡Aquí estoy!**; tócala para que vuelva.",
        "La ×: pregunta **¿Salir de la guía?**. Puedes retomarla cuando quieras con el botón de la "
        "mano o con **Guíame paso a paso** en el foco.",
    ])

    m.seccion("La guía del registro")
    m.parrafo("Al tocar **Dimensionar**, la guía sigue dentro del registro (capítulo 6) y acompaña "
              "cada paso: revisar lo que marcaste, elegir un cultivo y pintar los mecates, el riego, "
              "el pozo y su orientación, el nombre y **¿Cuándo siembras?**. Mientras guía, la tarjeta "
              "de ayuda del paso se calla para no hablar las dos a la vez:")
    m.imagen("la guía del registro en el paso 2")
    m.parrafo("Las palabras difíciles traen un chip **¿Qué es…?** que abre su explicación sin perder "
              "el paso. La carita de la hoja arriba del registro (**Guíame paso a paso**) retoma la guía en "
              "cualquier paso.")

    m.seccion("La guía del detalle")
    m.parrafo("**Guíame en esta pantalla**, la carita de la hoja arriba del detalle de la parcela, "
              "recorre la pantalla en el orden en que se ve al bajar, hasta calcular y guardar:")
    m.lista([
        "Explica, con **Siguiente**, el dibujo del riego, lo que siembras, tu terreno, cómo riegas, "
        "los codos y válvulas, el clima de tu zona y cómo es tu tierra.",
        "Espera, con la mano señalando, a que arregles lo que falta, guardes tus cambios y toques "
        "**Calcular**.",
        "Con el resultado, explica el agua que necesita, qué tanto empuja la bomba, los paneles, "
        "cuánta agua da la bomba, lo que hay que comprar, cuándo regar y lo que no incluye.",
        "Termina con **Guarda tu propuesta**, el documento y **¡Felicidades, terminaste!**.",
    ])
    m.imagen("la guía del detalle explicando una cifra de la propuesta")
    m.parrafo("Lo que no aplica (por ejemplo, si ya está calculada) se salta solo. La guía recuerda en "
              "qué paso ibas en cada parcela: si cierras el detalle, al abrirlo otra vez sigue ahí.")

    m.seccion("La voz de Hojita")
    m.parrafo("Hojita puede leer en voz alta las guías y los consejos. Se enciende o se apaga con el "
              "botón de la bocina de la burbuja (**Escuchar a Hojita** o **Silenciar la voz de "
              "Hojita**) o con **Voz de Hojita** en Preferencias (sección 12.5).")
    m.parrafo("En el navegador, la voz solo puede empezar después de un toque tuyo: si todavía no "
              "puede hablar, la burbuja enseña **Toca para escucharme**. En la aplicación de Android "
              "o iOS habla sola desde el principio.")

    m.seccion("El foco de consejos")
    m.parrafo("Mientras marcas una parcela, el foco (la bombilla) abre **Cómo marcar tu parcela**: "
              "consejos que se pasan uno a uno, la bocina y **Guíame paso a paso**. Si algo del trazo "
              "necesita tu atención, el foco lo dice primero:")
    m.imagen("el foco de consejos abierto", "media")
    m.parrafo("Con **Consejos automáticos** encendido (sección 12.5), la hoja abre los consejos sola "
              "cuando te quedas quieto; apagado, solo salen al tocar el foco. En el registro, cada paso "
              "trae su propia tarjeta de ayuda con su foco.")

    # ── 16 ───────────────────────────────────────────────────────────────
    m.capitulo("Mensajes y soluciones")
    m.seccion("Mensajes frecuentes")
    m.parrafo("Los mensajes que más aparecen, y lo que conviene hacer:")
    m.tabla(["Mensaje", "Dónde", "Qué hacer"], [
        ["Necesitas una cuenta", "Mi Resumen, Mi perfil, avisos", "Entra con tu cuenta o crea una (sección 2.4)."],
        ["Marca al menos tres esquinas en el mapa", "Registro", "Vuelve al trazado y completa la figura."],
        ["Asigna al menos un cultivo para continuar", "Paso 2", "Pinta al menos un mecate con un cultivo."],
        ["Elige cómo vas a regar la parcela", "Paso 3", "Elige un método para todo o para cada cultivo."],
        ["Ponle un nombre a la parcela", "Paso 5", "Escribe el nombre."],
        ["Falta superficie o ubicación para poder calcular.", "Detalle", "Vuelve a trazar la parcela."],
        ["Elegiste «…», falta guardarlo", "Detalle", "Toca **Guardar los ajustes**."],
        ["… le falta marcar su pozo.", "Detalle", "Usa **Mover el pozo y la bomba** en la tarjeta."],
        ["… mecates se quedaron sin tubería", "Detalle", "Devuélvelos en **Quitar tubería**, en el paso 4."],
        ["Hay que volver a calcular", "Tarjeta", "Abre el detalle y toca **Recalcular**."],
        ["Tienes un cálculo sin guardar", "Tarjeta", "Abre **Ver más información** y toca **Guardar la propuesta**."],
        ["Llegaste a las 6 parcelas dimensionadas del piloto.", "Detalle", "Elimina el dimensionamiento de otra parcela."],
        ["No se pudo generar la propuesta", "Avisos", "Toca **Volver a generar**."],
        ["El pozo de la Zona N queda a X m de tubería…", "Paso 4 y detalle", "Si hay agua más cerca del cultivo, mueve el pozo; si no, es un gasto a considerar."],
        ["Ciudad 3D no está disponible ahora mismo.", "Mapa", "Usa Satélite o Topográfico y vuelve a intentar más tarde."],
        ["El navegador se llevó el dibujo del mapa.", "Mapa", "Toca **Volver a cargar el mapa**."],
        ["Estamos en mantenimiento", "Toda la app", "Espera y toca **Reintentar ahora**."],
        ["Cerramos tu sesión por seguridad", "Toda la app", "Vuelve a entrar. Si no reconoces lo que pasó, cambia tu contraseña (sección 11.4)."],
        ["Desactivado con el tema Industrial…", "Ajustes del mapa", "Cielo y nubes no van con ese tema. Elige **Natural** en **Tema del mapa** para tenerlos."],
    ], [62, 38, 85])


def contraportada(m):
    m.contraportada([
        ("Soporte", "soporte@simdes.mx"),
        ("Sitio web", "simdes.mx"),
        ("SIMDES · Milpa Maya Yucatán", "Centro de Investigación Científica de Yucatán"),
    ])
