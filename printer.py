"""Bambu Lab A1 profile: limits and fit clearances every part designs against."""

NAME = "Bambu Lab A1"
BUILD_VOLUME = (256.0, 256.0, 256.0)  # mm, X Y Z
NOZZLE = 0.4  # mm
LAYER = 0.2  # mm, default layer height
MIN_WALL = 2 * NOZZLE  # thinnest wall that prints as two perimeters

# Radial clearance added to a hole for a peg of nominal size.
# Starting values for PLA; refine with parts/tolerance_test.py.
CLEARANCE = {
    "press": 0.10,  # tight, needs force
    "snug": 0.20,  # holds by friction
    "slide": 0.30,  # moves freely
}

# Open frame: PLA and PETG print well; ABS/ASA warp without an enclosure.
MATERIALS = ("PLA", "PETG", "TPU")


def fits(size: tuple[float, float, float]) -> bool:
    return all(s <= v for s, v in zip(size, BUILD_VOLUME))
