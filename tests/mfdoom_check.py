"""Independent check of the data-driven control figure (static/js/visuals/mfdoom.js).

A second implementation, in Python with NumPy, of the closed loop that the figure simulates: DeePC with and
without the MFDOOM correction (Barak & Grussler, IFAC World Congress 2026, arXiv 2607.07082) on the paper's
DC-motor example. Unlike the figure, it solves the whole KKT system at every step with numpy.linalg.solve.
The two agree to within 0.01 rad/s (about 1e-5 rad/s mostly; up to 3e-3 rad/s right after the disturbance
stops, where the adaptive gain is sensitive to rounding), and the summary numbers agree to four decimals.

Usage:
    node tests/test_mfdoom.mjs dump.json     # the figure's inputs and trajectories
    python3 tests/mfdoom_check.py dump.json  # recomputes them and compares
"""
import json
import sys

import numpy as np

A_P, B_P, C_P, TS = 0.010615, 0.174131, 26.363636, 0.05


def hankel(w, L):
    w = np.asarray(w, float)
    return np.array([w[i:i + len(w) - L + 1] for i in range(L)])


def simulate(u_data, y_data, r, v, noise, mfdoom, Tini=20, N=5, Q=1000., R=0.1, Kg=1., Ks=1e5,
             TiniD=2, Td=20, Kgd=1., KGamma=1000., eps=0.02, delta=1e-9):
    K = len(r)
    L = Tini + N
    U, Y = hankel(u_data, L), hankel(y_data, L)
    Up, Uf, Yp, Yf = U[:Tini], U[Tini:], Y[:Tini], Y[Tini:]
    ng = U.shape[1]
    Hgg = Q * Yf.T @ Yf + R * Uf.T @ Uf + Kg * np.eye(ng) + Ks * Yp.T @ Yp
    uss = r[0] * (1 - A_P) / (C_P * B_P)
    x = B_P * uss / (1 - A_P)
    uh = np.full(K + Tini, uss)
    yh = np.full(K + Tini, C_P * x)
    dd, phase, gamma, start = [], "idle", 0.0, -1
    y_out = np.zeros(K)
    g_out = np.zeros(K)
    for k in range(K):
        u_ini, y_ini = uh[k:k + Tini], yh[k:k + Tini]
        rr = np.array([r[min(k + j, K - 1)] for j in range(N)])
        active = mfdoom and phase == "active"
        if active:
            D = hankel(dd, TiniD + N)
            Dp, Df = D[:TiniD], D[TiniD:]
            nd = D.shape[1]
            H = np.zeros((ng + nd, ng + nd))
            H[:ng, :ng] = Hgg
            H[:ng, ng:] = -Q * gamma * Yf.T @ Df
            H[ng:, :ng] = H[:ng, ng:].T
            H[ng:, ng:] = Q * gamma ** 2 * Df.T @ Df + Kgd * np.eye(nd)
            f = np.concatenate([Q * Yf.T @ rr + Ks * Yp.T @ y_ini, -Q * gamma * Df.T @ rr])
            E = np.zeros((Tini + TiniD, ng + nd))
            E[:Tini, :ng] = Up
            E[Tini:, ng:] = Dp
            e = np.concatenate([u_ini, dd[-TiniD:]])
        else:
            H, f, E, e = Hgg, Q * Yf.T @ rr + Ks * Yp.T @ y_ini, Up, u_ini
        nz, nc = H.shape[0], E.shape[0]
        sol = np.linalg.solve(np.block([[H, E.T], [E, -delta * np.eye(nc)]]), np.concatenate([f, e]))
        g = sol[:ng]
        u0, y0 = Uf[0] @ g, Yf[0] @ g
        d0 = Df[0] @ sol[ng:nz] if active else 0.0
        y = C_P * x + noise[k]
        y_out[k] = y
        x = A_P * x + B_P * (u0 + v[k])
        uh[Tini + k], yh[Tini + k] = u0, y
        da = y0 - y
        if mfdoom:
            if phase == "idle" and abs(da) >= eps:
                phase = "collect"
            if phase == "collect":
                dd.append(da)
                if len(dd) >= Td:
                    phase, gamma, start = "active", 1.0, k + 1
            elif phase == "active":
                dd = dd[1:] + [da]
                gamma = 1.0 / (1.0 + KGamma * (da - d0) ** 2)
        g_out[k] = gamma
    return y_out, g_out, start


def main(path):
    J = json.load(open(path))
    ud, yd, r, nz = (np.array(J[k]) for k in ("u_data", "y_data", "r", "noise"))
    worst = 0.0
    for key, run in J["runs"].items():
        name, noisy = key.split("/")
        noisy = noisy == "true"
        v = np.array(run["v"])
        on = np.array(run["on"], bool)
        noise = nz if noisy else np.zeros(len(r))
        kw = dict(Kg=10., Kgd=10.) if noisy else {}
        ya, _, _ = simulate(ud, yd, r, v, noise, False, **kw)
        yb, _, start = simulate(ud, yd, r, v, noise, True, **kw)
        da = np.abs(ya - np.array(run["y_deepc"])).max()
        db = np.abs(yb - np.array(run["y_mfdoom"])).max()
        worst = max(worst, da, db)
        rms = lambda e: float(np.sqrt(np.mean(e ** 2)))
        eb = yb - r
        stop = np.flatnonzero(np.diff(on.astype(int)) == -1)[-1] + 1
        late = np.flatnonzero(np.abs(eb[stop:stop + 60]) > 0.05)
        print(f"{key:13} largest difference to the figure: DeePC {da:.1e}, MFDOOM {db:.1e} | RMS error while disturbed "
              f"{rms((ya - r)[on]):.4f} / {rms(eb[on]):.4f} (figure {run['rmsOn']['deepc']:.4f} / {run['rmsOn']['mfdoom']:.4f}) | "
              f"MFDOOM corrects from step {start} | after the disturbance stops at {stop * TS:.2f} s: |e| > 0.05 rad/s in "
              f"{len(late)} steps, peak {np.abs(eb[stop:stop + 60]).max():.3f}")
    print("largest difference over all runs:", f"{worst:.1e}")
    return worst


if __name__ == "__main__":
    sys.exit(0 if main(sys.argv[1]) < 1e-2 else 1)
