"""Verify a synthetic development order and its history on an isolated DynamoDB restore."""
import argparse
import base64
import hashlib
import json
import re
import time
from datetime import datetime, timezone
from uuid import UUID, uuid4

import boto3

REGION = "us-east-1"
ACCOUNT = "765932874577"
STACK = "trazavisita-development"


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def snapshot(ddb, table, org, order_id):
    tenant = "ORG#" + base64.urlsafe_b64encode(org.encode()).decode().rstrip("=")
    item = ddb.get_item(TableName=table, Key={"PK": {"S": tenant}, "SK": {"S": "ORDER#" + order_id}},
                        ConsistentRead=True).get("Item", {})
    order = item.get("order", {}).get("M", {})
    check(order.get("status", {}).get("S") == "completed" and
          order.get("client", {}).get("S", "").startswith("Piloto sintético ") and
          order.get("organizationId", {}).get("S") == org,
          "Se esperaba una orden sintética de piloto cerrada en su organización.")
    pages = ddb.get_paginator("query").paginate(
        TableName=table, ConsistentRead=True,
        KeyConditionExpression="PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues={":pk": {"S": tenant + "#ORDER#" + order_id}, ":prefix": {"S": "EVENT#"}})
    events = [row for page in pages for row in page["Items"]]
    statuses = [row["event"]["M"]["status"]["S"] for row in events]
    check(statuses == ["requested", "assigned", "in_progress", "completed"], "Hitos inesperados.")
    check(all(row["event"]["M"]["version"]["N"] == str(v) for v, row in enumerate(events, 1)),
          "Versiones de historial no consecutivas.")
    # Compare all returned DynamoDB attributes, including actor, time and evidence association.
    digest = hashlib.sha256(json.dumps([item, events], sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return {"orderAndHistorySha256": digest, "milestones": statuses, "orderVersion": order["version"]["N"]}


def verify(org, order_id):
    check(re.fullmatch(r"[A-Za-z0-9_-]{1,128}", org) and str(UUID(order_id)) == order_id, "Identificadores inválidos.")
    client = boto3.Session(region_name=REGION)
    check(client.client("sts").get_caller_identity()["Account"] == ACCOUNT, "Cuenta inesperada.")
    stack = client.client("cloudformation").describe_stacks(StackName=STACK)["Stacks"][0]
    check(stack["StackName"] == STACK and {"ParameterKey": "Stage", "ParameterValue": "development"} in stack["Parameters"],
          "El stack debe pertenecer a development.")
    source = next(o["OutputValue"] for o in stack["Outputs"] if o["OutputKey"] == "OperationsTableName")
    ddb = client.client("dynamodb")
    source_arn = ddb.describe_table(TableName=source)["Table"]["TableArn"]
    check(source_arn == f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{source}", "ARN de tabla inesperado.")
    result = snapshot(ddb, source, org, order_id)
    identifier = uuid4().hex
    target = STACK + "-restore-" + identifier
    check(target != source, "Tabla de destino inválida.")
    start = datetime.now(timezone.utc)
    backup = ddb.create_backup(TableName=source, BackupName="trazavisita-beta-" + identifier)["BackupDetails"]
    arn = backup["BackupArn"]
    check(arn.startswith(source_arn + "/backup/"), "El backup no corresponde a la tabla fuente.")
    print(json.dumps({"startedUtc": start.isoformat(), "operation": identifier}), flush=True)
    expires = time.monotonic() + 1800
    while ddb.describe_backup(BackupArn=arn)["BackupDescription"]["BackupDetails"]["BackupStatus"] != "AVAILABLE":
        check(time.monotonic() < expires, "Tiempo agotado esperando al backup.")
        time.sleep(10)
    available = datetime.now(timezone.utc)
    receipt = ddb.restore_table_from_backup(TargetTableName=target, BackupArn=arn,
                                            BillingModeOverride="PAY_PER_REQUEST")["TableDescription"]
    check(receipt["TableName"] == target and receipt.get("RestoreSummary", {}).get("SourceBackupArn", arn) == arn,
          "AWS devolvió una tabla o un backup inesperado.")
    target_id = receipt["TableId"]
    wait = {"Delay": 15, "MaxAttempts": 120}
    ddb.get_waiter("table_exists").wait(TableName=target, WaiterConfig=wait)
    restored = ddb.describe_table(TableName=target)["Table"]
    # DynamoDB may remove RestoreSummary after the table reaches ACTIVE.
    check(restored["TableId"] == target_id and restored["TableStatus"] == "ACTIVE",
          "La tabla activa no coincide con el recibo de restauración.")
    try:
        ddb.tag_resource(ResourceArn=restored["TableArn"], Tags=[
            {"Key": "Project", "Value": "TrazaVisita"}, {"Key": "Stage", "Value": "development"}])
        check(snapshot(ddb, target, org, order_id) == result, "La orden y su historial no coinciden.")
        verified = datetime.now(timezone.utc)
    finally:
        actual = ddb.describe_table(TableName=target)["Table"]
        check(actual["TableId"] == target_id and actual["TableName"] == receipt["TableName"] and
              target == STACK + "-restore-" + identifier and actual["TableArn"] != source_arn, "Limpieza detenida.")
        for _ in range(60):
            try:
                ddb.delete_table(TableName=target)
                break
            except ddb.exceptions.ResourceInUseException:
                # Resource tagging can still be finishing after reads are available.
                time.sleep(5)
        else:
            raise RuntimeError("La tabla temporal sigue ocupada. Revisa la operación antes de eliminarla.")
        ddb.get_waiter("table_not_exists").wait(TableName=target, WaiterConfig=wait)
    ddb.delete_backup(BackupArn=arn)
    for _ in range(90):
        try:
            state = ddb.describe_backup(BackupArn=arn)["BackupDescription"]["BackupDetails"]["BackupStatus"]
        except ddb.exceptions.BackupNotFoundException:
            break
        if state == "DELETED":
            break
        time.sleep(10)
    else:
        raise RuntimeError("No se confirmó la eliminación del backup temporal.")
    check(ddb.describe_table(TableName=source)["Table"]["TableStatus"] == "ACTIVE", "Tabla original no activa.")
    return {**result, "requestedUtc": start.isoformat(), "backupAvailableUtc": available.isoformat(),
            "verifiedUtc": verified.isoformat(), "verificationSeconds": round((verified - start).total_seconds()),
            "restoredTableDeleted": True, "temporaryBackupDeleted": True, "sourceActive": True}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--organization", required=True)
    cli.add_argument("--order-id", required=True)
    args = cli.parse_args()
    print(json.dumps(verify(args.organization, args.order_id), indent=2), flush=True)
