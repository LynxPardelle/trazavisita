"""Build Lambda archives in CI and bind those exact bytes to one environment."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".release"
STAGES = ("development", "testing", "production")


def archive(name, base, files):
    with ZipFile(OUT / (name + ".zip"), "w") as output:
        for item in sorted(set(files)):
            if item.is_file() and not item.is_symlink():
                key = item.relative_to(base).as_posix()
                info = ZipInfo(key)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                output.writestr(info, item.read_bytes(), compress_type=ZIP_DEFLATED)


def build():
    OUT.mkdir(exist_ok=True)
    services = ROOT / "services"
    package = json.loads((services / "package.json").read_text())
    files = [services / "package.json"]
    for pattern in package["files"]:
        files.extend(services.glob(pattern))
    deps = services / "node_modules"
    if not (deps / "@aws-sdk/client-dynamodb/package.json").is_file():
        raise SystemExit("Install services from its lockfile first")
    files.extend(p for p in deps.rglob("*") if ".bin" not in p.parts)
    archive("services", services, files)
    archive("health", services / "health", [services / "health/index.mjs"])
    web = ROOT / "web/dist/trazavisita"
    if not (web / "index.mjs").is_file():
        raise SystemExit("Package the SSR build first")
    archive("web", web, [p for p in web.rglob("*") if p.suffix != ".map"])


def bind(stage, bucket):
    inputs = {name: OUT / (name + ".zip") for name in ("services", "health", "web")}
    keys = {name: f"trazavisita/{stage}/{name}-{hashlib.sha256(p.read_bytes()).hexdigest()}.zip"
            for name, p in inputs.items()}
    for file, replacements in {
        "template.yaml": {"../services/health/": "health", "../services/": "services"},
        "web.yaml": {"../web/dist/trazavisita/": "web"}
    }.items():
        template = (ROOT / "infra" / file).read_text(encoding="utf-8")
        for path, name in replacements.items():
            old = "CodeUri: " + path + "\n"
            if old not in template:
                raise SystemExit(f"Missing {path} in {file}")
            template = template.replace(old, f"CodeUri: s3://{bucket}/{keys[name]}\n")
        (OUT / file).write_text(template, encoding="utf-8")
    (OUT / "keys.json").write_text(json.dumps(keys), encoding="utf-8")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    steps = cli.add_subparsers(dest="step", required=True)
    steps.add_parser("build")
    bind_cmd = steps.add_parser("bind")
    bind_cmd.add_argument("stage", choices=STAGES)
    bind_cmd.add_argument("bucket")
    args = cli.parse_args()
    if args.step == "build":
        build()
    else:
        bind(args.stage, args.bucket)
