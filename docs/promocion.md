# Ambientes y promoción

| Ambiente GitHub | Rama exacta | Stack |
| --- | --- | --- |
| development | development | trazavisita-development |
| testing | testing | trazavisita-testing |
| production | main | trazavisita-production |

El cambio entra en development. Se promueve por PR development → testing → main usando merge commits. Testing y main requieren zoo/ci y zoo/promotion/testing o zoo/promotion/production. Los tres carriles bloquean borrado y force push; no hay bypass configurado.

El control de origen usa pull_request_target de metadatos exclusivamente, sin checkout ni ejecución del código del PR. Comprueba la rama de origen y el ID del mismo repositorio. CI usa pull_request con permisos de lectura y no obtiene credenciales AWS.

Se conserva el modelo de cero aprobaciones obligatorias de la primera ronda para que un propietario individual pueda promover. Estas reglas exigen PR, origen y pruebas; no acreditan revisión humana independiente. El administrador puede modificar las reglas. development admite integración directa y PR desde feature.

## Conexión AWS pendiente

El deploy está desactivado por defecto: sólo se habilita con ENABLE_AWS_DEPLOY=true como variable de repositorio después de configurar y probar los ambientes. AWS_DEPLOY_ROLE_ARN y AWS_REGION son variables de cada GitHub Environment; no se almacenan claves AWS de larga duración. El rol debe aceptar OIDC aud=sts.amazonaws.com y sub=repo:LynxPardelle/trazavisita:environment:<ambiente>, limitado a su stack y recursos.

El job depende de CI y comprueba la rama. Despliega primero el backend y después el stack web del ambiente con el paquete SSR verificado. Comprueba health, HTML y el rechazo de una sesión anónima. El certificado y la zona se especifican mediante WEB_CERTIFICATE_ARN y WEB_HOSTED_ZONE_ID del ambiente.

## Verificación y reversión

Revisar Settings → Rules → Rulesets y Settings → Environments antes de promover. La evidencia de esta preparación se guarda en docs/VERIFICACION.md. Para revertir: commit de revert en development y promoción por testing y main, sin borrar ni reescribir los carriles. Tablas y buckets tienen retención; revertir código no revierte datos.

[Rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) · [OIDC en AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)

## Estado de la preparación

Las reglas remotas y los ambientes están activos. CI automático por push pasó y el gate negativo de procedencia se verificó con un evento pull_request_target. Ver [verificación](VERIFICACION.md) y [eventos de Actions](ACTIONS-EVENTOS.md). La cadena válida se comprueba mediante PR y checks obligatorios, conservando los resultados en el historial de GitHub.

## Checks que habilitan un PR

Los checks obligatorios deben provenir de eventos push, pull_request o pull_request_target de la revisión correspondiente. workflow_dispatch sirve para diagnóstico y no sustituye el check obligatorio de un PR.
