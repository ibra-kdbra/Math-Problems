"""Lenia in NumPy: the model code of Lenia.ipynb, importable by the notebook and the tests.

Adapted from the Jupyter version of Lenia by Bert Wang-Chak Chan
(https://github.com/Chakazul/Lenia), MIT licence, see ../LICENSE.md. The functions are the
notebook's own; they were moved here unchanged apart from the grid size becoming a parameter
(it was the global SIZE) so the tests can use a small world.

Model (B. W.-C. Chan, "Lenia: Biology of Artificial Life", Complex Systems 28(3), 2019,
arXiv:1812.05433): a world A of values in [0, 1] is convolved with a ring-shaped kernel K of
radius R (normalised to sum 1) to give the potential U = K * A; the growth function G maps U to
[-1, 1], and each step adds a fraction dt of the growth:

    A <- clip(A + dt * G(K * A), 0, 1),   G(u) = 2 * max(0, 1 - (u - mu)^2 / (9 sigma^2))^4 - 1
"""

import numpy as np

SIZE = 1 << 8  # default world size (cells per side)


class Lenia:
    def __init__(self, size=SIZE):
        self.size = size
        self.mid = size // 2

    def set_params(self, R, peaks, mu, sigma, dt, kernel_type=0, delta_type=0):
        """R: kernel radius in cells; peaks: heights of the kernel's concentric rings; mu, sigma:
        centre and width of the growth function; dt: time step; kernel_type 0 = quad4
        polynomial, 1 = bump4 exponential; delta_type 0 = quad4, 1 = Gaussian."""
        self.R = R
        self.peaks = peaks
        self.mu = mu
        self.sigma = sigma
        self.dt = dt
        self.kernel_type = kernel_type
        self.delta_type = delta_type

    def kernel_core(self, r):
        """One ring of the kernel on r in [0, 1]: (4r(1-r))^4 or exp(4 - 1/(r(1-r))); 1 at r = 1/2."""
        rm = np.minimum(r, 1)
        if self.kernel_type == 0:
            return (4 * rm * (1 - rm)) ** 4
        with np.errstate(divide="ignore"):  # r = 0 or 1 gives exp(-inf) = 0
            return np.exp(4 - 1 / (rm * (1 - rm)))

    def kernel_shell(self, r):
        """The kernel at distance r (in units of R): len(peaks) rings, ring i scaled by peaks[i]."""
        k = len(self.peaks)
        kr = k * r
        peak = self.peaks[np.minimum(np.floor(kr).astype(int), k - 1)]
        return (r < 1) * self.kernel_core(kr % 1) * peak

    def delta_func(self, n):
        """The growth function G: 1 at n = mu, -1 far from it."""
        if self.delta_type == 0:
            return np.maximum(0, 1 - (n - self.mu) ** 2 / (self.sigma ** 2 * 9)) ** 4 * 2 - 1
        return np.exp(-((n - self.mu) ** 2) / (self.sigma ** 2 * 2)) * 2 - 1

    def calc_kernel(self):
        """Build the kernel on the world grid, normalise it to sum 1 and keep its FFT."""
        I = np.array([np.arange(self.size)] * self.size)
        X = (I - self.mid) / self.R
        Y = X.T
        D = np.sqrt(X ** 2 + Y ** 2)

        self.kernel = self.kernel_shell(D)
        self.kernel_sum = np.sum(self.kernel)
        kernel_norm = self.kernel / self.kernel_sum
        self.kernel_FFT = np.fft.fft2(kernel_norm)

    def calc_once(self, is_update=True):
        """One time step: potential = K * world (FFT convolution on the torus), growth = G(potential),
        world = clip(world + dt * growth, 0, 1)."""
        world_FFT = np.fft.fft2(self.world)
        self.potential = np.roll(np.real(np.fft.ifft2(self.kernel_FFT * world_FFT)), self.mid, (0, 1))
        self.delta = self.delta_func(self.potential)
        if is_update:
            self.world = np.maximum(0, np.minimum(1, self.world + self.delta * self.dt))

    def clear_world(self):
        self.world = np.zeros((self.size, self.size))

    def load_cells(self, id):
        """Load a preset creature (0 = Orbium bicaudatus, 1 = Rotorbium) and its parameters."""
        name, params, cells = PRESETS[id]
        self.name = name
        self.set_params(**params, peaks=np.array([1]))
        self.cells = np.array(cells)

    def add_cells(self):
        """Place the loaded cells in the middle of the world."""
        w = np.shape(self.cells)[1]
        h = np.shape(self.cells)[0]
        i = self.mid - int(w / 2)
        j = self.mid - int(h / 2)
        self.world[j:j + h, i:i + w] = self.cells

    def multiply_cells(self, n=2):
        """Scale the creature up n times (and R with it), giving a smoother version of it."""
        w = np.shape(self.cells)[1] * n
        h = np.shape(self.cells)[0] * n
        cells2 = np.zeros((h, w))
        for i in range(n):
            for j in range(n):
                cells2[i:h:n, j:w:n] = self.cells
        self.cells = cells2
        self.R = self.R * n

    def show_world(self, A, vmin=0, vmax=1, is_display=True):
        """Draw an array pixel for pixel with the jet colour map; returns (figure, image)."""
        import matplotlib.pyplot as plt

        dpi = 80
        fig = plt.figure(figsize=(np.shape(A)[1] / dpi, np.shape(A)[0] / dpi), dpi=dpi)
        ax = fig.add_axes([0, 0, 1, 1])
        ax.axis("off")
        img = ax.imshow(A, cmap="jet", interpolation="none", aspect=1, vmin=vmin, vmax=vmax)
        if is_display:
            plt.show()
        return fig, img


