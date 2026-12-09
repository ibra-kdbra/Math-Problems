#!/usr/bin/env python3
"""Validate every project.yaml and the concept vocabulary; optionally export graph data.

Usage:
    python3 scripts/validate_manifests.py               # validate, exit 1 on any error
    python3 scripts/validate_manifests.py --graph FILE  # also write the knowledge-graph JSON

Requires PyYAML and jsonschema (pip install pyyaml jsonschema).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "schemas" / "project.schema.json"
CONCEPTS = ROOT / "knowledge" / "concepts.yaml"
DOCS = ROOT / "docs" / "src" / "content" / "docs"
SKIP_DIRS = {".git", "node_modules", "build", "dist", ".venv", "venv"}


def find_manifests() -> list[Path]:
    found = []
    for path in ROOT.rglob("project.yaml"):
        parts = path.relative_to(ROOT).parts
        if not SKIP_DIRS.intersection(parts) and not any(p.startswith(".") for p in parts):
            found.append(path)
    return sorted(found)


def load_vocabulary(errors: list[str]) -> tuple[dict, dict]:
    data = yaml.safe_load(CONCEPTS.read_text(encoding="utf-8"))
    domains = {d["id"]: d for d in data["domains"]}
    concepts: dict[str, dict] = {}
    for c in data["concepts"]:
        if c["id"] in concepts:
            errors.append(f"{CONCEPTS.name}: duplicate concept id '{c['id']}'")
        concepts[c["id"]] = c
        if c.get("domain") not in domains:
            errors.append(f"{CONCEPTS.name}: concept '{c['id']}' has unknown domain '{c.get('domain')}'")
        for key in ("name", "summary"):
            if not c.get(key):
                errors.append(f"{CONCEPTS.name}: concept '{c['id']}' has no {key}")
    for c in concepts.values():
        if c.get("broader") and c["broader"] not in concepts:
            errors.append(f"{CONCEPTS.name}: concept '{c['id']}' has unknown broader '{c['broader']}'")
    return domains, concepts


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--graph", type=Path, help="write knowledge-graph JSON to this file")
    args = parser.parse_args()

    errors: list[str] = []
    domains, concepts = load_vocabulary(errors)
    validator = Draft202012Validator(json.loads(SCHEMA.read_text(encoding="utf-8")))

    projects: dict[str, dict] = {}
    for path in find_manifests():
        rel = path.parent.relative_to(ROOT).as_posix()
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        for err in sorted(validator.iter_errors(data), key=lambda e: list(e.path)):
            where = "/".join(str(p) for p in err.path) or "(root)"
            errors.append(f"{rel}/project.yaml: {where}: {err.message}")
        if not isinstance(data, dict) or "id" not in data:
            continue
        if data["id"] in projects:
            errors.append(f"{rel}/project.yaml: duplicate id '{data['id']}' (also {projects[data['id']]['path']})")
        data["path"] = rel
        projects[data["id"]] = data

    used_concepts: set[str] = set()
    for p in projects.values():
        where = f"{p['path']}/project.yaml"
        if p.get("domain") not in domains:
            errors.append(f"{where}: unknown domain '{p.get('domain')}'")
        for c in p.get("concepts", []):
            used_concepts.add(c)
            if c not in concepts:
                errors.append(f"{where}: unknown concept '{c}' (add it to knowledge/concepts.yaml)")
        for r in p.get("related", []):
            if r == p["id"]:
                errors.append(f"{where}: lists itself as related")
            elif r not in projects:
                errors.append(f"{where}: related project '{r}' does not exist")
        if p.get("docs"):
            page = DOCS / p["docs"]
            if not (page.with_suffix(".mdx").exists() or page.with_suffix(".md").exists()):
                errors.append(f"{where}: docs page '{p['docs']}' not found under docs/src/content/docs")

        demo = p.get("demo")
        if demo:
            project_dir = ROOT / p["path"]
            demo_root = (project_dir / demo.get("root", ".")).resolve()
            if not demo_root.is_dir() or project_dir.resolve() not in (demo_root, *demo_root.parents):
                errors.append(f"{where}: demo root '{demo.get('root', '.')}' is not a directory inside the project")
            else:
                if not (demo_root / demo["entry"]).is_file():
                    errors.append(f"{where}: demo entry '{demo['entry']}' not found in the demo root")
                for name in demo.get("include", []):
                    if not (demo_root / name).exists():
                        errors.append(f"{where}: demo include '{name}' not found in the demo root")
            if demo.get("poster") and not (project_dir / demo["poster"]).is_file():
                errors.append(f"{where}: demo poster '{demo['poster']}' not found in the project")

    unused = sorted(set(concepts) - used_concepts)
    for err in errors:
        print(f"error: {err}", file=sys.stderr)
    if unused:
        print(f"note: {len(unused)} concept(s) not used by any project: {', '.join(unused)}")
    print(f"{len(projects)} manifests, {len(concepts)} concepts, {len(domains)} domains, {len(errors)} error(s)")

    if args.graph and not errors:
        nodes, edges = [], []
        for d in domains.values():
            nodes.append({"id": f"domain:{d['id']}", "type": "domain", "label": d["name"]})
        for c in concepts.values():
            nodes.append({"id": f"concept:{c['id']}", "type": "concept", "label": c["name"],
                          "domain": c["domain"], "summary": c["summary"]})
            edges.append({"source": f"concept:{c['id']}", "target": f"domain:{c['domain']}", "type": "in-domain"})
            if c.get("broader"):
                edges.append({"source": f"concept:{c['id']}", "target": f"concept:{c['broader']}", "type": "broader"})
        for p in projects.values():
            nodes.append({"id": f"project:{p['id']}", "type": "project", "label": p["name"], "path": p["path"],
                          "domain": p["domain"], "summary": p["summary"], "languages": p["languages"],
                          "status": p["status"], "docs": p.get("docs")})
            for c in p["concepts"]:
                edges.append({"source": f"project:{p['id']}", "target": f"concept:{c}", "type": "uses"})
            for r in p.get("related", []):
                if p["id"] < r or p["id"] not in projects.get(r, {}).get("related", []):
                    edges.append({"source": f"project:{p['id']}", "target": f"project:{r}", "type": "related"})
        args.graph.write_text(json.dumps({"nodes": nodes, "edges": edges}, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {args.graph} ({len(nodes)} nodes, {len(edges)} edges)")

    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
