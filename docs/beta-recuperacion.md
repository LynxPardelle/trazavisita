# Recuperación y costos de la beta de TrazaVisita

## Comprobación de recuperación

La prueba de desarrollo usa una orden sintética cerrada durante el piloto. El operador obtiene el identificador y la organización del recibo de ese piloto y ejecuta desde la raíz:

```powershell
python tools/verify-restore.py --organization "<organización-del-piloto>" --order-id "<UUID-de-la-orden>"
```

El programa requiere Python con boto3 y una identidad de plataforma en la cuenta de desarrollo. Resuelve la tabla desde el stack, crea un backup bajo demanda y lo restaura en una tabla distinta. Compara el contenido completo de la orden y los cuatro eventos de su historial usando SHA-256. Registra la duración observada y elimina la tabla de prueba y el backup después de una comparación satisfactoria. Las credenciales, el contenido de la orden y las identidades de los actores quedan fuera del informe. Esta prueba cubre DynamoDB. La restauración de los archivos de evidencia almacenados en S3 tiene un alcance distinto. [Restauración de DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/CreateBackup.html).

## Costos y alertas

El 4 de diciembre de 2026 a las 00:56 UTC se comprobó que la clave de asignación de costos `Project` está activa desde el 14 de octubre. El filtro del producto es `Project=TrazaVisita`. Las API de Cost Explorer muestran los importes facturados por AWS con retraso. AWS actualiza sus cifras al menos una vez cada 24 horas y algunos datos pueden llegar después. La ausencia de cargos inmediatos durante un despliegue debe leerse junto con las métricas de uso del ambiente. [Actualización de datos de Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-what-is.html).

En la consulta anterior al primer despliegue, AWS Budgets mostraba un presupuesto compartido de 10 USD mensuales para Lambda, API Gateway, CloudFront, DynamoDB, Route 53 y S3. El umbral de pronóstico del 80 % estaba en alarma y el umbral de costo real del 100 % estaba en estado OK. El presupuesto general de 40 USD mostraba alertas reales al 50 % y 80 %, y de pronóstico al 100 %, todas en estado OK. No había un presupuesto dedicado con filtro `Project=TrazaVisita`. Estos estados corresponden al conjunto de la cuenta. Las consultas fueron de sólo lectura.
