"""Design of the cone-balanced models behind the figure static/js/visuals/cone-bt.js.

The figure compares balanced truncation with positive cone-balanced truncation (Grussler and Rantzer, "On
second-order cone positive systems", SIAM J. Control Optim. 2021, Theorem 2 and Algorithm 2), carried over
to discrete time, for a series interconnection with a dominant lag:

    G(z) = 0.65^9 z^9 / ((z - 0.35)^9 (z - 0.97)).

Ten compartments form a chain; nine keep 35 % of their content per time step and the last one keeps 97 %,
each passes the rest on, and the input enters the first compartment.  The output is what the last
compartment will hold nine steps later, C A^9 x, which removes the dead time (the factor z^9), exactly as
in the figure positivity-bt.js.  That figure's own system, with ten equal lags, cannot be used here: a
second-order cone certificate needs |lambda_2|^2 <= gamma <= lambda_1^2 with a dominant eigenvalue
lambda_1 of A, and ten equal eigenvalues in one Jordan block leave no admissible cone (see the README).

For each reduced order r this script computes

  gamma   the value, on a grid, for which the cone-balanced model of order r has the smallest H-infinity
          error;
  K       a second-order cone certificate of external positivity in discrete time for that gamma,
              K has one negative eigenvalue,  A'KA - gamma K <= 0,  B'KB <= 0,  C K^-1 C' < 0,  CB > 0
          (cone invariance in discrete time: Grussler, Umenberger and Manchester, CDC 2017, Proposition 1);
  D       a diagonal solution of  At' D At - D <= -Ct' Ct  in cone coordinates that minimizes
          sum_{i>1} d_i s_i  (step 3 of Algorithm 2, with the discrete-time inequality);
  model   the cone-balanced model of order r: the states with the largest s_i d_i are kept, the first one
          (the axis of the cone) always.  In cone coordinates its certificate is diag(-s_1, s_i2, ...).

The reduced model depends on gamma only through K, and the paper leaves the choice of K open.  Here, for a
given gamma, K is the certificate closest in Frobenius norm, in balanced coordinates, to
diag(-sigma_1, sigma_2, ..., sigma_n), sigma being the Hankel singular values: for that matrix,
cone-balanced truncation would coincide with balanced truncation.  The inequalities get a margin of
1e-4 sigma_1.  gamma is swept over the interval (|lambda_2|^2, lambda_1^2) in steps of 0.01 and then in
steps of 0.001 around the best value, separately for each reduced order, because the best gamma differs
between the orders (and with it K, so the models of different orders are not nested).

Errors are normalized H-infinity errors ||G - G_r|| / ||G||, as in Figure 6 of the paper.

Numerics.  The last Hankel singular values of this chain are below 1e-15 sigma_1, so a balanced realization
of all ten states is not computable in double precision.  The design therefore starts from the balanced
realization of the states with sigma_i > 1e-12 sigma_1 (eight of them), which differs from G by less than
2 (sigma_9 + sigma_10) in the H-infinity norm, and from the output scaled to ||G|| = 1 (a certificate does
not depend on the scale of C).  All errors are computed against G itself.

Needs numpy, scipy and cvxpy (solver Clarabel).  Run (about one minute):

    python3 tests/pcbt_design.py                       prints the designs
    python3 tests/pcbt_design.py --write               also rewrites static/js/visuals/_cone-data.js

The solver may report "optimal_inaccurate"; the script therefore checks every inequality directly, for the
full model and, with the rounded numbers that the figure embeds, for every reduced model.
tests/test_bt.mjs checks the embedded models again in JavaScript.
"""
import argparse
import pathlib
import numpy as np
import scipy.linalg as sla
import cvxpy as cp
from scipy.optimize import minimize_scalar

FAST, SLOW, N = 0.35, 0.97, 10              # nine lags with the pole FAST, one with the pole SLOW
ORDERS = (1, 2, 3, 4)                       # reduced orders that the figure offers
MARGIN = 1e-4                               # times the largest Hankel singular value
NEGLIGIBLE = 1e-12                          # Hankel singular values below this share of the largest are dropped first
HORIZON = 60                                # time steps that the figure plots
LONG = 2000                                 # time steps over which nonnegativity is checked
DIGITS = 12                                 # significant digits of the embedded numbers
DATA = pathlib.Path(__file__).resolve().parent.parent / "static" / "js" / "visuals" / "_cone-data.js"


def chain(a):
    """The chain of compartments that keep the shares a, with the output C A^(n-1) x."""
    a = np.asarray(a, float); n = len(a)
    A = np.diag(a) + np.diag(1 - a[:-1], -1)
    B = np.zeros((n, 1)); B[0, 0] = 1
    C = np.zeros((1, n)); C[0, -1] = 1
    assert all(abs((C @ np.linalg.matrix_power(A, j) @ B).item()) < 1e-15 for j in range(n - 1))
    return A, B, C @ np.linalg.matrix_power(A, n - 1)


