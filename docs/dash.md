# Propuesta de resumen y dashboard para SIMDES

Documento basado en el backend de `backend/`.

## Contexto funcional

SIMDES no es una plataforma de monitoreo en tiempo real. El backend esta orientado a:

- registrar parcelas
- analizar clima y GIS
- dimensionar sistemas de riego solar fotovoltaico
- guardar proyectos de dimensionamiento
- generar reportes
- administrar catalogos y auditoria

Por eso, el resumen y el dashboard deben mostrar estado de propuestas, analisis climaticos y trazabilidad del proceso, no telemetria en vivo.

## Roles que aparecen en el backend

El seed del proyecto crea estos roles base:

- admin
- tecnico
- consultor

En la capa de autorizacion se maneja RBAC por nivel, con permisos mas altos para administracion y permisos medios para operacion tecnica.

## Que podria salir en el resumen para todos los roles

El resumen comun debe servir como una vista rapida del estado de trabajo del usuario. Los bloques mas utiles, segun el backend, serian:

- Parcelas registradas: total de parcelas, activas, en evaluacion e inactivas.
- Proyectos de dimensionamiento: total, borradores, calculados, aprobados e instalados.
- Resultados recientes: ultimo proyecto calculado, ultimo clima consultado y ultimo reporte generado.
- Resumen por parcela: nombre, cultivo, area, municipio, estado de parcela, distancia a pozo y altura de bombeo.
- Resumen de dimensionamiento: deficit hidrico, CDT, potencia FV, numero de paneles y costo total estimado.
- Resumen climatico: HSP promedio, ET0, evaporacion, precipitacion y nivel freatico por municipio o por mes.
- Catalogo sugerido: bomba, panel y controlador seleccionados para el proyecto mas reciente.
- Reportes disponibles: propuesta, tecnico y resumen.

### Tarjetas de resumen recomendadas

- Total de parcelas
- Total de proyectos
- Proyectos en borrador
- Proyectos calculados
- Costo total estimado de propuestas
- HSP promedio del periodo actual
- ET0 promedio
- Reportes generados

### Graficas o paneles utiles

- Evolucion mensual del deficit hidrico.
- Evolucion mensual de irradiacion y evaporacion.
- Distribucion de proyectos por estado.
- Distribucion de parcelas por cultivo y municipio.
- Comparacion de costo estimado por proyecto.

## Resumen por rol

### Consultor

Debe ver una vista de lectura rapida y sin acciones criticas.

- Mis parcelas registradas.
- Mis proyectos de dimensionamiento.
- Ultimo resultado calculado.
- Catalogo de equipos sugeridos.
- Reportes descargables.
- Condiciones climaticas del municipio o de la parcela.
- Estado general de cada proyecto.

Este rol no deberia ver configuraciones globales, auditoria ni datos de otros usuarios.

### Tecnico

Debe ver la vista operativa completa para trabajar propuestas y ajustes.

- Parcelas a su cargo.
- Proyectos guardados y su estado.
- Calculadora de dimensionamiento.
- Seleccion de bomba, panel y controlador.
- Detalle tecnico del proyecto: deficit, CDT, potencia hidraulica, potencia FV, numero de paneles y costo.
- Analisis GIS: area, buffer, cercania a pozos y clima por parcela.
- Reportes generados y su version mas reciente.
- Alertas de parcelas sin municipio, sin cultivo o sin datos suficientes para calcular.

Este rol necesita herramientas para crear, editar y revisar propuestas, pero no debe administrar usuarios ni auditar la plataforma completa.

### Admin

Debe ver todo lo del tecnico mas la operacion global de la plataforma.

- Todos los usuarios.
- Todos los roles y asignaciones.
- Todas las parcelas.
- Todos los proyectos.
- Todos los reportes.
- Catalogo activo e inactivo.
- Auditoria de cambios.
- Estadisticas globales de cultivos y municipios.
- Correlacion climatica global.
- Indicadores de uso y actividad.

## Dashboard para tecnicos y administradores

El dashboard principal deberia concentrar la parte operativa del sistema:

### 1. Vista superior

- Tarjetas de KPIs.
- Filtro por municipio, mes, cultivo y estado del proyecto.
- Selector rapido de parcela.

### 2. Bloque de mapa

- Mapa de parcelas.
- Capas climaticas.
- Capas de pozos.
- Resumen visual de ubicacion y riesgo.

### 3. Bloque de dimensionamiento

- Formulario rapido para calcular.
- Resultado con bomba, panel y controlador sugeridos.
- Costo total estimado.
- Numero de paneles.
- HSP y deficit hidrico.

### 4. Bloque de seguimiento tecnico

- Lista de proyectos recientes.
- Estado del proyecto.
- Descarga de reportes.
- Observaciones tecnicas.

### 5. Bloque administrativo

Solo para admin:

- Usuarios activos e inactivos.
- Roles asignados.
- Auditoria reciente.
- Catalogo vigente.
- Estadisticas globales por municipio y cultivo.

## Sugerencia de estructura de pantalla

### Para todos

1. Cabecera con saludo, rol y municipio principal.
2. Tarjetas de resumen.
3. Grafica principal de proyectos o clima.
4. Ultimos proyectos y reportes.

### Para tecnico

1. Resumen general.
2. Mapa y analisis GIS.
3. Dimensionamiento y seleccion de equipos.
4. Reportes y observaciones.

### Para admin

1. Resumen general.
2. Mapa y estadisticas globales.
3. Gestion de usuarios y roles.
4. Auditoria, catalogos y salud operacional.

## Regla importante de contenido

No mostrar paneles de monitoreo en tiempo real, sensores ni telemetria viva. El dashboard debe hablar de:

- dimensionamiento
- propuesta tecnica
- clima historico o mensual
- estado de proyectos
- trazabilidad administrativa

## Conclusion

Con lo que expone el backend, el resumen ideal de SIMDES debe centrarse en proyectos de dimensionamiento, parcelas, clima, reportes y catalogo de equipos. El dashboard tecnico debe ayudar a construir propuestas y el dashboard de admin debe controlar usuarios, auditoria y estadisticas globales.