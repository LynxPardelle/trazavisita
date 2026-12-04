# Plan de TrazaVisita

Actualizado el 3 de diciembre de 2026. El producto permite planificar, atender y cerrar una visita con evidencia verificable. La validación del piloto precede a la promoción a producción.

| Tarea | Entregable y aceptación | Estado |
| --- | --- | --- |
| TASK-001 · Base | Salud pública, reglas de dominio y tres ambientes aislados con controles de promoción. | Base completada. |
| TASK-002 · Identidad | Cognito/JWT en API Gateway. Resolver organización, rol y unidades por membresía activa del sujeto. Denegar token ausente, organización ajena y acceso a órdenes fuera de asignación. Alta/revocación administrativa. | Sesiones reales verificadas con Cognito en development y testing. |
| TASK-003 · Operación | Crear, asignar e iniciar órdenes. Validar versión esperada y guardar resultado idempotente, historial y reserva de todos los tramos en una transacción DynamoDB. Tramos de 15 minutos, máximo 8 horas. Dos órdenes que compiten por la misma unidad y horario deben producir una sola reserva. | Reserva concurrente, versión e idempotencia verificadas en ambos ambientes AWS. |
| TASK-004 · Aplicación | Angular standalone, NgRx SignalStore y SSR en Lambda. Crear dos órdenes, resolver un conflicto sin perder los datos del formulario y cerrar con evidencia. CloudFront entrega el frontend y dirige la API al mismo origen. | SSR publicado en los subdominios de development y testing; flujo con usuarios sintéticos en navegador. |
| TASK-005 · Evidencia | Autorizar subida a S3 y lectura temporal. Confirmar tamaño, tipo, orden y versión del objeto. Comprobar que el cierre requiere evidencia confirmada perteneciente a la orden. | Carga, confirmación y lectura de la versión real de S3 verificadas en development y testing. |
| TASK-006 · Piloto | Ejecutar el recorrido en development y repetir en testing. Medir asignaciones, conflictos, tiempo y errores. Probar restauración separada, decidir retención y revisar costos antes de promover a main. | Pilotos en ambos ambientes completados. Ver los recibos de [verificación](../docs/VERIFICACION.md) y [recuperación](../docs/beta-recuperacion.md) antes de la promoción final. |

## Arquitectura y nombres de ambiente

`infra/template.yaml` define los servicios backend. Identidad, despacho y evidencia tienen funciones y roles propios. `infra/web.yaml` define la aplicación Angular en Lambda y la distribución CloudFront. Las páginas, los bundles y la configuración de Cognito pertenecen a la versión web del mismo commit. La producción corresponde a `trazavisita.lynxpardelle.com`; development y testing utilizan `trazavisita-dev.lynxpardelle.com` y `trazavisita-testing.lynxpardelle.com`. Ver [arquitectura](../docs/architecture/ARCHITECTURE.md).

## Ejecución del piloto

1. Aprobar el despliegue del ambiente, revisar rol OIDC, presupuesto, certificado ACM y zona pública. Examinar por separado los cambios de API/datos y web/DNS. Ver [operación](../docs/operacion.md).
2. En development, verificar el HTML SSR y sus assets, `GET /api/health`, un 401 sin token y los permisos del operador sobre una orden ajena. Crear membresías sintéticas con el procedimiento administrativo.
3. Con dos coordinadores o comandos concurrentes, competir por un mismo horario, repetir una petición con la misma clave y comprobar que se conserva un único resultado. Reintentar con una versión vieja. Guardar resultados y versiones.
4. Con una unidad asignada, iniciar visita, adjuntar evidencia sintética, cerrar y leer historial. Comprobar acceso cruzado denegado, revocación de la membresía y rechazo de una carga inválida.
5. Repetir en testing, comprobar restauración en recursos separados, costos, retención y métricas. Anotar commit, ambiente y resultado de cada recorrido en [verificación](../docs/VERIFICACION.md). Promover por PR con checks solo al completar la aceptación.
