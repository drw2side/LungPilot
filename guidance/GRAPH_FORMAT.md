# Airway graph: proposed format and assumptions

Proposal from Esra (guidance) for the graph file to agree with Egemen (sim).
The file is `airway_graph.json`. `airway_graph.py` builds it from BronchSim's
`airway.data.js` (copy in `source/`, CC BY 4.0, Andrea Jonas, Henry Guo and
Chris Le Castillo).

## What the graph is

- The airway is a **tree**. A **branch** is one stretch of airway between two
  **nodes**. Nodes are the top of the trachea (`root`), bifurcations and the tips
  of terminal branches (`leaf`).
- BronchSim has **11 branches** (`b0` trachea to `b10`) and 12 nodes (`n0` to `n11`).
  We keep BronchSim's ids so everyone can match them to the simulator.
- Each branch has an ordered centerline: `points` (x, y, z) and a matching
  `radii` list, always ordered from `parent_node` to `child_node`.
- Terminal branches also list `segments`, which are named points (for example
  "RLL: Superior") placed inside that branch. A segment is not its own branch,
  so "visited" and routing work per branch.

## Fields

```
format, units, axes, source{...}
nodes:    [{id, kind: root|bifurcation|leaf}]
branches: [{id, name, lobe, parent_node, child_node, parent_branch, children[],
            length, points[[x,y,z]...], radii[], segments[{name, p[x,y,z]}]}]
```

`length` is the centerline length. A route step has a direction: `down` means
parent node to child node (toward the lungs), `up` is the reverse.

## Assumptions to confirm (Egemen)

1. **Units are millimetres.** The source file only says `scale: 1`. Please check
   against the mesh before anyone relies on "5 mm" step sizes.
2. **Coordinates are copied unchanged** from `airway.data.js`. In it, z falls from
   about 88 at the top of the trachea to the lung tips (z is up).
   If the simulator re-centres or rotates the model, tell us the transform.
3. **BronchSim ids stay** (`b0` to `b10`). A branch is the smallest unit the
   localizer will name, so "which branch am I in" means one of these 11.
4. The source file has a comment "RLL post/lat swapped". We keep the labels as
   given and have not checked them.

## What routing returns

`route("b7", "b9")` gives `b7(up) -> b3(up) -> b1(up) -> b2(down) -> b5(down) -> b9(down)`,
plus the number of hops and the centerline length of the branches between the two
ends. Because the airway is a tree there is one route between any two branches.
"Cost" only matters for `nearest_unvisited`, which can rank by length or by hops.

A route also gives branch names (`route.branch_names`) and the centerline points in
travel order (`route.polyline()`), each with its branch, direction, radius and
distance in mm from the start. The start and goal branches are included whole, so
the later "move 15 mm, bend right" step (task 5) must cut them at the scope's pose.