def impulse(A, B, C, steps):
    x = B[:, 0].copy(); g = np.zeros(steps)
    for k in range(steps):
        g[k] = C[0] @ x; x = A @ x
    return g                                 # g[k-1] = C A^(k-1) B


def freq(sys, w):
    """Frequency response C (e^{jw} I - A)^-1 B at the frequencies w."""
    A, B, C = sys; w = np.atleast_1d(w)
    M = np.exp(1j * w)[:, None, None] * np.eye(A.shape[0]) - A
    return (C @ np.linalg.solve(M, np.broadcast_to(B, (len(w),) + B.shape)))[:, 0, 0]


def hinf(sys, other=None, grid=4001):
    """H-infinity norm of sys, or of sys - other: grid on [0, pi], then a bounded search around the largest local maxima."""
    f = (lambda w: freq(sys, w)) if other is None else (lambda w: freq(sys, w) - freq(other, w))
    w = np.linspace(0, np.pi, grid); v = np.abs(f(w))
    peaks = [i for i in range(grid) if (i == 0 or v[i] >= v[i - 1]) and (i == grid - 1 or v[i] >= v[i + 1])]
    best = 0.0
    for i in sorted(peaks, key=lambda i: -v[i])[:4]:
        lo, hi = w[max(i - 1, 0)], w[min(i + 1, grid - 1)]
        r = minimize_scalar(lambda x: -abs(f(x)[0]), bounds=(lo, hi), method="bounded", options={"xatol": 1e-13})
        best = max(best, float(v[i]), float(-r.fun))
    return best


def gramian(A, B):
    P = sla.solve_discrete_lyapunov(A, B @ B.T)
    return (P + P.T) / 2


def psd_factor(P):
    try:
        return sla.cholesky(P, lower=True)
    except sla.LinAlgError:
        w, V = sla.eigh(P)
        return V * np.sqrt(np.clip(w, 0, None))


def balanced(A, B, C):
    Zp = psd_factor(gramian(A, B)); Zq = psd_factor(gramian(A.T, C.T))
    U, s, Vt = sla.svd(Zq.T @ Zp)
    T = Zp @ Vt.T / np.sqrt(s); Ti = (U / np.sqrt(s)).T @ Zq.T
    return Ti @ A @ T, Ti @ B, C @ T, s


def certificate(A, B, C, K, gamma):
    """(max eig of A'KA - gamma K, B'KB, C K^-1 C', CB): the first three negative, the last positive."""
    return (np.linalg.eigvalsh(A.T @ K @ A - gamma * K).max(), (B.T @ K @ B).item(),
            (C @ np.linalg.solve(K, C.T)).item(), (C @ B).item())


def is_certificate(A, B, C, K, gamma):
    w = np.linalg.eigvalsh(K); lmi, bKb, cKc, cb = certificate(A, B, C, K, gamma)
    return (w < 0).sum() == 1 and (w > 0).sum() == len(w) - 1 and lmi < 0 and bKb < 0 and cKc < 0 and cb > 0


def nearest_certificate(A, B, C, gamma, target, margin):
    n = A.shape[0]
    K = cp.Variable((n, n), symmetric=True); tau = cp.Variable(nonneg=True)
    lmi = A.T @ K @ A - gamma * K
    constraints = [(lmi + lmi.T) / 2 << -margin * np.eye(n),
                   cp.sum(cp.multiply(B @ B.T, K)) <= -margin,
                   K + tau * (C.T @ C) >> margin * np.eye(n)]
    problem = cp.Problem(cp.Minimize(cp.sum_squares(K - target)), constraints)
    try:
        problem.solve(solver=cp.CLARABEL)
    except cp.error.SolverError:
        return None, "solver error"
    if K.value is None:
        return None, problem.status
    return (K.value + K.value.T) / 2, problem.status


def cone_coordinates(A, B, C, K):
    """T with T^-1 P T^-T = diag(s) and T'KT = diag(-s_1, s_2, ..., s_n), s_2 >= ... >= s_n (Proposition 4)."""
    L = psd_factor(gramian(A, B))
    w, V = sla.eigh(L.T @ K @ L)
    order = [int(np.argmin(w))] + [int(i) for i in np.argsort(-w) if w[i] > 0]
    if len(order) != A.shape[0] or w[order[0]] >= 0:
        return None                          # K does not have n - 1 positive eigenvalues and one negative one
    w, V = w[order], V[:, order]
    s = np.sqrt(np.abs(w))
    T = L @ V / np.sqrt(s); Ti = np.linalg.inv(T)
    At, Bt, Ct = Ti @ A @ T, Ti @ B, C @ T
    if Bt[0, 0] < 0: Bt, Ct = -Bt, -Ct
    return At, Bt, Ct, s


