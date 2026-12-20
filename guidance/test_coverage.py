import unittest
from pathlib import Path

from airway_graph import AirwayGraph
from coverage import Coverage, Observation as O, grade, VISITED, UNCERTAIN, UNVISITED

SOURCE = Path(__file__).resolve().parent / "source" / "airway.data.js"


class CoverageTests(unittest.TestCase):
    def setUp(self):
        self.g = AirwayGraph.from_bronchsim(SOURCE)
        self.c = Coverage(self.g)

    def feed(self, *obs):
        return [self.c.update(o) for o in obs]

    def test_confident_steps_confirm(self):
        self.feed(O("b0", 0.9), O("b1", 0.8), O("b4", 0.85))
        self.assertEqual(self.c.visited, {"b0", "b1", "b4"})
        self.assertEqual(self.c.visits["b4"], 1)

    def test_same_branch_is_one_visit(self):
        self.feed(O("b0", 0.9), O("b0", 0.9), O("b0", 0.9))
        self.assertEqual(self.c.visits["b0"], 1)

    def test_uncertain_is_unknown_not_a_visit(self):
        self.feed(O("b0", 0.9), O("b1", 0.5, uncertain=True))
        self.assertEqual(self.c.status["b1"], UNCERTAIN)
        self.assertNotIn("b1", self.c.visited)
        self.assertEqual(self.c.summary()["unknown_steps"], 1)

    def test_uncertain_does_not_downgrade_a_visited_branch(self):
        self.feed(O("b0", 0.9), O("b0", 0.4, uncertain=True))
        self.assertEqual(self.c.status["b0"], VISITED)

    def test_no_guess_is_unknown(self):
        ev = self.c.update(O(None))
        self.assertEqual(ev["kind"], "unknown")
        self.assertEqual(set(self.c.status.values()), {UNVISITED})

    def test_jump_is_flagged_and_not_counted(self):
        self.feed(O("b0", 0.9), O("b1", 0.9), O("b4", 0.9))
        ev = self.c.update(O("b8", 0.9))  # b4 -> b8 is two branches away
        self.assertEqual(ev["kind"], "jump_flagged")
        self.assertNotIn("b8", self.c.visited)
        self.assertEqual(self.c.status["b8"], UNCERTAIN)
        self.assertEqual(len(self.c.flags), 1)

    def test_unknown_steps_allow_a_longer_move(self):
        self.feed(O("b4", 0.9), O("b3", 0.3, uncertain=True))
        ev = self.c.update(O("b8", 0.9))  # two hops, one unknown step in between
        self.assertEqual(ev["kind"], "confirmed")

    def test_two_agreeing_jumps_are_accepted(self):
        self.feed(O("b0", 0.9), O("b9", 0.9))
        ev = self.c.update(O("b9", 0.9))
        self.assertEqual(ev["kind"], "jump_accepted")
        self.assertIn("b9", self.c.visited)

    def test_reset_keeps_history_and_skips_jump_check(self):
        self.feed(O("b0", 0.9), O("b1", 0.9))
        self.c.reset_tracking()
        self.assertIsNone(self.c.suggest_next())
        ev = self.c.update(O("b9", 0.9))
        self.assertEqual(ev["kind"], "confirmed")
        self.assertEqual(self.c.visited, {"b0", "b1", "b9"})

    def test_min_score(self):
        c = Coverage(self.g, min_score=0.7)
        self.assertEqual(c.update(O("b0", 0.6))["kind"], "unknown")
        self.assertEqual(c.update(O("b0", 0.8))["kind"], "confirmed")

    def test_route_hidden_while_uncertain(self):
        self.feed(O("b0", 0.9), O("b1", 0.9))
        self.assertIsNotNone(self.c.suggest_next())
        self.feed(O("b3", 0.4, uncertain=True))
        self.assertIsNone(self.c.suggest_next())
        self.feed(O("b3", 0.9))
        self.assertNotIn(self.c.suggest_next().goal, self.c.visited)

    def test_unknown_branch_raises(self):
        with self.assertRaises(KeyError):
            self.c.update(O("b99", 0.9))

    def test_map_state(self):
        self.feed(O("b0", 0.9), O("b1", 0.9), O("b3", 0.4, uncertain=True))
        m = self.c.map_state()
        by = {b["id"]: b for b in m["branches"]}
        self.assertEqual(by["b0"]["symbol"], "✓")
        self.assertEqual(by["b3"]["symbol"], "?")
        self.assertTrue(by["b3"]["revealed"])
        self.assertFalse(by["b2"]["revealed"])
        self.assertTrue(by["b4"]["frontier"])  # child of visited b1
        self.assertFalse(by["b7"]["frontier"])
        self.assertTrue(by["b1"]["current"])
        for b in by.values():
            for k in ("from", "to"):
                self.assertTrue(all(0 <= v <= 1 for v in b["schematic"][k]))
        self.assertEqual(len(by["b0"]["anatomical"]), len(self.g.branches["b0"].points))
        # Siblings do not overlap in the schematic.
        self.assertNotEqual(by["b9"]["schematic"]["to"], by["b10"]["schematic"]["to"])

    def test_scripted_path_and_grading(self):
        """A scripted path: confident, uncertain, a jump, and a wrong confident reading."""
        truth = ["b0", "b1", "b1", "b4", "b4", "b3", "b7"]
        script = [
            O("b0", 0.92),                    # right
            O("b1", 0.88),                    # right
            O("b4", 0.41, uncertain=True),    # unknown, wrong guess (truth b1)
            O("b4", 0.90),                    # right
            O("b8", 0.80),                    # jump: wrong, caught and not counted
            O("b4", 0.86),                    # truth b3, confident and WRONG (adjacent, so not caught)
            O(None),                          # unknown, no guess (truth b7)
        ]
        self.feed(*script)
        g = grade(self.c.events, truth)
        self.assertEqual(g["readings"], 7)
        self.assertEqual(g["confirmed_correct"], 3)
        self.assertEqual(g["confirmed_wrong"], 1)
        self.assertEqual(g["flagged_wrong"], 1)
        self.assertEqual(g["unknown_with_wrong_guess"], 1)
        self.assertEqual(g["unknown_no_guess"], 1)
        self.assertEqual(self.c.visited, {"b0", "b1", "b4"})

    def test_grade_length_mismatch(self):
        self.feed(O("b0", 0.9))
        with self.assertRaises(ValueError):
            grade(self.c.events, [])


if __name__ == "__main__":
    unittest.main()