# Preset creatures: name, parameters, cells (from the upstream notebook).
PRESETS = [
    ("Orbium bicaudatus", dict(R=13, mu=0.15, sigma=0.014, dt=0.1), [[0,0,0,0,0,0,0.1,0.14,0.1,0,0,0.03,0.03,0,0,0.3,0,0,0,0],[0,0,0,0,0,0.08,0.24,0.3,0.3,0.18,0.14,0.15,0.16,0.15,0.09,0.2,0,0,0,0],[0,0,0,0,0,0.15,0.34,0.44,0.46,0.38,0.18,0.14,0.11,0.13,0.19,0.18,0.45,0,0,0],[0,0,0,0,0.06,0.13,0.39,0.5,0.5,0.37,0.06,0,0,0,0.02,0.16,0.68,0,0,0],[0,0,0,0.11,0.17,0.17,0.33,0.4,0.38,0.28,0.14,0,0,0,0,0,0.18,0.42,0,0],[0,0,0.09,0.18,0.13,0.06,0.08,0.26,0.32,0.32,0.27,0,0,0,0,0,0,0.82,0,0],[0.27,0,0.16,0.12,0,0,0,0.25,0.38,0.44,0.45,0.34,0,0,0,0,0,0.22,0.17,0],[0,0.07,0.2,0.02,0,0,0,0.31,0.48,0.57,0.6,0.57,0,0,0,0,0,0,0.49,0],[0,0.59,0.19,0,0,0,0,0.2,0.57,0.69,0.76,0.76,0.49,0,0,0,0,0,0.36,0],[0,0.58,0.19,0,0,0,0,0,0.67,0.83,0.9,0.92,0.87,0.12,0,0,0,0,0.22,0.07],[0,0,0.46,0,0,0,0,0,0.7,0.93,1,1,1,0.61,0,0,0,0,0.18,0.11],[0,0,0.82,0,0,0,0,0,0.47,1,1,0.98,1,0.96,0.27,0,0,0,0.19,0.1],[0,0,0.46,0,0,0,0,0,0.25,1,1,0.84,0.92,0.97,0.54,0.14,0.04,0.1,0.21,0.05],[0,0,0,0.4,0,0,0,0,0.09,0.8,1,0.82,0.8,0.85,0.63,0.31,0.18,0.19,0.2,0.01],[0,0,0,0.36,0.1,0,0,0,0.05,0.54,0.86,0.79,0.74,0.72,0.6,0.39,0.28,0.24,0.13,0],[0,0,0,0.01,0.3,0.07,0,0,0.08,0.36,0.64,0.7,0.64,0.6,0.51,0.39,0.29,0.19,0.04,0],[0,0,0,0,0.1,0.24,0.14,0.1,0.15,0.29,0.45,0.53,0.52,0.46,0.4,0.31,0.21,0.08,0,0],[0,0,0,0,0,0.08,0.21,0.21,0.22,0.29,0.36,0.39,0.37,0.33,0.26,0.18,0.09,0,0,0],[0,0,0,0,0,0,0.03,0.13,0.19,0.22,0.24,0.24,0.23,0.18,0.13,0.05,0,0,0,0],[0,0,0,0,0,0,0,0,0.02,0.06,0.08,0.09,0.07,0.05,0.01,0,0,0,0,0]]),
    ("Rotorbium", dict(R=13, mu=0.156, sigma=0.0224, dt=0.1), [[0,0,0,0,0,0,0,0,0.003978,0.016492,0.004714,0,0,0,0,0,0,0,0,0],[0,0,0,0,0,0.045386,0.351517,0.417829,0.367137,0.37766,0.426948,0.431058,0.282864,0.081247,0,0,0,0,0,0],[0,0,0,0,0.325473,0.450995,0.121737,0,0,0,0.003113,0.224278,0.47101,0.456459,0.247231,0.071609,0.013126,0,0,0],[0,0,0,0.386337,0.454077,0,0,0,0,0,0,0,0.27848,0.524466,0.464281,0.242651,0.096721,0.038476,0,0],[0,0,0.258817,0.583802,0.150994,0,0,0,0,0,0,0,0.226639,0.548329,0.550422,0.334764,0.153108,0.087049,0.042872,0],[0,0.008021,0.502406,0.524042,0.059531,0,0,0,0,0,0,0.033946,0.378866,0.615467,0.577527,0.357306,0.152872,0.090425,0.058275,0.023345],[0,0.179756,0.596317,0.533619,0.162612,0,0,0,0,0.015021,0.107673,0.325125,0.594765,0.682434,0.594688,0.381172,0.152078,0.073544,0.054424,0.030592],[0,0.266078,0.614339,0.605474,0.379255,0.195176,0.16516,0.179148,0.204498,0.299535,0.760743,1,1,1,1,0.490799,0.237826,0.069989,0.043549,0.022165],[0,0.333031,0.64057,0.686886,0.60698,0.509866,0.450525,0.389552,0.434978,0.859115,0.94097,1,1,1,1,1,0.747866,0.118317,0.037712,0.006271],[0,0.417887,0.6856,0.805342,0.824229,0.771553,0.69251,0.614328,0.651704,0.843665,0.910114,1,1,0.81765,0.703404,0.858469,1,0.613961,0.035691,0],[0.04674,0.526827,0.787644,0.895984,0.734214,0.661746,0.670024,0.646184,0.69904,0.723163,0.682438,0.618645,0.589858,0.374017,0.30658,0.404027,0.746403,0.852551,0.031459,0],[0.130727,0.658494,0.899652,0.508352,0.065875,0.009245,0.232702,0.419661,0.461988,0.470213,0.390198,0.007773,0,0.010182,0.080666,0.17231,0.44588,0.819878,0.034815,0],[0.198532,0.810417,0.63725,0.031385,0,0,0,0,0.315842,0.319248,0.321024,0,0,0,0,0.021482,0.27315,0.747039,0,0],[0.217619,0.968727,0.104843,0,0,0,0,0,0.152033,0.158413,0.114036,0,0,0,0,0,0.224751,0.647423,0,0],[0.138866,1,0.093672,0,0,0,0,0,0.000052,0.015966,0,0,0,0,0,0,0.281471,0.455713,0,0],[0,1,0.145606,0.005319,0,0,0,0,0,0,0,0,0,0,0,0.016878,0.381439,0.173336,0,0],[0,0.97421,0.262735,0.096478,0,0,0,0,0,0,0,0,0,0,0.013827,0.217967,0.287352,0,0,0],[0,0.593133,0.2981,0.251901,0.167326,0.088798,0.041468,0.013086,0.002207,0.009404,0.032743,0.061718,0.102995,0.1595,0.24721,0.233961,0.002389,0,0,0],[0,0,0.610166,0.15545,0.200204,0.228209,0.241863,0.243451,0.270572,0.446258,0.376504,0.174319,0.154149,0.12061,0.074709,0,0,0,0,0],[0,0,0.354313,0.32245,0,0,0,0.151173,0.479517,0.650744,0.392183,0,0,0,0,0,0,0,0,0],[0,0,0,0.329339,0.328926,0.176186,0.198788,0.335721,0.534118,0.549606,0.361315,0,0,0,0,0,0,0,0,0],[0,0,0,0,0.090407,0.217992,0.190592,0.174636,0.222482,0.375871,0.265924,0,0,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,0,0,0.050256,0.235176,0,0,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,0,0,0,0,0.180145,0.132616,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,0,0,0,0,0,0,0.092581,0.188519,0.118256,0,0,0,0]]),
]
