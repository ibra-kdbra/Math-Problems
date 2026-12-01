"""Compare the differentiator with SymPy.

Usage: python3 sympy_check.py PATH/TO/differentiator

For a fixed list of expressions and a few hundred random ones the program is run with --print;
its first three derivatives must equal SymPy's (symbolically for the fixed list, numerically at
several points for all), and its Taylor coefficients must equal SymPy's f^(k)(a)/k!.
"""

import math
import random
import subprocess
import sys

import sympy
from sympy.parsing.sympy_parser import convert_xor, parse_expr, rationalize, standard_transformations

X = sympy.Symbol("x")
POSITIVE = sympy.Symbol("x", positive=True)     # for symbolic comparisons: x^(x-2) = x^x / x^2
NAMES = {
    "x": X, "e": sympy.E, "pi": sympy.pi, "ln": sympy.log, "exp": sympy.exp, "sqrt": sympy.sqrt,
    "sin": sympy.sin, "cos": sympy.cos, "tan": sympy.tan, "asin": sympy.asin, "acos": sympy.acos,
    "atan": sympy.atan, "sinh": sympy.sinh, "cosh": sympy.cosh, "tanh": sympy.tanh,
}
TRANSFORMS = standard_transformations + (convert_xor, rationalize)   # 0.25 is 1/4, as in the program
POINTS = (0.35, 0.8, 1.3, 2.1)
DERIVATIVES = 3
SERIES = 5

FIXED = [
    "(x - 3)^2 * (7 - x) + x^2", "sin(x) + cos(x^2) / 3", "x^x", "3 - x^2", "x/(x+1)", "x*ln(x)",
    "cos(x)/x", "2^x", "x^(1/3)", "e^(2*x) * pi", "tan(x)", "asin(x/3) + acos(x/4)", "atan(x^2)",
    "sinh(x) * cosh(2*x) - tanh(x)", "exp(-x^2/2)", "sqrt(1 + x^2)", "x^sin(x)", "ln(ln(x+3))",
    "(x-1)/(x+1)^2", "-x^2 + 2*-x", "x^2^3", "1/(1-x/3)", "0.5*x^3 - 1.25*x",
]


def sym(text):
    return parse_expr(text, local_dict=dict(NAMES), transformations=TRANSFORMS)


def value(expression, point):
    """A float, or None where the expression is not a finite real number."""
    try:
        v = complex(expression.subs(X, point).evalf(30))
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    if not math.isfinite(v.real) or not math.isfinite(v.imag) or abs(v.imag) > 1e-12 * max(1.0, abs(v.real)):
        return None
    return v.real


def close(a, b, tolerance=1e-8):
    return abs(a - b) <= tolerance * max(1.0, abs(a), abs(b))


def run(binary, text, point):
    out = subprocess.run([binary, "--print", "-e", text, f"-D{DERIVATIVES}", f"-S{SERIES}", f"-P{point}"],
                         capture_output=True, text=True, timeout=60)
    if out.returncode != 0:
        raise RuntimeError(f"exit status {out.returncode}: {out.stderr.strip()}")
    fields = {}
    for line in out.stdout.splitlines():
        key, _, rest = line.partition(" = ")
        fields[key] = rest
    return fields


def random_expression(rng, depth):
    if depth == 0 or rng.random() < 0.25:
        return rng.choice(["x", "x", "x", "2", "3", "1/2", "pi", "e", "0.25"])
    a, b = random_expression(rng, depth - 1), random_expression(rng, depth - 1)
    kind = rng.randrange(10)
    if kind == 0:
        return f"({a}) + ({b})"
    if kind == 1:
        return f"({a}) - ({b})"
    if kind == 2:
        return f"({a}) * ({b})"
    if kind == 3:
        return f"({a}) / (2 + ({b})^2)"            # a denominator without zeros
    if kind == 4:
        return f"({a})^{rng.choice(['2', '3', '-1', '1/2'])}" if rng.random() < 0.5 else f"(1 + ({a})^2)^({b})"
    if kind == 5:
        return f"-({a})"
    function = rng.choice(["sin", "cos", "atan", "sinh", "tanh", "exp", "ln1", "sqrt1", "asin1"])
    if function == "ln1":
        return f"ln(1 + ({a})^2)"
    if function == "sqrt1":
        return f"sqrt(2 + ({a})^2)"
    if function == "asin1":
        return f"asin(({a}) / (2 + ({a})^2))"
    if function in ("exp", "sinh") and len(a) > 20:
        return f"{function}(({a}) / (3 + ({a})^2))"
    return f"{function}({a})"


def check(binary, text, symbolic, point=0.7):
    """Returns a list of problems (empty when everything agrees)."""
    problems = []
    try:
        result = run(binary, text, point)
    except (RuntimeError, subprocess.TimeoutExpired) as error:
        return [f"program failed: {error}"]
    f = sym(text)
    if sym(result["f"]) - f != 0 and sympy.simplify(sym(result["f"]) - f) != 0:
        problems.append(f"parsed as {result['f']}")
    expected = f
    for k in range(1, DERIVATIVES + 1):
        expected = sympy.diff(expected, X)
        key = f"d{k}"
        if key not in result:
            break                                    # too large to print: left out by the program
        mine = sym(result[key])
        if symbolic and sympy.simplify((mine - expected).subs(X, POSITIVE)) != 0:
            problems.append(f"{key} = {result[key]} is not d^{k}f/dx^{k} = {expected}")
        for p in POINTS:
            want, got = value(expected, p), value(mine, p)
            if want is not None and (got is None or not close(want, got)):
                problems.append(f"{key} at {p}: {got} instead of {want}")
    coefficients = [float(c) for c in result["taylor"].split()]
    at_point = value(f, point)
    if at_point is not None and abs(at_point) > 1e300:
        return problems                              # beyond double precision: nothing to compare
    expected = f
    for k, c in enumerate(coefficients):
        if k > 0:
            expected = sympy.diff(expected, X)
        want = value(expected, point)
        if want is not None:
            want /= math.factorial(k)
        if math.isfinite(c) and (want is None or not close(want, c, 1e-7)):
            problems.append(f"Taylor coefficient {k}: {c} instead of {want}")
        if not math.isfinite(c) and want is not None:
            problems.append(f"Taylor coefficient {k}: undefined, SymPy gives {want}")
    return problems


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    binary = sys.argv[1]
    failures = 0
    for text in FIXED:
        problems = check(binary, text, symbolic=True)
        failures += bool(problems)
        print(("ok    " if not problems else "FAIL  ") + text)
        for problem in problems[:3]:
            print("        " + problem)

    rng = random.Random(20261201)
    checked, random_failures = 0, 0
    for _ in range(200):
        text = random_expression(rng, 3)
        problems = check(binary, text, symbolic=False, point=rng.choice([0.3, 0.7, 1.1]))
        checked += 1
        if problems:
            random_failures += 1
            print("FAIL  " + text)
            for problem in problems[:3]:
                print("        " + problem)
    print(f"{'ok  ' if random_failures == 0 else 'FAIL'}  {checked} random expressions, {random_failures} disagreeing")
    failures += random_failures
    print(f"{failures} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
