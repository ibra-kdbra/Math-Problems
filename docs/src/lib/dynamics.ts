/**
 * Small numerical routines used to compute figures at build time (no data files needed):
 * Lorenz trajectories with fourth-order Runge-Kutta and the logistic-map bifurcation diagram.
 */
export type Vec3 = [number, number, number];

export function lorenzDerivative([x, y, z]: Vec3, sigma = 10, rho = 28, beta = 8 / 3): Vec3 {
  return [sigma * (y - x), x * (rho - z) - y, x * y - beta * z];
}

/** Integrate the Lorenz system with RK4; returns `steps + 1` states including the start. */
export function lorenzTrajectory(start: Vec3, steps: number, h = 0.01, sigma = 10, rho = 28, beta = 8 / 3): Vec3[] {
  const out: Vec3[] = [start];
  let s = start;
  const add = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  for (let i = 0; i < steps; i++) {
    const k1 = lorenzDerivative(s, sigma, rho, beta);
    const k2 = lorenzDerivative(add(s, k1, h / 2), sigma, rho, beta);
    const k3 = lorenzDerivative(add(s, k2, h / 2), sigma, rho, beta);
    const k4 = lorenzDerivative(add(s, k3, h), sigma, rho, beta);
    s = [
      s[0] + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
      s[1] + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
      s[2] + (h / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
    ];
    out.push(s);
  }
  return out;
}

/** Points (r, x) of the logistic map's attractor for r in [rMin, rMax]. */
export function logisticBifurcation(rMin = 2.5, rMax = 4, columns = 300, transient = 400, keep = 60): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < columns; i++) {
    const r = rMin + ((rMax - rMin) * i) / (columns - 1);
    let x = 0.5;
    for (let n = 0; n < transient; n++) x = r * x * (1 - x);
    const seen = new Set<string>();
    for (let n = 0; n < keep; n++) {
      x = r * x * (1 - x);
      const key = x.toFixed(3);
      if (!seen.has(key)) {
        seen.add(key);
        points.push([r, x]);
      }
    }
  }
  return points;
}
