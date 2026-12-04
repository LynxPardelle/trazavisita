# Alta y revocación de membresías

Las altas del piloto se realizan con una identidad administrativa del ambiente. El pool de Cognito acepta altas por administrador. Las funciones de la API sólo tienen lectura en la tabla de membresías. El cliente Angular inicia sesión en Cognito mediante código de autorización con PKCE.

1. Con un stack disponible en el ambiente inferior, obtiene `UserPoolId` y `MembershipsTableName` de sus salidas. Comprueba el perfil y la región contra la cuenta del ambiente.
2. Crea un usuario sintético en ese pool mediante el canal administrativo y obtén el atributo `sub` desde Cognito. Un correo o un nombre de usuario pueden cambiar. El identificador de la membresía es el UUID `sub`.
3. Instala las dependencias del servicio con `npm --prefix services ci`. Desde la raíz, sustituye los marcadores por las salidas del ambiente y el identificador del usuario. Los comandos siguientes realizan escrituras en la tabla especificada.

```powershell
node services/identity/admin.mjs grant --table "<MembershipsTableName>" --sub "<sub-coordinador>" --org piloto-a --role coordinator
node services/identity/admin.mjs grant --table "<MembershipsTableName>" --sub "<sub-operador>" --org piloto-a --role operator --unit unidad-a
node services/identity/admin.mjs revoke --table "<MembershipsTableName>" --sub "<sub-operador>" --org piloto-a
```

`grant` reemplaza el rol y el conjunto completo de unidades del usuario en esa organización. Se puede repetir `--unit` para operadores con varias unidades. El directorio por sujeto permite una organización activa por usuario del pool. La transacción une el directorio y la membresía identificada por sujeto y organización. Para trasladar un usuario, revoca la membresía anterior y concede la nueva. La revocación conserva la fila inactiva. El administrador requiere `dynamodb:PutItem`, `dynamodb:UpdateItem` y `dynamodb:DeleteItem` únicamente sobre la tabla de membresías del ambiente.

Para verificar el aislamiento, inicia sesión con usuarios sintéticos distintos de cada organización y comprueba `GET /api/session`, el listado de órdenes y el acceso a una orden ajena. Comprueba también que un operador sólo pueda actuar sobre órdenes de sus unidades. Después de revocar, la siguiente solicitud autenticada debe devolver 403 incluso con un access token todavía vigente. `GET /api/health` permanece público.

Para probar las transacciones del directorio con DynamoDB Local en ejecución, ajusta `DYNAMODB_LOCAL_PORT` (8000 por defecto) y ejecuta `node --test services/identity/dynamodb-local.integration.mjs`. El proceso usa credenciales sintéticas y una tabla temporal en `127.0.0.1`. Comprueba altas simultáneas en dos organizaciones, cambio de rol, revocación y traslado.
