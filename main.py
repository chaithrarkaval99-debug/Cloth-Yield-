from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any
from .geometry import compute_residual_components
from .optimiser import solve_inventory_aware_recovery

app = FastAPI(title="ClothYield Python Optimisation Backend", version="1.0.0")


class OptimiseRequest(BaseModel):
    outer_boundary: List[Dict[str, float]]
    defects: List[List[Dict[str, float]]] = []
    confirmed_cuts: List[Dict[str, float]] = []
    existing_panels: List[Dict[str, Any]] = []
    requested_kits: int = 1
    grid_res_mm: float = 5.0
    allow_inventory: bool = True
    allow_joins: bool = True


@app.get("/health")
def health():
    return {"status": "ok", "solver": "OR-Tools CP-SAT", "geometry": "Shapely"}


@app.post("/optimise")
def optimise(req: OptimiseRequest):
    try:
        comps = compute_residual_components(
            req.outer_boundary, req.defects, req.confirmed_cuts
        )
        return solve_inventory_aware_recovery(
            components=comps,
            existing_panels=req.existing_panels,
            requested_kits=req.requested_kits,
            grid_res_mm=req.grid_res_mm,
            allow_inventory=req.allow_inventory,
            allow_joins=req.allow_joins,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
