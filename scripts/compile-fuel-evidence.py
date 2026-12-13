"""Compile a private fuel review from normalized, cited measurements (stdlib).

The input JSON contains a readings map (opaque citation -> number) and a
sites map. Each site has group, year, feed (list of reading keys), basis
("crude", "incomparable" or "reported"), rows, optional notes and fuelRows.
Only use values in kt for the same period. Do not mix feed and fuel meters.

A row has label, ref (display citation), optional terms (reading keys to sum,
default [ref]), and optional metric. No metric means informational only.
Metric names are in FIELDS, plus lpgSheet and fuelSheet. The latter two
represent an independent process balance. A signed fuelRows item is a row
with optional sign -1 for a withdrawal. Include each term only once.
Pool metrics oilPool.input/used/output and lpgPool.input/used/output must
balance. Explicitly list any measured zero legs in emptyLegs. For a
multi-site group, supply groupFeed and prefix its shared metrics with
"group.". Set fuelFromSheet if only the local process total is available.

For a reported ratio, provide rates keyed by depth, fuelPct and lossPct.
Each item contains ref and unit ("percent" or "fraction"). A partial
scenario carries no inferred absolute fuel consumption. Missing values
are not zeros. An explicitly documented fuel discrepancy requires a note
and allowFuelDifference. Set gasForHydrogenOnly to check that gas allocation.

The source-specific adapter and the input/output files stay outside git.
Use --check to compare all computed fields to a prior private JSON snapshot.
"""
import argparse
from collections import defaultdict
import json
import math
import os
from pathlib import Path


FIELDS = "crude gas oil lpg fuel loss steam h2Gas h2Product fuelCoke fuelLpg".split()
GROUP_FIELDS = "crude gas oil lpg fuel loss".split()
POOL_FIELDS = "input used output".split()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def close(left, right):
    return None not in (left, right) and math.isclose(left, right, rel_tol=1e-9, abs_tol=1e-6)


