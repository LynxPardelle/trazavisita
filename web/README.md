# TrazaVisita

La aplicación Angular standalone sirve la agenda de órdenes, asignación de unidades, atención en sitio, cierre con evidencia e historial. El SignalStore conserva el formulario ante conflictos de horario y reutiliza la clave de idempotencia cuando se reintenta un comando.

Desde la raíz, `npm run dev:api` y `npm run dev:web` arrancan el recorrido público local. Para probar la aplicación usa `npm run test:web`. Para compilar el navegador y el servidor SSR usa `npm --prefix web run build`. La salida se guarda en `web/dist/trazavisita/`.

El inicio de sesión usa Cognito con código de autorización y PKCE S256. La Lambda web publica el dominio de Cognito y el ID público del cliente en `/app-config.json`. El callback es `/auth/callback`. El token de acceso se conserva en memoria mientras la página permanece abierta. La agenda obtiene el rol y las unidades autorizadas de `GET /api/session`.

Las pruebas de Angular usan sesiones, horarios, órdenes y archivos sintéticos. El flujo del equipo en un ambiente AWS requiere Cognito, una membresía activa y los servicios del ambiente.
