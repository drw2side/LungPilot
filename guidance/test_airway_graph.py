import json
import tempfile
import unittest
from pathlib import Path

from airway_graph import AirwayGraph

SOURCE = Path(__file__).resolve().parent / "source" / "airway.data.js"


class AirwayGraphTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.g = AirwayGraph.from_bronchsim(SOURCE)

    def test_shape(self):
        self.assertEqual(len(self.g.branches), 11)
        self.assertIsNone(self.g.branches["b0"].parent_branch)
        self.assertEqual(sorted(self.g.branches["b3"].children), ["b7", "b8"])
        leaves = sorted(b.id for b in self.g.branches.values() if not b.children)
        self.assertEqual(leaves, ["b10", "b4", "b6", "b7", "b8", "b9"])

    def test_branches_join_end_to_end(self):
        # A child's first point is its parent's last point.
        for b in self.g.branches.values():
            if b.parent_branch:
                p = self.g.branches[b.parent_branch]
                self.assertEqual(b.points[0], p.points[-1], b.id)

    def test_route_across_the_carina(self):
        r = self.g.route("b7", "b9")
        self.assertEqual(
            [tuple(s) for s in r.steps],
            [("b7", "up"), ("b3", "up"), ("b1", "up"), ("b2", "down"), ("b5", "down"), ("b9", "down")],
        )
        self.assertEqual(r.hops, 5)
        expected = sum(self.g.branches[i].length for i in ("b3", "b1", "b2", "b5"))
        self.assertAlmostEqual(r.interior_length, expected)

    def test_route_between_siblings(self):
        r = self.g.route("b9", "b10")
        self.assertEqual([tuple(s) for s in r.steps], [("b9", "up"), ("b10", "down")])
        self.assertEqual(r.interior_length, 0.0)

    def test_route_up_to_trachea(self):
        self.assertEqual(self.g.route("b10", "b0").branch_ids, ["b10", "b5", "b2", "b0"])

    def test_route_is_reversible(self):
        for a in self.g.branches:
            for b in self.g.branches:
                fwd = self.g.route(a, b).branch_ids
                self.assertEqual(fwd, self.g.route(b, a).branch_ids[::-1])

    def test_cost_does_not_change_branch_sequence_in_a_tree(self):
        for a in self.g.branches:
            for b in self.g.branches:
                self.assertEqual(
                    self.g.route(a, b, cost="length").branch_ids,
                    self.g.route(a, b, cost="hops").branch_ids,
                )

    def test_nearest_unvisited(self):
        visited = {"b0", "b1", "b3", "b7"}
        r = self.g.nearest_unvisited("b7", visited)
        self.assertEqual(r.goal, "b8")  # sibling of b7, 0 mm between ends
        self.assertIsNone(self.g.nearest_unvisited("b7", set(self.g.branches)))

    def test_segment_lookup(self):
        self.assertEqual(self.g.branch_of_segment("Lingula: Superior"), "b9")

    def test_json_round_trip(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "g.json"
            out.write_text(json.dumps(self.g.to_json_dict()))
            g2 = AirwayGraph.from_json(out)
        self.assertEqual(g2.route("b7", "b9").branch_ids, self.g.route("b7", "b9").branch_ids)
        self.assertEqual(g2.branches["b4"].segments, self.g.branches["b4"].segments)

    def test_route_names(self):
        r = self.g.route("b6", "b10")
        self.assertEqual(r.branch_names, ["LLL bronchus", "Left upper lobe bronchus",
                                          "LUL bronchus (upper division)"])

    def test_polyline(self):
        r = self.g.route("b6", "b10")
        pts = r.polyline()
        # Distances grow from 0 and match the sum of the branch lengths used.
        self.assertEqual(pts[0].mm, 0.0)
        self.assertTrue(all(a.mm < b.mm for a, b in zip(pts, pts[1:])))
        total = sum(self.g.branches[i].length for i in r.branch_ids)
        self.assertAlmostEqual(pts[-1].mm, total)
        # b6 is walked backwards (up): it starts at its tip and ends at node n3.
        self.assertEqual(pts[0].xyz, self.g.branches["b6"].points[-1])
        self.assertEqual(pts[0].direction, "up")
        # Junction points are not repeated.
        self.assertEqual(len(pts), sum(len(self.g.branches[i].points) for i in r.branch_ids) - 2)
        # Last point is the end of the goal branch.
        self.assertEqual(pts[-1].xyz, self.g.branches["b10"].points[-1])

    def test_unknown_branch(self):
        with self.assertRaises(KeyError):
            self.g.route("b0", "b99")


if __name__ == "__main__":
    unittest.main()