def compile_site(source, readings):
    def value(key):
        x = readings[key]
        require(type(x) in (int, float) and math.isfinite(x), "Invalid reading")
        return x

    def total(keys):
        require(isinstance(keys, list) and keys and len(set(keys)) == len(keys),
                "Missing or repeated meter in an aggregate")
        return sum(value(key) for key in keys)

    def reading(row, signed=False):
        sign = row.get("sign", 1)
        require(sign == 1 or signed and sign == -1, "Invalid sign")
        mass = sign * total(row.get("terms", [row["ref"]]))
        return dict(label=row["label"], ref=row["ref"], kt=mass)

    basis = source["basis"]
    require(basis in ("reported", "crude", "incomparable"), "Unknown percentage basis")
    grouped = "groupFeed" in source
    result = dict(group=source["group"], year=source["year"], grouped=grouped,
                  partial=basis == "reported", rows=[], notes=source.get("notes", []),
                  fuelRows=[reading(r, signed=True) for r in source.get("fuelRows", [])])
    mass = {}
    for row in source["rows"]:
        item = reading(row)
        raw = item["kt"]
        if abs(raw) < 1e-9:
            item["kt"] = 0.0
        result["rows"].append(item)
        metric = row.get("metric")
        if metric:
            require(metric not in mass or metric in ("h2Gas", "h2Product"),
                    "Repeated metric " + metric)
            mass[metric] = mass.get(metric, 0) + (raw if "." in metric else item["kt"])

    result.update({key: mass.pop(key, None) for key in GROUP_FIELDS})
    result.update(pct=None, fuelPct=None, lossPct=None, depth=None, combined=None)
    result.update({key: mass.pop(key, None) for key in FIELDS if key not in GROUP_FIELDS})
    result["feed"] = total(source["feed"])
    if grouped:
        group = {key: mass.pop("group." + key, None) for key in GROUP_FIELDS}
        group["feed"] = total(source["groupFeed"])
        group["combined"] = group["fuel"] + group["loss"]
        group["pct"] = 100 * group["combined"] / group["crude"]
        result["groupTotals"] = group

    if "lpgSheet" in mass:
        sheet = result["lpgSheet"] = mass.pop("lpgSheet")
        if result["lpg"] is not None and not close(sheet, result["lpg"]):
            result["lpgDelta"] = sheet - result["lpg"]
    if "fuelSheet" in mass:
        sheet = result["fuelSheet"] = mass.pop("fuelSheet")
        require(close(sum(r["kt"] for r in result["fuelRows"]), sheet),
                "Fuel allocation does not balance")
        if source.get("fuelFromSheet"):
            require(result["fuel"] is None, "Cannot replace a measured fuel total")
            result["fuel"] = sheet
        if not close(result["fuel"], sheet):
            require(source.get("allowFuelDifference") and result["notes"],
                    "Unexplained difference between fuel meters")
    else:
        require(not result["fuelRows"], "Missing independent fuel meter")

    if basis == "reported":
        require(result["fuel"] is None and result["loss"] is None,
                "Partial scenarios cannot infer fuel or loss masses")
        if "primary" in source:
            result["crude"] = total(source["primary"])
        for key in ("depth", "fuelPct", "lossPct"):
            rate = source["rates"][key]
            result[key] = value(rate["ref"]) * {"percent": 1, "fraction": 100}[rate["unit"]]
            require(0 <= result[key] <= 100, "Invalid reported percentage")
        result["pct"] = result["fuelPct"] + result["lossPct"]
    else:
        require(None not in (result["fuel"], result["loss"]), "Incomplete annual profile")
        result["combined"] = result["fuel"] + result["loss"]
        if basis == "crude":
            require((result["crude"] or 0) > 0, "Missing primary intake")
            for key in ("fuel", "loss", "combined"):
                field = "pct" if key == "combined" else key + "Pct"
                result[field] = 100 * result[key] / result["crude"]

    if source.get("gasForHydrogenOnly"):
        require(close(result["gas"], result["h2Gas"]), "Unallocated natural gas")
    for key in source.get("emptyLegs", []):
        require(key not in mass and key.split(".")[0] in ("oilPool", "lpgPool"),
                "Only an unmetered pool leg can be explicitly set to zero")
        mass[key] = 0
    for name in ("oilPool", "lpgPool"):
        if name + ".input" in mass:
            pool = {key: mass.pop(name + "." + key) for key in POOL_FIELDS}
            require(close(pool["input"] - pool["used"], pool["output"]), name + " imbalance")
            require(min(pool.values()) >= -1e-6, name + " negative mass")
            pool["output"] = max(pool["output"], 0)
            result[name] = pool
    require(not mass, "Unused or misspelled metrics")
    return result


def compile_evidence(data):
    result = {}
    groups = defaultdict(list)
    require(data["sites"], "Empty review")
    for site, source in data["sites"].items():
        row = result[site] = compile_site(source, data["readings"])
        groups[row["group"], row["year"]].append(row)
    for rows in groups.values():
        if len(rows) == 1 and not rows[0]["grouped"]:
            continue
        require(all(r["grouped"] for r in rows), "Repeated profile without shared totals")
        totals = rows[0]["groupTotals"]
        require(all(row["groupTotals"] == totals for row in rows), "Inconsistent group profile")
        # Gross feed may include inter-site transfers. Do not sum it as net intake.
        for field in ("crude", "fuel", "loss", "gas", "lpg"):
            if totals[field] is None:
                continue
            items = [r.get("lpgSheet") if field == "lpg" and r[field] is None else r[field]
                     for r in rows]
            require(None not in items and close(sum(items), totals[field]),
                    "Group total mismatch for " + field)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    dest = parser.add_mutually_exclusive_group(required=True)
    dest.add_argument("--output", type=Path)
    dest.add_argument("--check", type=Path)
    args = parser.parse_args()
    result = compile_evidence(json.loads(args.manifest.read_text(encoding="utf8")))
    if args.check:
        require(result == json.loads(args.check.read_text(encoding="utf8")), "Evidence changed")
    else:
        text = json.dumps(result, ensure_ascii=False, allow_nan=False, indent=1)
        with open(args.output, "x", encoding="utf8",
                  opener=lambda path, flags: os.open(path, flags, 0o600)) as file:
            file.write(text)
    print("Verified", len(result), "sites,", sum(len(r["rows"]) for r in result.values()),
          "source rows and", sum(len(r["fuelRows"]) for r in result.values()), "signed fuel terms")


if __name__ == "__main__":
    main()
