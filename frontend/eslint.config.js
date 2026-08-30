import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      // ── Usar algo antes de declararlo ─────────────────────────────────
      //
      // No estaba activada, y se pagó: un cálculo colocado por encima de la
      // variable de la que depende pasó el `vite build` sin una queja —es
      // JavaScript válido, el fallo ocurre al EJECUTARLO— y tumbaba Mi
      // Resumen entera con "can't access lexical declaration ... before
      // initialization". Un error que solo aparece abriendo esa pantalla es
      // justo el que tiene que cazar el linter.
      //
      // `functions: false` porque las funciones sí se elevan y declararlas
      // al final es un estilo común y correcto; lo que no se eleva —y
      // revienta— son `const` y `let`, que es lo que aquí se vigila.
      // En AVISO y no en error, a conciencia: los catorce casos que quedan
      // en el proyecto son usos dentro de callbacks y efectos —código que
      // corre DESPUÉS del render, cuando la declaración ya existe— y varios
      // están en bloques con comentarios que explican por qué van en ese
      // orden. Reordenarlos todos ahora es tocar mucho para arreglar nada.
      //
      // Lo que importa es que la regla APAREZCA: un caso nuevo sube el
      // contador del lint, que es lo que se mira antes de cada entrega, y
      // eso basta para no repetir el de Mi Resumen.
      'no-use-before-define': ['warn', {
        functions: false,
        classes: true,
        variables: true,
      }],
    },
  },
])
