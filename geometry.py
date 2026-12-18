from typing import List, Dict, Any
from shapely.geometry import Polygon, MultiPolygon, box
from shapely.ops import unary_union


def compute_residual_components(
    outer_boundary: List[Dict[str, float]],
    defects: List[List[Dict[str, float]]],
    confirmed_cuts: List[Dict[str, float]],
    boundary_uncertainty_mm: float = 3.0,
    defect_margin_mm: float = 5.0,
    intercut_clearance_mm: float = 2.0,
) -> List[Dict[str, Any]]:
    """
    Computes exact residual usable connected components in mm using Shapely.
    """
    poly = Polygon([(p["x"], p["y"]) for p in outer_boundary])
    if not poly.is_valid:
        poly = poly.buffer(0)

    safe = poly.buffer(-boundary_uncertainty_mm) if boundary_uncertainty_mm > 0 else poly
    if safe.is_empty:
        return []

    exclusions = []
    for d in defects:
        dp = Polygon([(p["x"], p["y"]) for p in d])
        if not dp.is_valid:
            dp = dp.buffer(0)
        if defect_margin_mm > 0:
            dp = dp.buffer(defect_margin_mm)
        exclusions.append(dp)

    for c in confirmed_cuts:
        cp = box(
            c["xMm"] - intercut_clearance_mm,
            c["yMm"] - intercut_clearance_mm,
            c["xMm"] + c["widthMm"] + intercut_clearance_mm,
            c["yMm"] + c["heightMm"] + intercut_clearance_mm,
        )
        exclusions.append(cp)

    if exclusions:
        safe = safe.difference(unary_union(exclusions))

    if safe.is_empty:
        return []

    geoms = list(safe.geoms) if isinstance(safe, MultiPolygon) else [safe]
    components = []
    for idx, g in enumerate(geoms):
        if g.area < 100.0:
            continue
        minx, miny, maxx, maxy = g.bounds
        components.append(
            {
                "componentIndex": idx,
                "polygon": [{"x": x, "y": y} for x, y in list(g.exterior.coords)[:-1]],
                "holes": [
                    [{"x": x, "y": y} for x, y in list(ring.coords)[:-1]]
                    for ring in g.interiors
                ],
                "areaMm2": round(g.area),
                "boundingBox": {
                    "xMm": minx,
                    "yMm": miny,
                    "widthMm": maxx - minx,
                    "heightMm": maxy - miny,
                },
            }
        )
    return components
