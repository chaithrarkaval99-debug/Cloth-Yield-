from typing import List, Dict, Any
from ortools.sat.python import cp_model
from shapely.geometry import Polygon, box


def solve_inventory_aware_recovery(
    components: List[Dict[str, Any]],
    existing_panels: List[Dict[str, Any]],
    requested_kits: int,
    grid_res_mm: float = 5.0,
    clearance_mm: float = 2.0,
    allow_inventory: bool = True,
    allow_joins: bool = True,
) -> Dict[str, Any]:
    """
    Google OR-Tools CP-SAT exact lexicographic solver for ClothYield.
    Maximises complete bag kits, then minimises additional new fabric area,
    then minimises additional joining seam length.
    """
    model = cp_model.CpModel()

    # Generate candidate rectangles for whole body (280x330), handle (80x400), subpanel (280x175)
    piece_specs = [
        ("k1_body", 280.0, 330.0, False),
        ("k1_handle", 80.0, 400.0, False),
    ]
    if allow_joins:
        piece_specs.append(("k1_body_sub", 280.0, 175.0, True))

    candidates = []
    for comp in components:
        poly = Polygon(
            [(p["x"], p["y"]) for p in comp["polygon"]],
            [[(p["x"], p["y"]) for p in h] for h in comp.get("holes", [])],
        )
        bb = comp["boundingBox"]
        for role_id, w, h, is_sub in piece_specs:
            x = bb["xMm"]
            while x + w <= bb["xMm"] + bb["widthMm"] + 0.01:
                y = bb["yMm"]
                while y + h <= bb["yMm"] + bb["heightMm"] + 0.01:
                    rect = box(x, y, x + w, y + h)
                    if poly.covers(rect):
                        candidates.append(
                            {
                                "role_id": role_id,
                                "x": x,
                                "y": y,
                                "w": w,
                                "h": h,
                                "area": int(round(w * h)),
                                "is_sub": is_sub,
                            }
                        )
                    y += grid_res_mm
                x += grid_res_mm

    x_vars = [model.NewBoolVar(f"x_{i}") for i in range(len(candidates))]

    # Pairwise non-overlap with intercut clearance
    for i in range(len(candidates)):
        ci = candidates[i]
        for j in range(i + 1, len(candidates)):
            cj = candidates[j]
            overlap = not (
                ci["x"] + ci["w"] + clearance_mm <= cj["x"]
                or cj["x"] + cj["w"] + clearance_mm <= ci["x"]
                or ci["y"] + ci["h"] + clearance_mm <= cj["y"]
                or cj["y"] + cj["h"] + clearance_mm <= ci["y"]
            )
            if overlap:
                model.Add(x_vars[i] + x_vars[j] <= 1)

    usable_panels = (
        [
            p
            for p in existing_panels
            if p["condition"] == "Usable" and p["status"] in ("Cut - Unassigned", "Assigned")
        ]
        if allow_inventory
        else []
    )
    p_vars = [model.NewBoolVar(f"p_{i}") for i in range(len(usable_panels))]

    z_kits = [model.NewBoolVar(f"kit_{k}") for k in range(requested_kits)]
    join_used = [model.NewBoolVar(f"join_{k}") for k in range(requested_kits)]
    if not allow_joins:
        for ju in join_used:
            model.Add(ju == 0)

    # Kit role conservation constraints
    whole_body_supply = sum(
        x_vars[i] for i, c in enumerate(candidates) if c["role_id"] == "k1_body"
    ) + sum(p_vars[i] for i, p in enumerate(usable_panels) if p["roleId"] == "k1_body")

    subpanel_supply = sum(
        x_vars[i] for i, c in enumerate(candidates) if c["role_id"] == "k1_body_sub"
    )
    handle_supply = sum(
        x_vars[i] for i, c in enumerate(candidates) if c["role_id"] == "k1_handle"
    ) + sum(p_vars[i] for i, p in enumerate(usable_panels) if p["roleId"] == "k1_handle")

    model.Add(whole_body_supply + sum(join_used) >= 2 * sum(z_kits))
    model.Add(subpanel_supply >= 2 * sum(join_used))
    model.Add(handle_supply >= 2 * sum(z_kits))
    for k in range(requested_kits):
        model.Add(join_used[k] <= z_kits[k])

    # Lexicographic objective via weighted integer priorities
    total_kits = sum(z_kits)
    total_new_area = sum(candidates[i]["area"] * x_vars[i] for i in range(len(candidates)))
    total_seam = sum(280 * join_used[k] for k in range(requested_kits))

    model.Maximize(total_kits * 10_000_000_000 - total_new_area * 1_000 - total_seam)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 10.0
    status = solver.Solve(model)
    status_name = solver.StatusName(status)

    selected_placements = [
        candidates[i] for i in range(len(candidates)) if solver.Value(x_vars[i]) == 1
    ]
    reused = [
        usable_panels[i]["panelCode"]
        for i in range(len(usable_panels))
        if solver.Value(p_vars[i]) == 1
    ]

    return {
        "solverStatus": status_name if status_name in ("OPTIMAL", "FEASIBLE", "INFEASIBLE") else "UNKNOWN",
        "completeKitsRecovered": int(sum(solver.Value(z) for z in z_kits)) if status in (cp_model.OPTIMAL, cp_model.FEASIBLE) else 0,
        "selectedPlacements": selected_placements,
        "reusedPanelCodes": reused,
    }
