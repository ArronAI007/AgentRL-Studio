import unittest

from calculator import add, divide, multiply, subtract


class CalculatorTests(unittest.TestCase):
    def test_arithmetic(self) -> None:
        self.assertEqual(add(2, 3), 5)
        self.assertEqual(subtract(7, 2), 5)
        self.assertEqual(multiply(4, 3), 12)
        self.assertEqual(divide(5, 2), 2.5)

    def test_divide_by_zero(self) -> None:
        with self.assertRaises(ZeroDivisionError):
            divide(2, 0)


if __name__ == "__main__":
    unittest.main()

