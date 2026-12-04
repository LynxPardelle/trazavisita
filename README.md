# TrazaVisita

La [beta por invitación](https://trazavisita-testing.lynxpardelle.com/) está disponible en el ambiente de pruebas. Usa una cuenta de tu equipo y datos sintéticos. En el primer acceso, Cognito solicita cambiar la contraseña temporal. Los coordinadores asignan órdenes y los operadores registran el inicio y el cierre de la visita con evidencia.

Agenda y seguimiento de órdenes de servicio para cuadrillas. Un coordinador crea una orden, asigna una unidad y consulta el historial. El operador inicia la visita, registra evidencia y la cierra. Dominio de producción configurado: `trazavisita.lynxpardelle.com`.

## Aplicación

Angular standalone y NgRx SignalStore, con renderizado por petición en una Lambda Node.js 24 detrás de CloudFront. La API del mismo origen dirige las peticiones a las Lambdas de salud, identidad, despacho y evidencia. Cognito autentica al usuario y el backend resuelve organización, rol y unidades mediante su membresía activa. DynamoDB guarda órdenes y reservas. La evidencia se sube a S3 privado con autorizaciones temporales.

## Verificación local

Usar Node 24 desde la raíz:

```sh
npm --prefix services ci
npm --prefix web ci
npm test
npm run check:config
npm run test:web
npm run build:web
npm run package:web
npm run smoke:web
```

El paquete verificable de Lambda queda en `web/dist/trazavisita/`. El piloto en AWS y la activación de los dominios se registran por separado. Las órdenes del piloto utilizan usuarios y datos sintéticos.

- [Producto](docs/PRODUCTO.md) y [arquitectura](docs/architecture/ARCHITECTURE.md)
- [Plan y criterios de aceptación](plan/architecture-foundation-1.md)
- [Base local](docs/BASE-LOCAL.md), [operación](docs/operacion.md), [membresías](docs/membresias.md) y [promoción](docs/promocion.md)
- [Verificación](docs/VERIFICACION.md) y [procedencia](docs/PROVENANCE.md)
