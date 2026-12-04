# Recuperación y costos de la beta de TrazaVisita

## Comprobación de recuperación

La prueba de desarrollo usa una orden sintética cerrada durante el piloto. El operador obtiene el identificador y la organización del recibo de ese piloto y ejecuta desde la raíz:

```powershell
python tools/verify-restore.py --organization "<organización-del-piloto>" --order-id "<UUID-de-la-orden>"
```

El programa requiere Python con boto3 y una identidad de plataforma en la cuenta de desarrollo. Resuelve la tabla desde el stack, crea un backup bajo demanda y lo restaura en una tabla distinta. Compara el contenido completo de la orden y los cuatro eventos de su historial usando SHA-256. Registra la duración observada y elimina la tabla de prueba y el backup después de una comparación satisfactoria. Las credenciales, el contenido de la orden y las identidades de los actores quedan fuera del informe. Esta prueba cubre DynamoDB. La restauración de los archivos de evidencia almacenados en S3 tiene un alcance distinto. [Restauración de DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/CreateBackup.html).

El ensayo real de desarrollo del 4 de diciembre de 2026 solicitó el backup a las 01:04:35 UTC y la restauración a las 01:04:36. La orden de versión 4 y sus cuatro eventos coincidieron en origen y destino a las 01:08:37 UTC. Transcurrieron **242 segundos** desde la solicitud de backup hasta la comprobación del contenido. La secuencia fue `requested → assigned → in_progress → completed`. El SHA-256 del conjunto completo de atributos de la orden y los eventos fue `ba76e8e2faefea67e3c935d1678f21f8ca78ef416423a607777727c64f8239ce`.

Durante esta ejecución, DynamoDB dejó de devolver `RestoreSummary` cuando la tabla quedó activa. La primera comprobación de procedencia requirió contrastar el evento de restauración en CloudTrail con la tabla creada antes de continuar. La herramienta ahora conserva el identificador inmutable devuelto en el recibo inicial y lo coteja al verificar y retirar la tabla.

A las 01:09:13 UTC se confirmó la eliminación de la tabla restaurada y del backup temporal. La tabla de operaciones original seguía activa. Se eligió eliminar el backup de ensayo después de verificarlo para evitar almacenamiento adicional.

## Costos y alertas

El 4 de diciembre de 2026 a las 00:56 UTC se comprobó que la clave de asignación de costos `Project` está activa desde el 14 de octubre. El filtro del producto es `Project=TrazaVisita`. Las API de Cost Explorer muestran los importes facturados por AWS con retraso. AWS actualiza sus cifras al menos una vez cada 24 horas y algunos datos pueden llegar después. La ausencia de cargos inmediatos durante un despliegue debe leerse junto con las métricas de uso del ambiente. [Actualización de datos de Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-what-is.html).

La revisión previa al despliegue encontró cobertura presupuestaria compartida para los servicios que usa la beta. No se encontró un presupuesto dedicado con filtro `Project=TrazaVisita` ni alarmas CloudWatch específicas del producto. Las consultas fueron de sólo lectura.

Tras el aprovisionamiento inicial de desarrollo y pruebas, AWS confirmó la etiqueta en los cuatro stacks y en los recursos de aplicación, entre ellos diez Lambdas, cuatro tablas DynamoDB y dos buckets. A las 01:00 UTC del 4 de diciembre, Cost Explorer todavía devolvía cero filas de servicio para `Project=TrazaVisita`, métrica `UnblendedCost`, intervalo 1–4 de diciembre de 2026 inclusive, resultado estimado. El costo efectivo del piloto quedaba pendiente del ciclo de facturación.

Entre las 00:55 y las 01:05 UTC, CloudWatch contabilizó 78 invocaciones Lambda en desarrollo y 46 en pruebas. Las métricas `Errors` y `Throttles` registraron cero en ambos ambientes durante ese intervalo. La muestra incluye la navegación SSR, los controles de salud y las comprobaciones de negocio. Son invocaciones observadas en la ventana, no una estimación del importe facturado.
