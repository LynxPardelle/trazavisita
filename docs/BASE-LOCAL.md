# Base local de TrazaVisita

Instalar con `npm --prefix services ci` y `npm --prefix web ci`, usando Node 24. Ejecutar los comandos de verificación del [README](../README.md). El navegador Angular y el renderizador comparten la compilación `npm run build:web`. A continuación `npm run package:web` incorpora el handler y el inventario de archivos públicos y `npm run smoke:web` invoca el artefacto como Lambda.

Para inspeccionar el frontend con el health local, usar dos terminales: `npm run dev:api` y `npm run dev:web`. Angular usa localhost:4200 y el proxy dirige /api a 127.0.0.1:4201. El servidor local de health no emite tokens ni concede membresías de prueba. El inicio de sesión de un ambiente utiliza su archivo público /app-config.json, servido por la Lambda web. La gestión de membresías está descrita en [membresias.md](membresias.md).
