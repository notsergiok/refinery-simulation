"""Extract the generic apparatus and streams from a supplied NPZ_Codex.zip.

Usage: python3 scripts/import-catalog-diagrams.py path/to/NPZ_Codex.zip
"""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile


def import_models(archive_path):
    with ZipFile(archive_path) as archive:
        scene = json.loads(archive.read("NPZ_2D.json"))
    diagrams = {}
    for card_id, model in scene["models"].items():
        apparatus = []
        for node in model["nodes"]:
            visuals = []
            for segment in model["inside"]:
                if segment["node"] == node["id"]:
                    style = {key: segment[key] for key in ("k", "k2", "style")}
                    if style not in visuals:
                        visuals.append(style)
            item = {key: node[key] for key in ("id", "type", "name", "info")}
            item["visuals"] = visuals
            apparatus.append(item)
        streams = [
            {key: edge[key] for key in ("a", "b", "name", "k")}
            for edge in model["edges"]
        ]
        diagrams[card_id] = {"apparatus": apparatus, "streams": streams}
    return {"legend": scene["legend"], "diagrams": diagrams}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    output = Path(__file__).resolve().parents[1] / "docs" / "catalog-diagrams.json"
    output.write_text(json.dumps(import_models(args.archive), ensure_ascii=False, indent=2) + "\n",
                      encoding="utf-8")
