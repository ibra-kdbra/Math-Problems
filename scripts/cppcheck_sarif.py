#!/usr/bin/env python3
"""Convert a cppcheck XML report (version 2) to SARIF 2.1.0 for GitHub code scanning.

Usage:
    cppcheck --xml ... 2> cppcheck.xml
    python3 scripts/cppcheck_sarif.py cppcheck.xml cppcheck.sarif

Also prints a per-severity summary; exits 0 (alerts are reported through code scanning).
"""
from __future__ import annotations

import collections
import json
import sys
import xml.etree.ElementTree as ET

LEVELS = {"error": "error", "warning": "warning", "style": "note", "performance": "note",
          "portability": "note", "information": "note"}


def convert(xml_path: str) -> tuple[dict, collections.Counter]:
    root = ET.parse(xml_path).getroot()
    version = root.find("cppcheck").get("version", "") if root.find("cppcheck") is not None else ""
    rules: dict[str, dict] = {}
    results = []
    counts: collections.Counter = collections.Counter()
    for error in root.iter("error"):
        rule_id, severity = error.get("id", "unknown"), error.get("severity", "warning")
        if rule_id in {"missingIncludeSystem", "checkersReport"}:
            continue
        counts[severity] += 1
        rules.setdefault(rule_id, {
            "id": rule_id,
            "shortDescription": {"text": rule_id},
            "defaultConfiguration": {"level": LEVELS.get(severity, "warning")},
            "properties": {"tags": [severity] + ([f"external/cwe/cwe-{error.get('cwe')}"] if error.get("cwe") else [])},
        })
        locations = []
        for loc in error.findall("location"):
            locations.append({"physicalLocation": {
                "artifactLocation": {"uri": loc.get("file", "").lstrip("./"), "uriBaseId": "%SRCROOT%"},
                "region": {"startLine": max(int(loc.get("line", "1") or 1), 1),
                           "startColumn": max(int(loc.get("column", "1") or 1), 1)},
            }})
        if not locations:
            continue
        results.append({
            "ruleId": rule_id,
            "level": LEVELS.get(severity, "warning"),
            "message": {"text": error.get("verbose") or error.get("msg", rule_id)},
            "locations": locations[:1],
            "relatedLocations": [dict(l, id=i) for i, l in enumerate(locations[1:], 1)],
        })
    sarif = {
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "version": "2.1.0",
        "runs": [{
            "tool": {"driver": {"name": "cppcheck", "version": version,
                                "informationUri": "https://cppcheck.sourceforge.io/",
                                "rules": list(rules.values())}},
            "results": results,
        }],
    }
    return sarif, counts


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    sarif, counts = convert(argv[0])
    with open(argv[1], "w", encoding="utf-8") as out:
        json.dump(sarif, out, indent=1)
    total = sum(counts.values())
    print(f"cppcheck: {total} finding(s): " + ", ".join(f"{n} {s}" for s, n in counts.most_common()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
