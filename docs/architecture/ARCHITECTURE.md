# Arquitectura cloud de TrazaVisita

El producto separa identidad, despacho, evidencia y presentación en funciones AWS Lambda con roles, memoria y escalado propios. Se promueven en el mismo repositorio para probar juntos sus contratos. SAM gestiona dos stacks por ambiente: API y datos (`infra/template.yaml`), y entrega web (`infra/web.yaml`). El esquema de recursos está en [diagram.mmd](diagram.mmd).

| Límite | Contrato y responsabilidad | Datos |
| --- | --- | --- |
| Web | CloudFront envía las páginas a Angular SSR por Function URL con IAM/OAC. Lambda sirve HTML y el bundle del navegador. NgRx SignalStore mantiene el estado de la sesión y las órdenes en el navegador. | Solo configuración pública de Cognito y assets del build. |
| Identidad | Cognito emite tokens mediante código con PKCE. HTTP API comprueba emisor, audiencia y scope. La sesión se resuelve por el `sub` validado. | Tabla privada de membresías. Alta y revocación administrativas. |
| Despacho | Alta, asignación, transiciones e historial. El backend comprueba el rol y la unidad asignada. | DynamoDB bajo demanda. Comandos condicionales, versión esperada, actor, reservas e idempotencia. |
| Evidencia | Autoriza la carga, confirma el objeto subido y emite enlaces temporales de lectura. | S3 privado con versionado y cifrado. Consulta la orden y mantiene metadatos asociados en la tabla operativa. |
| Salud | `GET /api/health` público informa del servicio y el ambiente. | Sin acceso a datos de negocio. |

La tabla operativa es una dependencia explícita entre despacho y evidencia. El cierre necesita vincular una carga confirmada a su orden. No se ha introducido una cola ni un servicio de notificaciones sin un consumidor definido.

## Agenda y aislamiento

Cada reserva ocupa tramos de 15 minutos de una unidad dentro de una organización, por hasta ocho horas. La operación condicional agrupa reservas, actualización de la orden, historial y resultado idempotente. El navegador envía instantes con zona. El servidor obtiene la organización, el rol y las unidades de la membresía activa. Las políticas IAM separan los accesos de las funciones y los enlaces de S3 tienen una vigencia limitada.

## Entrega web

El patrón de referencia es el frontend SSR de SaldoEvento. Aquí el bundle inicial y los assets con hash viajan en el mismo paquete que el renderizador. CloudFront conserva JS y CSS en caché y dirige `/api/*` a API Gateway con el token del navegador. El HTML, el callback y la configuración pública se sirven sin caché compartida. El origen de renderizado se obtiene de configuración por ambiente. Las credenciales y los datos de una sesión no se incorporan al HTML.

| Rama | Ambiente | Host |
| --- | --- | --- |
| development | development | trazavisita-dev.lynxpardelle.com |
| testing | testing | trazavisita-testing.lynxpardelle.com |
| main | production | trazavisita.lynxpardelle.com |

Cada ambiente utiliza su pool Cognito, tabla de membresías, tabla de operación y bucket de evidencia. La distribución requiere un certificado ACM en us-east-1 que cubra el host y la zona pública de Route 53. El despliegue está sujeto a OIDC por ambiente y al control documentado en [promoción](../promocion.md).
