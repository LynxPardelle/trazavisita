# Operación de TrazaVisita

Los stacks del API se llaman `trazavisita-development`, `trazavisita-testing` y `trazavisita-production`. Los de web añaden el sufijo `-web`. Cada uno utiliza la rama asignada en [promoción](promocion.md). Preparar las dependencias y comprobar el paquete con el [recorrido local](BASE-LOCAL.md).

## Entrega por ambiente

El job de entrega de `.github/workflows/ci.yml` requiere CI satisfactorio y la variable de repositorio `ENABLE_AWS_DEPLOY=true`. La primera instalación usa un change set revisado por plataforma. Las entregas posteriores reutilizan paquetes de CI y roles acotados por ambiente. Configurar en cada GitHub Environment autorizado:

| Variable | Uso |
| --- | --- |
| AWS_REGION, AWS_DEPLOY_ROLE_ARN | Región de ejecución y rol OIDC, restringido al repositorio, ambiente y recursos de los dos stacks. |
| AWS_CFN_ROLE_ARN, SAM_ARTIFACT_BUCKET | Rol delegado a CloudFormation y bucket regional. Los ZIP se separan por prefijo de ambiente y SHA-256. |
| WEB_CERTIFICATE_ARN | Certificado emitido en us-east-1 que cubra el host exacto. |
| WEB_HOSTED_ZONE_ID | Zona pública de lynxpardelle.com que recibirá únicamente los alias A y AAAA del ambiente. |

Revisar el change set de ambos stacks antes de activar la entrega. El workflow despliega la API, comprueba health y pasa sus outputs de cliente, dominio Cognito y API al stack web. Usa el mismo paquete SSR que pasó CI. La comprobación pública espera HTML renderizado, el identificador de ambiente en health y 401 de sesión sin token. El bucket de evidencia permite cargas del origen exacto del frontend.

## Recuperación y datos

Revertir el commit por el mismo carril. Recuperar una versión previa del frontend junto con la API compatible. Las tablas y el bucket retenidos conservan datos y generan costos aun después de retirar código. Definir la caducidad de las versiones de evidencia y el acceso administrativo antes del piloto con clientes. Comprobar DynamoDB PITR de producción y la restauración a una tabla separada. Para el piloto sintético, registrar el backup utilizado en development/testing, donde PITR no se habilita por defecto. Las URLs firmadas, tokens y datos de órdenes quedan fuera de logs e informes.

El [plan](../plan/architecture-foundation-1.md) especifica el orden para verificar aislamiento, reservas concurrentes y cierre con evidencia. La identidad de aplicación se administra mediante [membresías](membresias.md).

## Retención de la beta y acceso

La beta admite equipos invitados. El alta del usuario en Cognito y su membresía son necesarias para abrir la agenda. Los pilotos y la organización de demostración usan datos sintéticos. El responsable puede revocar el acceso mediante el procedimiento de membresías.

S3 inicia la expiración de la versión actual de cada evidencia después de 30 días en ambientes inferiores y 90 en producción. Una versión sustituida o marcada para borrar expira después de otros 30 o 90 días desde que deja de ser actual. La eliminación es asíncrona. El historial de la orden conserva su referencia; después de la retención, el archivo deja de estar disponible. Los logs de aplicación se conservan 14 días. La beta mantiene las órdenes hasta el cierre del piloto. El propietario decide la política definitiva antes de incorporar expedientes de clientes.

La entrega recurrente usa el rol GitHub del ambiente, un prefijo independiente de artefactos y un rol de CloudFormation limitado al mantenimiento del código. La primera instalación o un cambio en IAM, DNS o almacenamiento requiere aplicar por separado el change set estructural con la identidad de plataforma.
