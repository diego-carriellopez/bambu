"""Build a part from parts/<name>.py into out/<name>.stl, .3mf and .json.

    .venv/bin/python tools/build.py tolerance_test [key=value ...]
    .venv/bin/python tools/build.py --all
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pipeline  # noqa: E402


def run(name, overrides=None):
    try:
        r = pipeline.build(name, overrides)
    except pipeline.BuildError as e:
        raise SystemExit(str(e))
    x, y, z = r["size_mm"]
    print(f"{name}: {x:.1f} x {y:.1f} x {z:.1f} mm, {r['volume_cm3']} cm3, "
          f"<= {r['grams_max']['PLA']} g PLA -> out/{name}.{{stl,3mf}}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name", nargs="?")
    ap.add_argument("overrides", nargs="*", help="key=value parameter overrides")
    ap.add_argument("--all", action="store_true")
    a = ap.parse_args()
    if a.all:
        for n in pipeline.part_names():
            run(n)
    elif a.name:
        run(a.name, dict(p.partition("=")[::2] for p in a.overrides))
    else:
        ap.error("give a part name or --all")


if __name__ == "__main__":
    main()
