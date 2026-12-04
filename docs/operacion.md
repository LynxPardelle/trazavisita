# Operación de TrazaVisita

Los stacks del API se llaman `trazavisita-development`, `trazavisita-testing` y `trazavisita-production`. Los de web añaden el sufijo `-web`. Cada uno utiliza la rama asignada en [promoción](promocion.md). Preparar las dependencias y comprobar el paquete con el [recorrido local](BASE-LOCAL.md).

## Entrega por ambiente

El job de entrega de `.github/workflows/ci.yml` requiere CI satisfactorio y la variable de repositorio `ENABLE_AWS_DEPLOY=true`. La preparación mantiene el interruptor desactivado. Configurar en cada GitHub Environment autorizado:

| Variable | Uso |
| --- | --- |
| AWS_REGION, AWS_DEPLOY_ROLE_ARN | Región de ejecución y rol OIDC, restringido al repositorio, ambiente y recursos de los dos stacks. |
| WEB_CERTIFICATE_ARN | Certificado emitido en us-east-1 que cubra el host exacto. |
| WEB_HOSTED_ZONE_ID | Zona pública de lynxpardelle.com que recibirá únicamente los alias A y AAAA del ambiente. |

Revisar el change set de ambos stacks antes de activar la entrega. El workflow despliega la API, comprueba health y pasa sus outputs de cliente, dominio Cognito y API al stack web. Usa el mismo paquete SSR que pasó CI. La comprobación pública espera HTML renderizado, el identificador de ambiente en health y 401 de sesión sin token. El bucket de evidencia permite cargas del origen exacto del frontend.

## Recuperación y datos

Revertir el commit por el mismo carril. Recuperar una versión previa del frontend junto con la API compatible. Las tablas y el bucket retenidos conservan datos y generan costos aun después de retirar código. Definir la caducidad de las versiones de evidencia y el acceso administrativo antes del piloto con clientes. Comprobar DynamoDB PITR de producción y la restauración a una tabla separada. Para el piloto sintético, registrar el backup utilizado en development/testing, donde PITR no se habilita por defecto. Las URLs firmadas, tokens y datos de órdenes quedan fuera de logs e informes.

El [plan](../plan/architecture-foundation-1.md) especifica el orden para verificar aislamiento, reservas concurrentes y cierre con evidencia. La identidad de aplicación se administra mediante [membresías](membresias.md).