def diagonal_observability(At, Ct, s):
    n = At.shape[0]
    d = cp.Variable(n)
    M = At.T @ cp.diag(d) @ At - cp.diag(d) + Ct.T @ Ct
    problem = cp.Problem(cp.Minimize(cp.sum(cp.multiply(d[1:], s[1:]))), [(M + M.T) / 2 << 0, d >= 1e-9])
    try:
        problem.solve(solver=cp.CLARABEL)
    except cp.error.SolverError:
        return None
    return None if d.value is None else np.array(d.value)


def cone_balanced(A, B, C, K):
    """Cone coordinates, the diagonal D and the order in which the states are kept; None if a step fails."""
    cc = cone_coordinates(A, B, C, K)
    if cc is None:
        return None
    At, Bt, Ct, s = cc
    d = diagonal_observability(At, Ct, s)
    if d is None or not np.all(np.isfinite(d)):
        return None
    order = [0] + [int(i) for i in 1 + np.argsort(-(s * d)[1:])]
    return At, Bt, Ct, s, d, order


def truncate(cb, r):
    At, Bt, Ct, s, d, order = cb
    idx = order[:r]
    return (At[np.ix_(idx, idx)], Bt[idx], Ct[:, idx]), s[idx]


def rounded(x):
    return np.vectorize(lambda v: float("%.*g" % (DIGITS, v)))(np.asarray(x, float))


