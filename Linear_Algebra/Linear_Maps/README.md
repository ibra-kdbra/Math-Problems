# Linear Maps

See what a 2 × 2 matrix does to the plane. Drag the images of the two basis vectors and the whole grid
follows, together with the ellipse that the unit circle becomes and the directions the map keeps, its
eigenvectors. The command line prints the same facts, writes the picture as an SVG file, and finds the
singular values of a matrix of any size.

![The map with columns (2, 1) and (1, 2): slanted grid, ellipse and two perpendicular eigenvector lines](screenshot.png)

*The symmetric matrix with columns (2, 1) and (1, 2). It stretches by 3 along one diagonal and leaves the other
as it is.*

## The mathematics

**The columns are the picture.** The matrix

$$A = \begin{pmatrix} a & b \\ c & d \end{pmatrix}$$

sends $\mathbf i = (1, 0)$ to its first column $(a, c)$ and $\mathbf j = (0, 1)$ to its second, $(b, d)$. Every
other point follows, because $A(x\,\mathbf i + y\,\mathbf j) = x\,A\mathbf i + y\,A\mathbf j$. Areas grow by the
factor $\det A = ad - bc$; a negative determinant means the plane was turned over.

**Eigenvectors** are the directions that are only scaled, $A\mathbf v = \lambda\mathbf v$. The factors are the roots
of $\lambda^2 - (a + d)\lambda + (ad - bc) = 0$. There are four cases, and the program tells them apart:

| Case | Example | Directions kept |
| --- | --- | --- |
| two different real roots | symmetric, saddle | two |
| a double root, $A = \lambda I$ | scaling | all of them |
| a double root, any other $A$ | shear | one |
| a complex pair | rotation | none |

The root with the larger magnitude is computed first and the other from the product $\lambda_1\lambda_2 = \det A$,
so neither loses digits when they are far apart. The determinant itself is computed without cancellation, with
Kahan's method and a fused multiply-add.

**Singular values** are the half-axes of the ellipse. In two dimensions they have a closed form: with

$$q = \tfrac12\sqrt{(a+d)^2 + (c-b)^2}, \qquad r = \tfrac12\sqrt{(a-d)^2 + (c+b)^2}$$

they are $q + r$ and $|q - r|$. Larger matrices go through one-sided Jacobi rotations, which make the columns of
$A V$ orthogonal pair by pair until their lengths are the singular values.

**Playing the map.** With $\det A \ge 0$ the map splits into a symmetric stretch and then a rotation, $A = R(\theta)S$
(the polar decomposition). The animation turns by $t\theta$ and stretches by $(1-t)I + tS$, so a rotation looks like
one and the plane is never flattened on the way. A map that turns the plane over has to pass through determinant 0,
and takes the straight line from $I$ to $A$.

**Power iteration** repeats $\mathbf v \leftarrow A\mathbf v / \lVert A\mathbf v\rVert$. The direction tends to the
eigenvector whose eigenvalue is larger in magnitude, and the error shrinks by $|\lambda_2/\lambda_1|$ each time.
`--power` prints the steps with the Rayleigh quotient $\mathbf v \cdot A\mathbf v$, the current estimate of
$\lambda_1$.

## The window

| Input | Action |
| --- | --- |
| Drag the tip of an arrow | set a column of the matrix (Shift: half steps) |
| 1 to 8 | shear, rotation, symmetric, reflection, projection, Fibonacci, spiral, saddle |
| Space | play from the identity to the map, or pause |
| P | one more step of power iteration |
| I, T, R | replace the matrix by its inverse, its transpose, the identity |
| E, C, G | show or hide the eigenvectors, the circle, the original grid |
| S | save the picture as `linear-map.svg` |
| Mouse wheel, H | zoom, hide the panel |

## The command line

```console
$ ./build/linear-maps --matrix 3,1,0,2 --report
matrix        [3 1; 0 2]
in words      Stretches by 3 and 2 along two slanted lines.
determinant   6
trace         5
eigenvalue 1  3 along (1, 0)
eigenvalue 2  2 along (0.7071, -0.7071)
singular 1    3.256616538: (0.8817, 0.4719) goes to (3.117, 0.9437)
...
```

| Option | Meaning |
| --- | --- |
| `--matrix a,b,c,d` | the matrix, row by row |
| `--preset NAME`, `--list` | a named map; list them |
| `--report` | determinant, eigenvalues, singular values, condition number and polar parts |
| `--power N`, `--start x,y` | print N steps of power iteration |
| `--svg FILE` | write the picture |
| `--file FILE` | singular values, rank and condition number of an m × n matrix, one row per line; the eigenvalues too if it is symmetric |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

`data/hilbert4.txt` holds the 4 × 4 Hilbert matrix. Its condition number is about 15,500:

```bash
./build/linear-maps --file data/hilbert4.txt
```

The exit status is 0 on success, 1 when a file cannot be read or written, and 2 for a mistake on the command line.

## Build, run and test

You need a C++17 compiler, [CMake](https://cmake.org) 3.25 or later and [Ninja](https://ninja-build.org). An
installed raylib 5.0 or later is used; otherwise CMake downloads and builds raylib 5.5, which on Linux needs the
X11 and OpenGL development packages:

```bash
sudo apt-get install cmake ninja-build libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev
```

```bash
cmake --preset=default
cmake --build --preset=default
./build/linear-maps
ctest --test-dir build --output-on-failure
```

Add `-DLINEAR_MAPS_VIEWER=OFF` to the first command to build only the command line, without raylib.

The tests check known matrices, then 20,000 random ones: trace and determinant against the eigenvalues,
$A\mathbf v = \lambda\mathbf v$, the singular vectors, the polar parts, and the closed forms against the Jacobi
algorithm. Larger matrices are checked by multiplying the factors back together and against the known eigenvalues
of the second difference matrix.

## Files

| File | Contents |
| --- | --- |
| `src/linear_map.hpp` | 2 × 2 matrices: eigenvalues, singular values, polar parts, power iteration, the description in words |
| `src/dense.hpp` | m × n matrices: reading a file, singular values, eigenvalues of symmetric matrices |
| `src/picture.hpp` | the SVG picture |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |

## References

- G. H. Golub and C. F. Van Loan, *Matrix Computations*, 4th edition, Johns Hopkins University Press, 2013:
  power iteration, Jacobi methods and the singular value decomposition.
- N. J. Higham, *Functions of Matrices*, SIAM, 2008: the polar decomposition.
- C.-P. Jeannerod, N. Louvet and J.-M. Muller, "Further analysis of Kahan's algorithm for the accurate computation
  of 2 × 2 determinants", *Mathematics of Computation* 82, 2013.
