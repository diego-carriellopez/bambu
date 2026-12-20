"""Clearance coupon: one plate with holes, pegs sized at the nominal diameter.

Print it once to find which clearance gives press/snug/slide fits on this A1,
then update printer.CLEARANCE.
"""
from build123d import Box, Cylinder, Location, Pos, Text, extrude, Align, Plane

LABEL = "Test des jeux d'ajustement"
HELP = ("Une plaque percée de trous de plus en plus larges et des tétons au diamètre nominal. "
        "Imprime-la, casse les tétons et essaie-les dans chaque trou : note lequel serre, "
        "lequel tient bien et lequel glisse.")

PARAMS = {
    "diameter": 8.0,  # nominal peg diameter, mm
    "clearances": (0.0, 0.1, 0.2, 0.3, 0.4),  # radial, mm
    "thickness": 5.0,
    "pitch": 16.0,
}


def make(diameter=8.0, clearances=(0.0, 0.1, 0.2, 0.3, 0.4), thickness=5.0, pitch=16.0):
    n = len(clearances)
    width, depth = n * pitch, 2 * pitch + 8
    plate = Box(width, depth, thickness, align=(Align.MIN, Align.MIN, Align.MIN))
    for i, c in enumerate(clearances):
        x = pitch / 2 + i * pitch
        plate -= Pos(x, depth - pitch / 2, 0) * Cylinder(
            diameter / 2 + c, thickness, align=(Align.CENTER, Align.CENTER, Align.MIN)
        )
        # Peg standing on the plate, to snap off and try in each hole.
        plate += Pos(x, pitch / 2, thickness) * Cylinder(
            diameter / 2, thickness * 2, align=(Align.CENTER, Align.CENTER, Align.MIN)
        )
        label = extrude(Plane.XY.offset(thickness) * Pos(x, depth - pitch - 3) * Text(f"{c:.1f}", 4), 0.6)
        plate += label
    return plate
