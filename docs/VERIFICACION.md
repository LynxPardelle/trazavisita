# Verificación de TrazaVisita

## Beta por invitación · 3 de diciembre de 2026 (Ciudad de México)

Las APIs y los frontends de development y testing se instalaron con los commits previamente aprobados c71d881 y 5057878. En ambos ambientes se comprobó TLS con el subdominio real, Angular SSR en la portada y el callback, el bundle JavaScript, configuración pública, health del ambiente y 401 en sesión anónima. Los usuarios de prueba accedieron por el flujo de código + PKCE de Cognito. En el navegador se comprobó la creación, la recuperación del conflicto sin perder el formulario y el cierre con evidencia. El piloto de API usó organizaciones sintéticas independientes.

| Piloto | Órdenes | Reservas aceptadas / conflictos | Duplicados por reintento | Descarga S3 | Historial del cierre | Duración del recorrido de API |
| --- | ---: | --- | ---: | --- | ---: | ---: |
| development | 2 | 1 / 1 | 0 | 68 bytes idénticos | 4 eventos | 8,139 s |
| testing | 2 | 1 / 1 | 0 | 68 bytes idénticos | 4 eventos | 8,275 s |

Las duraciones son de un recorrido sintético por ambiente. El informe de [recuperación y costos](beta-recuperacion.md) registra por separado la prueba de restauración y el período de facturación consultado. En testing se comprobó en Edge que una invitación exige cambiar la contraseña antes de abrir la agenda. Se retiraron los siete usuarios de QA y sus membresías. El acceso de primer uso del propietario se conserva en su perfil de Windows, fuera de Git.

## Preparación previa al despliegue

El 3 de diciembre de 2026 se verificaron las plantillas SAM de API y web con cfn-lint 1.60.1. La transformación de SAM protege nueve operaciones con Cognito JWT y conserva público el health. El build de Angular y el paquete SSR se comprobaron invocando la Lambda localmente: HTML para la portada y el callback, configuración de Cognito, archivo JS y favicon.

Con usuarios y órdenes sintéticos se verificaron en DynamoDB Local la exclusión de dos reservas simultáneas, reintentos con la misma clave, versiones antiguas, historial, altas concurrentes de membresía y revocación. En Edge se recorrieron la creación, el conflicto de asignación, la visita y el cierre en escritorio y móvil con la API y el almacenamiento simulados. La firma de S3 se probó con el SDK y credenciales sintéticas. Quedan pendientes el login de Cognito, la transferencia de evidencia en S3, el dominio público y el piloto contra AWS real.

El nombre de producto y el repositorio cambiaron a TrazaVisita. GitHub conservó el ID 1464552661 y las tres reglas activas. Los enlaces de noviembre que siguen corresponden al nombre anterior. Las futuras verificaciones de entrega deben registrar SHA, ambiente y resultado.

# Verificación histórica de la base

Fecha: 2026-11-19.

- 10 pruebas Node de dominio, health, mapeo de ambientes y recorrido HTTP local aprobadas.
- 3 pruebas Angular de carga, fallo/reintento y respuesta inválida aprobadas.
- Build Angular production aprobado. Development y testing definidos por separado.
- Plantilla SAM validada con cfn-lint 1.60.1 sin hallazgos.
- Mapeo development/development, testing/testing y production/main comprobado; stacks separados.
- Dependencias web de producción: auditoría sin hallazgos; los cinco lockfiles resuelven el mismo conjunto de dependencias.
- Código nuevo; sin copiar datos, contenido ni marcas de los repositorios de origen.

GitHub tiene tres rulesets activos sin bypass; testing y main requieren PR, zoo/ci y su check de origen de GitHub Actions (app 15368). Los tres GitHub Environments están restringidos a sus ramas exactas. El despliegue AWS está desactivado. Identidad, persistencia de negocio, alojamiento web y el primer piloto siguen en el plan. Las pruebas puras no acreditan autorización ni transacciones distribuidas.

## Configuración remota confirmada

- integrity: https://github.com/LynxPardelle/servicios-en-campo/rules/27667624
- testing: https://github.com/LynxPardelle/servicios-en-campo/rules/27667630
- production: https://github.com/LynxPardelle/servicios-en-campo/rules/27667635

ENABLE_AWS_DEPLOY=false comprobado como variable del repositorio. Las promociones se registran en el historial de pull requests y sus checks; los merge commits conservan el origen development → testing → main.

## CI ejecutado en GitHub

La ejecución manual https://github.com/LynxPardelle/servicios-en-campo/actions/runs/44594853888 terminó success sobre ee075b2175ba0a9272200ba5a6a82abcfbf9c202. Incluye pruebas Node y Angular, lint SAM y build de producción. No desplegó AWS. Los cambios posteriores son documentación y referencia de configuración.

## Comprobación inicial de bloqueo

Se intentó actualizar development directamente a testing y main mediante la API Git refs. GitHub rechazó ambos intentos con HTTP 422 y Repository rule violations; no cambiaron los carriles protegidos.

El PR de diagnóstico https://github.com/LynxPardelle/servicios-en-campo/pull/1 fue creado para observar el rechazo development → main. En la preparación inicial no apareció la ejecución; la comprobación posterior sí obtuvo el failure nativo registrado abajo. Se cerró sin fusionar. El estado inicial de disparos pendientes se reemplaza con la recuperación registrada más abajo. Las reglas permanecen activas.

Se configuraron dos políticas explícitas de Actions: promocion.yml sólo permite pull_request_target; ci.yml sólo push, pull_request y workflow_dispatch. Esas políticas y los IDs de rulesets están en .github/settings-reference.json. No se redujeron los checks ni se habilitó bypass.

Ver [diagnóstico de eventos](ACTIONS-EVENTOS.md) para reproducir y presentar evidencia a soporte. La cuenta API está autenticada. La verificación posterior utiliza eventos automáticos genuinos de GitHub, con evidencia por ejecución.

## Recuperación automática verificada

CI por push: https://github.com/LynxPardelle/servicios-en-campo/actions/runs/44615082071 — success. Gate negativo de procedencia: https://github.com/LynxPardelle/servicios-en-campo/actions/runs/44615412101 — failure esperado, PR BLOCKED y cerrado sin merge. Se eliminó la sonda temporal; permanecen los workflows de producto, las reglas, la app15368 y cero bypass. Ver [prueba estructurada](actions-proof.json) y [procedimiento de promoción](promocion.md). Las promociones válidas y sus merge SHA se conservan en el historial de PR de GitHub.
