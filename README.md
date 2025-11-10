# JSON to Table (Figma plugin)

Este repositorio incluye todo lo necesario para usar el plugin sin instalar dependencias, además del código fuente en TypeScript.

## Uso rápido (sin npm)
1. Descarga o clona este repositorio.
2. En Figma ve a `Plugins > Development > Import plugin from manifest...`.
3. Selecciona `manifest.json` dentro de esta carpeta.
4. Ejecuta el plugin desde `Plugins > Development > JSON to Table`.

Los archivos mínimos que Figma necesita (`manifest.json`, `code.js`, `ui.html`) ya están incluidos, por lo que no es necesario compilar nada para usarlo.

## Flujo de desarrollo (opcional)
1. `npm install`
2. `npm run build` para compilar `code.ts` en `code.js`.
3. Recarga el plugin en Figma (`Plugins > Development > Reload plugins`) después de cada build.

El archivo `code.ts` contiene la lógica principal en TypeScript y `ui.html` define la interfaz ligera del plugin. `code.js` es el resultado compilado que Figma ejecuta; recuerda commitearlo cuando hagas cambios para que otros usuarios puedan importar el plugin sin pasos extra.