def js(x):
    x = np.asarray(x, float)
    if x.ndim == 2:
        return "[" + ", ".join(js(row) for row in x) + "]"
    return "[" + ", ".join("%.*g" % (DIGITS, v) for v in x) + "]"


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--write", action="store_true", help="rewrite %s" % DATA.name)
    parser.add_argument("--out", type=pathlib.Path, default=None, help="write the data module to this file instead")
    args = parser.parse_args()
    np.set_printoptions(precision=6, suppress=True, linewidth=150)

    full = chain([FAST] * (N - 1) + [SLOW]); A, B, C = full
    g = impulse(A, B, C, LONG); peak = g.max(); norm = hinf(full)
    print("G(z) = %.2f^%d z^%d / ((z - %.2f)^%d (z - %.2f)): g_1 = %.6g, peak %.6f at step %d, min over %d steps %.3g, G(1) = %.6f, ||G|| = %.6f"
          % (1 - FAST, N - 1, N - 1, FAST, N - 1, SLOW, g[0], peak, g.argmax() + 1, LONG, g.min(), freq(full, 0.0)[0].real, norm))
    Ab, Bb, Cb, hsv = balanced(A, B, C)
    print("Hankel singular values:", " ".join("%.4g" % x for x in hsv))
    m = int((hsv > NEGLIGIBLE * hsv[0]).sum())           # states that double precision can tell from zero
    design_error = hinf(full, (Ab[:m, :m], Bb[:m], Cb[:, :m])) / norm
    print("the design uses the %d states with sigma_i > %.0e sigma_1 and the output scaled to ||G|| = 1; this model differs from G by %.1e ||G||"
          % (m, NEGLIGIBLE, design_error))
    Ad, Bd, Cd = Ab[:m, :m], Bb[:m] / np.sqrt(norm), Cb[:, :m] / np.sqrt(norm)   # balanced again, with sigma_i / ||G||
    sd = hsv[:m] / norm
    target = np.diag(sd) @ np.diag([-1.0] + [1.0] * (m - 1))

    balanced_rows = {}
    for r in ORDERS:
        red = (Ab[:r, :r], Bb[:r], Cb[:, :r]); h = impulse(*red, LONG)
        balanced_rows[r] = (hinf(full, red) / norm, h[:HORIZON].min() / peak, int(h[:HORIZON].argmin() + 1), h.min() / peak)
        print("balanced truncation, order %d: H-infinity error %.5f (bound 2 sum sigma: %.5f), min %+.4f of the peak at step %d (over %d steps: %+.2e), poles %s"
              % (r, balanced_rows[r][0], 2 * hsv[r:].sum() / norm, balanced_rows[r][1], balanced_rows[r][2], LONG, balanced_rows[r][3],
                 np.round(np.sort_complex(np.linalg.eigvals(red[0]))[::-1], 4)))

    def design(gamma):
        """The certificate and the cone-balanced realization for this gamma, or None."""
        Kb, status = nearest_certificate(Ad, Bd, Cd, gamma, target, MARGIN * sd[0])
        if Kb is None or not is_certificate(Ad, Bd, Cd, Kb, gamma):
            return None
        cb = cone_balanced(Ad, Bd, Cd, Kb)
        return None if cb is None else (Kb, cb, status)

    def reduced(cb, r):
        """The cone-balanced model of order r for G itself (output scaled back), and the diagonal of its certificate."""
        (Ar, Br, Cr), s = truncate(cb, r)
        return (Ar, Br, Cr * norm), s

    def errors(gamma):
        d = design(gamma)
        return None if d is None else [hinf(full, reduced(d[1], r)[0]) / norm for r in ORDERS]

    moduli = np.sort(np.abs(np.linalg.eigvals(A)))[::-1]
    lo, hi = moduli[1] ** 2, moduli[0] ** 2
    coarse = {}
    for gamma in np.round(np.arange(np.ceil(lo / 0.01) * 0.01, hi, 0.01), 4):
        e = errors(float(gamma))
        if e is not None: coarse[float(gamma)] = e
    print("\nsweep of gamma over (%.4f, %.4f) in steps of 0.01: a certificate for %d values, from %.2f to %.2f"
          % (lo, hi, len(coarse), min(coarse), max(coarse)))
    print("gamma: errors at orders %s in %% of ||G||" % (ORDERS,))
    for gamma in sorted(coarse)[::3]:
        print("   %.2f: %s" % (gamma, "  ".join("%7.3f" % (100 * x) for x in coarse[gamma])))

    models = []
    for k, r in enumerate(ORDERS):
        start = min(coarse, key=lambda gamma: coarse[gamma][k])
        fine = {start: coarse[start]}
        for gamma in np.round(np.arange(start - 0.012, start + 0.0121, 0.001), 4):
            if lo < gamma < hi and float(gamma) not in fine:
                e = errors(float(gamma))
                if e is not None: fine[float(gamma)] = e
        gamma = min(fine, key=lambda x: fine[x][k])
        worst = max(e[k] for e in coarse.values())
        Kb, cb, status = design(gamma)
        lmi, bKb, cKc, cb_ = certificate(Ad, Bd, Cd, Kb, gamma)
        (Ar, Br, Cr), s = reduced(cb, r)
        Ar, Br, Cr, s = rounded(Ar), rounded(Br), rounded(Cr), rounded(s)       # what the figure embeds
        Kt = np.diag(np.concatenate([[-s[0]], s[1:]]))
        red = (Ar, Br, Cr); h = impulse(*red, LONG)
        assert is_certificate(*red, Kt, gamma), "the rounded reduced model lost its certificate"
        assert h.min() >= 0, "the rounded reduced model is not nonnegative"
        error = hinf(full, red) / norm
        poles = np.sort_complex(np.linalg.eigvals(Ar))[::-1]
        bound = 2 * np.sqrt(cb[3] * cb[4])[cb[5][r:]].sum()          # for the scaled design model, whose norm is 1
        print("\norder %d: best gamma %.4f (solver status %s); certificate of the design model in balanced coordinates (max eig, b'Kb, c K^-1 c', cb): %s"
              % (r, gamma, status, tuple(float("%.3g" % x) for x in (lmi, bKb, cKc, cb_))))
        print("   cone-balanced model: H-infinity error %.5f (over the sweep %.4f to %.4f; bound 2 sum sqrt(s_i d_i): %.4f), min %+.2e of the peak over %d steps, poles %s"
              % (error, coarse[start][k], worst, bound, h.min() / peak, LONG, np.round(poles, 4)))
        print("   certificate of the reduced model, K = diag(-s_1, s_i, ...) (max eig, b'Kb, c K^-1 c', cb): %s" % (tuple(float("%.3g" % x) for x in certificate(*red, Kt, gamma)),))
        print("   balanced truncation of the same order: error %.5f, min %+.4f of the peak" % (balanced_rows[r][0], balanced_rows[r][1]))
        models.append(dict(order=r, gamma=gamma, A=Ar, B=Br[:, 0], C=Cr[0], s=s, error=error))

    lines = ["// Cone-balanced models for the figure cone-bt.js. Generated by tests/pcbt_design.py: do not edit by hand.",
             "// For each reduced order: gamma with the smallest H-infinity error, the model (A, B, C) in cone coordinates,",
             "// the diagonal s of its certificate K = diag(-s[0], s[1], ...) and its H-infinity error relative to ||G||.",
             "export const CONE = {",
             "  fast: %g, slow: %g, n: %d, steps: %d," % (FAST, SLOW, N, HORIZON),
             "  models: ["]
    for m in models:
        lines.append("    { order: %d, gamma: %.4f, error: %.6g," % (m["order"], m["gamma"], m["error"]))
        lines.append("      A: %s," % js(m["A"]))
        lines.append("      B: %s, C: %s, s: %s }," % (js(m["B"]), js(m["C"]), js(m["s"])))
    lines += ["  ],", "};", ""]
    text = "\n".join(lines)
    out = args.out or (DATA if args.write else None)
    if out is not None:
        out.write_text(text, encoding="utf-8")
        print("\nwrote", out)
    else:
        print("\n" + text)


if __name__ == "__main__":
    main()
