# -*- coding: utf-8 -*-
"""Python reference implementations of every built-in model (pure numpy, no plotting).

Each function is a verbatim copy of the corresponding `sim_*` function in the course demo programs
(《系统动力学与未来预测》 ch01…ch16 demo scripts); only the Gradio / plotting parts are left out.
tests/test_model_parity.py runs the browser engine (play/js/engine.js + models.js) through Node on the same
parameters and compares every trajectory point with these functions.  tests/test_reference_vs_demo.py (internal,
skipped when the demo directory is not present) checks that the copies here equal the originals bit for bit.

REFERENCE[model_id](params) -> dict(series={js_id: ndarray}, head=k)  (head: compare only the first k points of
the auxiliaries when the Python code pads the last point by copying the previous one)
"""
from __future__ import annotations

import numpy as np

# ===================================================================== ch03 · stock & flow
T1, T2, T_TUB = 4.0, 8.0, 16.0


def _inflow_at(x, in1, in2):
    return in1 if x < T1 else (in2 if x < T2 else 0.0)


def sim_bathtub(in1, in2, out, L0, dt=0.05):
    n = int(round(T_TUB / dt))
    t = np.arange(n + 1) * dt
    L = np.empty(n + 1)
    L[0] = L0
    for i in range(n):
        net = _inflow_at(t[i], in1, in2) - out
        L[i + 1] = max(0.0, L[i] + net * dt)
    return t, L


T_DRAIN = 6.0


def sim_drain(dt, tau, L0, T=T_DRAIN):
    n = max(1, int(round(T / dt)))
    t = np.arange(n + 1) * dt
    L = np.empty(n + 1)
    L[0] = L0
    r = dt / tau
    for i in range(n):
        L[i + 1] = float(np.clip(L[i] * (1.0 - r), -1e12, 1e12))
    return t, L


PPM0, GTC_PER_PPM = 420.0, 2.13


def sim_carbon(E0, target, yrs, absorb, y_start=2025, y_end=2100):
    years = np.arange(y_start, y_end + 1)
    frac = np.clip((years - y_start) / float(max(yrs, 1)), 0.0, 1.0)
    E = E0 + (target - E0) * frac
    added = np.zeros_like(E)
    for i in range(1, len(years)):
        added[i] = added[i - 1] + (E[i - 1] - absorb)
    ppm = PPM0 + added / GTC_PER_PPM
    return years, E, ppm


R0_RES, D_RATE = 100.0, 0.03


def sim_pop_res(rho, c, g, d=D_RATE, X0=2.0, R0=R0_RES, T=300.0, dt=0.1):
    n = int(round(T / dt))
    t = np.arange(n + 1) * dt
    X = np.empty(n + 1); R = np.empty(n + 1)
    X[0], R[0] = X0, R0
    for i in range(n):
        births_net = g * X[i] * (R[i] / R0) - d * X[i]
        regen = rho * (R0 - R[i])
        consume = c * X[i]
        X[i + 1] = max(0.0, min(X[i] + births_net * dt, 1e6))
        R[i + 1] = max(0.0, R[i] + (regen - consume) * dt)
    return t, X, R


# ===================================================================== ch04 · the 30-line engine
def simulate(stocks, flows, t_end, dt=0.5, params=None):
    p = params or {}
    names = list(stocks)
    n = max(1, int(round(t_end / dt)))
    hist = {"t": np.arange(n + 1) * dt}
    for k in names:
        hist[k] = np.empty(n + 1)
        hist[k][0] = stocks[k]
    state = dict(stocks)
    for i in range(n):
        d = flows(state, i * dt, p)
        for k in names:
            state[k] += d.get(k, 0.0) * dt
            hist[k][i + 1] = state[k]
    return hist


def simulate_rk4(stocks, flows, t_end, dt=0.5, params=None):
    p = params or {}
    names = list(stocks)
    n = max(1, int(round(t_end / dt)))
    hist = {"t": np.arange(n + 1) * dt}
    for k in names:
        hist[k] = np.empty(n + 1)
        hist[k][0] = stocks[k]
    state = dict(stocks)
    for i in range(n):
        t = i * dt
        k1 = flows(state, t, p)
        s2 = {k: state[k] + 0.5 * dt * k1.get(k, 0.0) for k in names}
        k2 = flows(s2, t + 0.5 * dt, p)
        s3 = {k: state[k] + 0.5 * dt * k2.get(k, 0.0) for k in names}
        k3 = flows(s3, t + 0.5 * dt, p)
        s4 = {k: state[k] + dt * k3.get(k, 0.0) for k in names}
        k4 = flows(s4, t + dt, p)
        for k in names:
            state[k] += dt / 6.0 * (k1.get(k, 0.0) + 2 * k2.get(k, 0.0) + 2 * k3.get(k, 0.0) + k4.get(k, 0.0))
            hist[k][i + 1] = state[k]
    return hist


def population_flows(state, t, p):
    P = state["population"]
    return {"population": p["birth_rate"] * P - p["death_rate"] * P + p["migration"]}


def crowded_flows(state, t, p):
    P = state["population"]
    b_eff = p["birth_rate"] * (1.0 - P / p.get("K", 800.0))
    return {"population": b_eff * P - p["death_rate"] * P + p["migration"]}


def run_pop(b, d, M, P0=100.0, years=100.0, dt=0.5, rk4=False, flows=population_flows, **extra):
    p = dict(birth_rate=b, death_rate=d, migration=M)
    p.update(extra)
    eng = simulate_rk4 if rk4 else simulate
    h = eng({"population": float(P0)}, flows, years, dt, p)
    return h["t"], h["population"]


# ===================================================================== ch05 · classic models
def sim_exponential(r, X0, T, n=1201):
    t = np.linspace(0.0, T, n)
    return t, X0 * np.exp(r * t)


def sim_logistic(r, K, X0, T, n=1201):
    t = np.linspace(0.0, T, n)
    X = K / (1.0 + (K / max(X0, 1e-9) - 1.0) * np.exp(-r * t))
    return t, X


def sim_sir(beta, gamma, I0, S0, days, dt=0.1):
    n = max(1, int(round(days / dt)))
    t = np.arange(n + 1) * dt
    S = np.empty(n + 1); I = np.empty(n + 1); R = np.empty(n + 1)
    S[0], I[0], R[0] = S0, I0, max(0.0, 1.0 - S0 - I0)
    for i in range(n):
        inf = beta * S[i] * I[i]
        rec = gamma * I[i]
        S[i + 1] = max(0.0, S[i] - inf * dt)
        I[i + 1] = max(0.0, I[i] + (inf - rec) * dt)
        R[i + 1] = R[i] + rec * dt
    return t, S, I, R


def bass_cum(t, p, q, m):
    e = np.exp(-(p + q) * np.asarray(t, dtype=float))
    return m * (1.0 - e) / (1.0 + (q / max(p, 1e-9)) * e)


def lv_euler(al, be, de, ga, x0, y0, T, dt):
    n = max(1, int(round(T / dt)))
    x = np.empty(n + 1); y = np.empty(n + 1)
    x[0], y[0] = x0, y0
    for i in range(n):
        x[i + 1] = float(np.clip(x[i] + (al * x[i] - be * x[i] * y[i]) * dt, 0.0, 1e9))
        y[i + 1] = float(np.clip(y[i] + (de * x[i] * y[i] - ga * y[i]) * dt, 0.0, 1e9))
    return x, y


def sim_lv(al, be, de, ga, x0, y0, T, n=1501):
    """solve_ivp (RK45, rtol 1e-8) reference; only used for a loose check of the RK4 run."""
    from scipy.integrate import solve_ivp

    def rhs(_t, z):
        x, y = z
        return [al * x - be * x * y, de * x * y - ga * y]

    t_eval = np.linspace(0.0, T, n)
    sol = solve_ivp(rhs, (0.0, T), [x0, y0], t_eval=t_eval, max_step=T / 800.0, rtol=1e-8, atol=1e-10)
    return t_eval, sol.y[0], sol.y[1]


# ===================================================================== ch01 · systems thinking
def sim_shower(delay_s, gain, T_goal, T_cold=20.0, sens=0.35, dt=0.1, T_end=120.0):
    n = int(round(T_end / dt))
    lag = int(round(delay_s / dt))
    u = np.zeros(n + 1)
    T = np.zeros(n + 1)
    T[0] = T_cold
    for i in range(n):
        u_eff = u[max(0, i - lag)]
        T[i + 1] = T_cold + sens * u_eff
        du = gain * (T_goal - T[i + 1])
        u[i + 1] = np.clip(u[i] + du * dt, 0.0, 100.0)
    return np.arange(n + 1) * dt, T, u


def sim_firm(policy, improve=0.2, start_week=0.0, demand=120.0, overtime_cap=0.35, weeks=104.0, dt=0.25):
    n = int(round(weeks / dt))
    B, Cap = 40.0, 1.0
    hist = {"t": [0.0], "B": [B], "C": [Cap]}
    for i in range(n):
        t = i * dt
        arrival = 100.0 if t < 10 else demand
        pressure = max(0.0, (B - 40.0) / 40.0)
        if policy == "symptomatic":
            overtime = min(overtime_cap, 0.6 * pressure)
            imp = 0.0
        else:
            overtime = 0.0
            imp = improve if (t >= start_week and Cap < 1.35) else 0.0
        completion = 100.0 * Cap * (1 + overtime) * (1 - imp)
        recovery = 0.05 * max(0.0, 1.0 - Cap)
        dB = arrival - completion
        dC = 0.30 * imp * (1.6 - Cap) - 0.30 * overtime * Cap + recovery
        B = max(0.0, B + dB * dt)
        Cap = max(0.2, Cap + dC * dt)
        hist["t"].append(t + dt); hist["B"].append(B); hist["C"].append(Cap)
    return {k: np.array(v) for k, v in hist.items()}


# ===================================================================== ch06 · delays
T_STEP = 5.0
U0 = 100.0


def _grid(tau, n_max):
    dt = min(0.05, tau / max(n_max, 1) / 8.0)
    T = max(40.0, 4.0 * tau)
    nstep = int(round(T / dt))
    return np.arange(nstep + 1) * dt, dt, T


def sim_delay_step(n, tau, u1, t, dt):
    u = np.where(t < T_STEP, U0, u1)
    if n <= 0:
        lag = int(round(tau / dt))
        return np.concatenate([np.full(lag, U0), u[: len(t) - lag]])
    tk = tau / n
    S = np.full(n, U0 * tk)
    out = np.empty(len(t))
    out[0] = S[-1] / tk
    for i in range(len(t) - 1):
        flow = S / tk
        inflow = np.concatenate(([u[i]], flow[:-1]))
        S = S + (inflow - flow) * dt
        out[i + 1] = S[-1] / tk
    return out


D0 = 4.0
WEEKS = 70


def sim_beer(weeks=WEEKS, d0=D0, d1=8.0, t_step=5, alpha=0.20, beta=0.30, theta=0.25,
             cover=4.0, ship_delay=2, order_delay=1, prod_delay=3, info_share=False):
    nT = 4
    inv = np.full(nT, cover * d0)
    back = np.zeros(nT)
    fcast = np.full(nT, d0)
    SL = np.zeros(nT)
    ship_pipe = [[d0] * ship_delay for _ in range(nT)]
    order_pipe = [[d0] * order_delay for _ in range(nT)]
    prod_pipe = [d0] * prod_delay
    for i in range(nT):
        SL[i] = d0 * (ship_delay + order_delay) if i < 3 else d0 * prod_delay

    orders = np.zeros((weeks, nT)); net = np.zeros((weeks, nT)); dem = np.zeros(weeks)
    for t in range(weeks):
        demand = d1 if t >= t_step else d0
        dem[t] = demand
        for i in range(nT):
            a = prod_pipe.pop(0) if i == 3 else ship_pipe[i].pop(0)
            inv[i] += a; SL[i] -= a
        inc = np.zeros(nT); inc[0] = demand
        for i in range(1, nT):
            inc[i] = order_pipe[i - 1].pop(0)
        for i in range(nT):
            due = back[i] + inc[i]
            s = min(inv[i], due)
            inv[i] -= s; back[i] = due - s
            if i > 0:
                ship_pipe[i - 1].append(s)
        for i in range(nT):
            sig = demand if info_share else inc[i]
            fcast[i] += theta * (sig - fcast[i])
        for i in range(nT):
            want_inv = cover * fcast[i]
            want_SL = fcast[i] * ((ship_delay + order_delay) if i < 3 else prod_delay)
            O = max(0.0, fcast[i] + alpha * (want_inv - inv[i] + back[i])
                    + alpha * beta * (want_SL - SL[i]))
            orders[t, i] = O; SL[i] += O
            (prod_pipe if i == 3 else order_pipe[i]).append(O)
        net[t] = inv - back
    return dict(orders=orders, net=net, demand=dem)


DT_MAP, T_MAP = 0.05, 120.0


def sim_dde(alphas, tau, phi=0.0, dt=DT_MAP, T=T_MAP, want_traj=False):
    a = np.atleast_1d(np.asarray(alphas, dtype=float))
    n = int(round(T / dt))
    lag = max(1, int(round(tau / dt)))
    x = np.empty((n + 1, a.size)); x[0] = 1.0
    for i in range(n):
        xd = x[i - lag] if i >= lag else np.ones(a.size)
        S = x[i] - xd
        x[i + 1] = np.clip(x[i] - a * (xd + phi * S) * dt, -1e120, 1e120)
    return np.arange(n + 1) * dt, x[:, 0]


# ===================================================================== ch02 · archetypes
def sim_limits(g, K=100.0, T=100.0, dt=0.25):
    t = np.arange(0, T + dt, dt)

    def run(gg):
        X = np.empty(len(t))
        X[0] = 2.0
        for i in range(len(t) - 1):
            X[i + 1] = X[i] + gg * X[i] * (1 - X[i] / K) * dt
        return X
    return t, run(g), run(1.8 * g)


def sim_shifting(erode, T=104.0, dt=0.25):
    t = np.arange(0, T + dt, dt)
    S = np.empty(len(t)); Cap = np.empty(len(t)); U = np.empty(len(t))
    S[0], Cap[0] = 30.0, 1.0
    for i in range(len(t) - 1):
        u = 0.5 * S[i]
        inflow = 10.0 + 20.0 * (1.0 - Cap[i])
        dS = inflow - 0.35 * u - 7.0 * Cap[i]
        dC = -erode * u + 0.0016 * (1.0 - Cap[i])
        S[i + 1] = min(400.0, max(0.0, S[i] + dS * dt))
        Cap[i + 1] = max(0.2, Cap[i] + dC * dt)
        U[i] = u
    U[-1] = 0.5 * S[-1]
    return t, S, Cap, U


def sim_commons(greed, T=90.0, dt=0.1):
    t = np.arange(0, T + dt, dt)
    R = np.empty(len(t)); E = np.empty(len(t)); H = np.empty(len(t))
    R[0], E[0] = 90.0, 1.0
    r, K, A, q, cost = 0.25, 100.0, 15.0, 0.02, 0.5
    for i in range(len(t) - 1):
        regen = r * R[i] * (1 - R[i] / K) * (R[i] - A) / (K - A)
        harvest = q * E[i] * R[i]
        profit = q * R[i] - cost
        R[i + 1] = max(0.0, R[i] + (regen - harvest) * dt)
        E[i + 1] = min(60.0, max(0.5, E[i] + greed * E[i] * profit * dt))
        H[i] = harvest
    H[-1] = q * E[-1] * R[-1]
    return t, R, E, H, A


def sim_success(alpha, T=30.0, dt=0.1):
    t = np.arange(0, T + dt, dt)
    PA = np.empty(len(t)); PB = np.empty(len(t))
    PA[0], PB[0] = 1.04, 0.96
    for i in range(len(t) - 1):
        a = max(PA[i], 1e-6) ** alpha
        b = max(PB[i], 1e-6) ** alpha
        sA = a / (a + b)
        PA[i + 1] = max(0.0, PA[i] + (0.6 * sA - 0.3 * PA[i]) * dt)
        PB[i + 1] = max(0.0, PB[i] + (0.6 * (1 - sA) - 0.3 * PB[i]) * dt)
    a = max(PA[-1], 1e-6) ** alpha
    b = max(PB[-1], 1e-6) ** alpha
    return t, PA, PB, a / (a + b)


# ===================================================================== ch07 · world models
T_WORLD, DT_WORLD = 200.0, 0.25
W_TH = 0.60
P_MAX = 80.0
D0_WORLD = 0.010


def mini_world(R0=1000.0, c0=2.0, tau=40.0, b0=0.040, eff_g=0.0, eff_start=0.0, eff_cap=1e9,
               t_policy=None, pol_c=0.55, pol_p=0.4, pol_b=0.012, T=T_WORLD, dt=DT_WORLD, P0=1.0, Z0=0.0, Rh=50.0,
               d0=D0_WORLD, Pmax=P_MAX, w_th=W_TH, kd=0.25, d_extra_max=0.05, pz=0.10, Zc=50.0, dmg=0.6):
    n = int(round(T / dt))
    t = np.arange(n + 1) * dt
    P = np.empty(n + 1); R = np.empty(n + 1); Z = np.empty(n + 1)
    W = np.empty(n + 1); Br = np.empty(n + 1); Dr = np.empty(n + 1)
    P[0], R[0], Z[0] = P0, R0, Z0
    for i in range(n):
        eff = min(eff_cap, (1.0 + eff_g) ** max(0.0, t[i] - eff_start))
        c, pzz, b = c0, pz, b0
        if t_policy is not None and t[i] >= t_policy:
            c, pzz, b = c0 * pol_c, pz * pol_p, pol_b
        ease = R[i] / (R[i] + Rh)
        ext = P[i] * (c / eff) * ease
        w = ease * max(0.0, 1.0 - dmg * Z[i] / Zc)
        birth = b * max(0.0, 1.0 - P[i] / Pmax)
        death = d0 + min(kd * max(0.0, w_th - w), d_extra_max)
        W[i], Br[i], Dr[i] = w, birth, death
        P[i + 1] = max(1e-6, P[i] + (birth - death) * P[i] * dt)
        R[i + 1] = max(0.0, R[i] - ext * dt)
        Z[i + 1] = max(0.0, Z[i] + (pzz * ext - Z[i] / tau) * dt)
    W[-1], Br[-1], Dr[-1] = W[-2], Br[-2], Dr[-2]
    return {"t": t, "P": P, "R": R, "Z": Z, "W": W, "birth": Br, "death": Dr}


K0_ERO = 100.0


def carrying(eps, rho=0.02, g=0.08, T=300.0, dt=0.25, K0=K0_ERO, P0=5.0):
    n = int(round(T / dt))
    t = np.arange(n + 1) * dt
    P = np.empty(n + 1); K = np.empty(n + 1)
    P[0], K[0] = P0, K0
    for i in range(n):
        dP = g * P[i] * (1.0 - P[i] / max(K[i], 1e-6))
        dK = rho * K[i] * (1.0 - K[i] / K0) - eps * P[i]
        P[i + 1] = max(1e-6, P[i] + dP * dt)
        K[i + 1] = max(0.0, K[i] + dK * dt)
    return t, P, K


# ===================================================================== ch09 · leverage
RMAX = 1000.0
RCOEF = 0.05
ALLEE0 = 0.12


def regen_f(R, allee=ALLEE0):
    x = np.asarray(R, dtype=float) / RMAX
    return RCOEF * np.asarray(R, dtype=float) * (x - allee) / (1.0 - allee) * (1.0 - x)


def msy_of(allee):
    xs = np.linspace(allee, 1.0, 2001)
    vals = regen_f(xs * RMAX, allee)
    i = int(np.argmax(vals))
    return float(vals[i]), float(xs[i])


def sim_economy(policy=None, t_policy=20.0, years=200.0, dt=0.1, e=0.5, s=0.25, delta=0.05, R0=950.0, K0=3.0,
                K_target=19.0, param_cut=0.85, quota_frac=0.95, buffer_frac=0.15, allee=ALLEE0):
    msy, xmsy = msy_of(allee)
    n = int(round(years / dt))
    t = np.arange(n + 1) * dt
    R = np.empty(n + 1); K = np.empty(n + 1); Y = np.empty(n + 1)
    R[0], K[0] = R0, K0
    for i in range(n):
        active = (policy is not None) and (t[i] >= t_policy)
        x = R[i] / RMAX
        e_now = e * param_cut if (active and policy == "param") else e
        extraction = e_now * K[i] * x
        if active and policy == "structure":
            frac = (x - allee) / max(xmsy - allee, 1e-9)
            quota = quota_frac * msy * float(min(max(frac, 0.0), 1.0))
            extraction = min(extraction, quota)
        inject = 0.0
        if policy == "buffer" and t_policy <= t[i] < t_policy + dt:
            inject = buffer_frac * RMAX / dt
        Y[i] = extraction
        s_now = s
        if active and policy == "goal" and K[i] >= K_target:
            s_now = min(s, delta * K[i] / max(extraction, 1e-9))
        R[i + 1] = max(0.0, R[i] + (float(regen_f(R[i], allee)) - extraction + inject) * dt)
        K[i + 1] = max(0.0, K[i] + (s_now * extraction - delta * K[i]) * dt)
    Y[-1] = Y[-2]
    return t, R, K, Y


# ===================================================================== ch14 · Amara
def amara(a=6.0, b=1.4, tau=2.5, r=0.30, c=0.08, T_end=30.0, dt=0.005, E0=0.02, K0=0.02):
    n = int(T_end / dt)
    t = np.arange(n) * dt
    E = np.zeros(n); K = np.zeros(n)
    E[0], K[0] = E0, K0
    nov = np.exp(-t / max(tau, 1e-6))
    for i in range(n - 1):
        dE = a * nov[i] * E[i] * (1 - E[i]) - b * max(0.0, E[i] - K[i]) + c * (K[i] - E[i])
        dK = r * K[i] * (1 - K[i])
        E[i + 1] = min(max(E[i] + dE * dt, 1e-4), 1.0)
        K[i + 1] = min(K[i] + dK * dt, 1.0)
    return t, E, K


# ===================================================================== ch16 · bank run
def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -60.0, 60.0)))


T_RUN = 60
D0_BANK = 100.0
ASSET_COVER = 1.10


def bank_run(rumor, liq=0.20, theta=0.45, insured=0.0, fire_sale=0.30, T=T_RUN, k=0.5, tau=4.0, a_queue=0.25,
             a_delay=0.65, b_solv=0.8, w_base=0.002, w_max=0.35, beta=14.0, refill=0.015):
    D0 = D0_BANK
    D, L = D0, liq * D0
    I = ASSET_COVER * D0 - L
    P = float(rumor)
    scale = 1.0 - float(insured)
    hist = dict(D=[D], P=[P], S=[(L + I) / D], w=[w_base], L=[L])
    for t in range(1, T + 1):
        gap = liq * D - L
        if gap > 0:
            move = min(gap, refill * D0, I)
            L += move
            I -= move
        w = w_base + (w_max - w_base) * scale * _sigmoid(beta * (P - theta))
        W = w * D
        cash = min(L, W)
        L -= cash
        need = W - cash
        paid = cash
        if need > 1e-12:
            book = min(need / max(1.0 - fire_sale, 1e-6), I)
            I -= book
            paid += book * (1.0 - fire_sale)
        delay = need / W if W > 1e-12 else 0.0
        D = max(D - paid, 1e-9)
        S = (L + I) / D
        queue = float(np.clip((w - w_base) / max(w_max - w_base, 1e-9), 0, 1))
        s_gap = float(np.clip((1.05 - S) / 0.15, 0, 1))
        rumor_t = rumor * np.exp(-t / tau)
        target = float(np.clip(rumor_t + a_queue * queue + a_delay * np.clip(delay, 0, 1) + b_solv * s_gap, 0, 1))
        P = float(np.clip(P + k * (target - P), 0, 1))
        for key, val in zip("DPSwL", (D, P, S, w, L)):
            hist[key].append(val)
    return {q: np.array(v) for q, v in hist.items()}


# ===================================================================== ch15 · SD forecasting
N0 = 100.0
BASE = dict(gA=0.27, rho=0.30, tau_F=1.2, lam1=0.8, cap=1.00, tau_P=1.5, tau_I=4.0, I_cap=0.90, beta=2.00, sigma=0.55,
            eta=0.95, tau_lay=0.6, hire=0.9, tr_base=0.30, tr_gain=2.50, tau_tr=6.0, dep=0.30, obs=2.50, omega=0.0,
            A0=0.12, I0=0.85, F0=0.02, L0=97.0, S0=0.55)


def sim_labor(years=20.0, dt=0.02, **kw):
    p = dict(BASE)
    p.update(kw)
    a = {k: np.atleast_1d(np.asarray(v, dtype=float)) for k, v in p.items()}
    n_run = max(x.size for x in a.values())
    for k in a:
        if a[k].size == 1:
            a[k] = np.repeat(a[k], n_run)
    n = int(round(years / dt))
    t = np.arange(n + 1) * dt
    sh = (n_run, n + 1)
    A = np.empty(sh); I = np.empty(sh); F = np.empty(sh)
    L = np.empty(sh); U = np.empty(sh); S = np.empty(sh)
    P = np.empty(sh); D = np.empty(sh)
    A[:, 0], I[:, 0], F[:, 0] = a["A0"], a["I0"], a["F0"]
    L[:, 0] = a["L0"]; U[:, 0] = N0 - a["L0"]; S[:, 0] = a["S0"]
    P[:, 0] = U[:, 0] / N0
    for i in range(n):
        u = U[:, i] / N0
        dP = (u - P[:, i]) / a["tau_P"]
        I_star = np.clip(a["I_cap"] - a["beta"] * P[:, i], 0.05, 1.0)
        dI = (I_star - I[:, i]) / a["tau_I"]
        dA = (a["gA"] + a["rho"] * F[:, i]) * A[:, i] * (1 - A[:, i])
        Phi = a["cap"] * A[:, i] * I[:, i] * (1 - a["omega"] * 2.0 * P[:, i])
        dF = (1.0 + a["lam1"] * F[:, i]) / a["tau_F"] * (Phi - F[:, i])
        D[:, i] = N0 * (1 - a["sigma"] * F[:, i] * (1 - a["eta"] * S[:, i]))
        lay = np.maximum(0.0, L[:, i] - D[:, i]) / a["tau_lay"]
        vac = np.maximum(0.0, D[:, i] - L[:, i])
        rehire = a["hire"] * np.minimum(vac, U[:, i]) * S[:, i]
        Tr = a["tr_base"] + a["tr_gain"] * P[:, i] + a["omega"] * 1.5 * F[:, i]
        dS = (Tr * (1 - S[:, i]) / a["tau_tr"]
              - a["dep"] * S[:, i] * u
              - a["obs"] * S[:, i] * np.maximum(0.0, dF))
        A[:, i + 1] = np.clip(A[:, i] + dA * dt, 0.0, 1.0)
        I[:, i + 1] = np.clip(I[:, i] + dI * dt, 0.0, 1.0)
        F[:, i + 1] = np.clip(F[:, i] + dF * dt, 0.0, 1.0)
        L[:, i + 1] = np.clip(L[:, i] + (rehire - lay) * dt, 0.0, N0)
        U[:, i + 1] = N0 - L[:, i + 1]
        S[:, i + 1] = np.clip(S[:, i] + dS * dt, 0.02, 1.0)
        P[:, i + 1] = np.maximum(0.0, P[:, i] + dP * dt)
    D[:, -1] = D[:, -2]
    return dict(t=t, A=A, I=I, F=F, L=L, U=U, S=S, P=P, D=D, u=U / N0)


def run1(years=20.0, dt=0.02, **kw):
    r = sim_labor(years=years, dt=dt, **kw)
    return {k: (v if k == "t" else v[0]) for k, v in r.items()}


# ===================================================================== registry: model id -> reference trajectories
def _ref_bathtub(p):
    t, L = sim_bathtub(p["in1"], p["in2"], p["out_rate"], p["L0"])
    return dict(series={"L": L})


def _ref_drain(p):
    t, L = sim_drain(p["_dt"], p["tau"], p["L0"])
    return dict(series={"L": L, "exact": p["L0"] * np.exp(-t / p["tau"])})


def _ref_carbon(p):
    years, E, ppm = sim_carbon(p["E0"], p["target"], int(p["yrs"]), p["absorb"])
    return dict(series={"ppm": ppm, "emission": E})


def _ref_pop_res(p):
    t, X, R = sim_pop_res(p["rho"], p["c"], p["g"])
    return dict(series={"X": X, "R": R})


def _ref_population(p):
    flows = crowded_flows if p.get("crowd", 0) > 0 else population_flows
    t, P = run_pop(p["b"], p["d"], p["M"], P0=p["P0"], years=p.get("_end", 100.0), dt=p.get("_dt", 0.5),
                   rk4=p.get("_method") == "rk4", flows=flows, K=p.get("Kc", 800.0))
    return dict(series={"P": P})


def _ref_exponential(p):
    t, X = sim_exponential(p["r"], p["X0"], 120.0)
    return dict(series={"X": X}, rtol=1e-6)


def _ref_logistic(p):
    t, X = sim_logistic(p["r"], p["Kcap"], p["X0"], 120.0)
    return dict(series={"X": X}, rtol=1e-6)


def _ref_sir(p):
    I0 = p["I0_pct"] / 100.0
    S0 = (1.0 - p["vacc"]) * (1.0 - I0)
    t, S, I, R = sim_sir(p["beta"], p["gamma"], I0, S0, days=200.0)
    return dict(series={"S": S, "I": I, "R": R})


def _ref_bass(p):
    t = np.arange(401) * 0.05
    return dict(series={"A": bass_cum(t, p["p"], p["q"], p["m"])}, rtol=1e-6, atol=1e-6)


def _ref_lv_euler(p):
    x0, y0 = 0.5 * p["gamma"] / p["delta"], 0.5 * p["alpha"] / p["beta"]
    x, y = lv_euler(p["alpha"], p["beta"], p["delta"], p["gamma"], x0, y0, 40.0, 0.1)
    return dict(series={"x": x, "y": y})


def _ref_lv_ivp(p):
    x0, y0 = 0.5 * p["gamma"] / p["delta"], 0.5 * p["alpha"] / p["beta"]
    t, x, y = sim_lv(p["alpha"], p["beta"], p["delta"], p["gamma"], x0, y0, 40.0)
    return dict(series={"x": x, "y": y}, rtol=1e-4, atol=1e-4)


def _ref_shower(p):
    t, T, u = sim_shower(p["delay_s"], p["gain"], p["T_goal"])
    return dict(series={"u": u, "T_out": T[1:]}, shift={"T_out": 0})   # JS T_out[i] == Python T[i+1]


def _ref_delay_order(p):
    dt = 0.05                                    # _grid(tau=10, n<=12) -> dt 0.05, T 40 (the model's fixed grid)
    t = np.arange(801) * dt
    return dict(series={"out1": sim_delay_step(1, p["tau"], p["u1"], t, dt), "out3": sim_delay_step(3, p["tau"], p["u1"], t, dt),
                        "outn": sim_delay_step(int(p["n"]), p["tau"], p["u1"], t, dt), "outpipe": sim_delay_step(0, p["tau"], p["u1"], t, dt)})


def _ref_beer(p):
    r = sim_beer(d1=p["d1"], alpha=p["alpha"], beta=p["beta"], theta=p["theta"], info_share=p.get("info", 0) > 0)
    s = {"demand": r["demand"]}
    for i, k in enumerate("rwdf"):
        s["ord_" + k] = r["orders"][:, i]
        s["net_" + k] = r["net"][:, i]
    return dict(series=s)


def _ref_dde(p):
    t, x = sim_dde([p["alpha"]], p["tau"], p["phi"], want_traj=True)
    return dict(series={"x": x})


def _ref_firm(p):
    h = sim_firm("symptomatic" if p["policy"] == 0 else "structural", p["improve"], p["start_week"], p["demand"], p["overtime_cap"])
    return dict(series={"B": h["B"], "Cap": h["C"]})


def _ref_limits(p):
    t, X1, X2 = sim_limits(p["g"], K=p["Kc"])
    return dict(series={"X": X1, "X2": X2})


def _ref_shifting(p):
    t, S, Cap, U = sim_shifting(p["erode"])
    return dict(series={"Sx": S, "Cap": Cap, "u": U})


def _ref_commons(p):
    t, R, E, H, A = sim_commons(p["greed"])
    return dict(series={"R": R, "Ef": E, "harvest": H})


def _ref_success(p):
    t, PA, PB, _ = sim_success(p["alpha"])
    return dict(series={"PA": PA, "PB": PB})


def _ref_world(p):
    tp = None if p["t_policy"] >= 999 else p["t_policy"]
    h = mini_world(R0=p["R0"], c0=p["c0"], tau=p["tau"], b0=p["b0"], eff_g=p["eff_g"], eff_start=p["eff_start"], eff_cap=p["eff_cap"],
                   t_policy=tp, pol_c=p["pol_c"], pol_p=p["pol_p"], pol_b=p["pol_b"])
    return dict(series={"P": h["P"], "R": h["R"], "Z": h["Z"], "w": h["W"], "birth": h["birth"], "death": h["death"]},
                head={"w": -1, "birth": -1, "death": -1})


def _ref_erosion(p):
    t, P, K = carrying(p["eps"], p["rho"], p["g"])
    return dict(series={"P": P, "Kc": K})


def _ref_economy(p):
    pol = [None, "param", "buffer", "structure", "goal"][int(p["policy"])]
    t, R, K, Y = sim_economy(policy=pol, t_policy=p["t_policy"], param_cut=1.0 - p["tax_pct"] / 100.0, buffer_frac=p["buffer_pct"] / 100.0,
                             quota_frac=p["quota_frac"], K_target=p["K_target"])
    return dict(series={"R": R, "Kc": K, "extraction": Y}, head={"extraction": -1})


def _ref_amara(p):
    t, E, K = amara(a=p["a"], b=p["b"], tau=p["tau"], r=p["r"], c=p["c"])
    return dict(series={"Ex": E, "Kc": K}, head={"Ex": 6000, "Kc": 6000})


def _ref_bank(p):
    h = bank_run(p["rumor"], liq=p["liq"], theta=p["theta"], insured=p["insured"], fire_sale=p["fire_sale"])
    return dict(series={"D": h["D"], "P": h["P"], "L": h["L"], "Sr": h["S"][1:], "w": h["w"][1:]})


def _ref_ai_labor(p):
    r = run1(gA=p["gA"], tau_I=p["tau_I"], tau_tr=p["tau_tr"], sigma=p["sigma"], beta=p["bet"], I_cap=p["I_cap"], tr_base=p["tr_base"],
             omega=p["omega"], cap=p["cap"])
    return dict(series={"A": r["A"], "I": r["I"], "Fa": r["F"], "L": r["L"], "Sk": r["S"], "Pr": r["P"], "U": r["U"], "u": r["u"], "Dd": r["D"]},
                head={"Dd": -1})


REFERENCE = {
    "bathtub": _ref_bathtub, "drain": _ref_drain, "carbon": _ref_carbon, "pop_res": _ref_pop_res, "population": _ref_population,
    "exponential": _ref_exponential, "logistic": _ref_logistic, "sir": _ref_sir, "bass": _ref_bass,
    "lv": _ref_lv_euler, "lv@ivp": _ref_lv_ivp, "shower": _ref_shower, "delay_order": _ref_delay_order, "beer": _ref_beer, "dde": _ref_dde,
    "firm": _ref_firm, "limits": _ref_limits, "shifting": _ref_shifting, "commons": _ref_commons, "success": _ref_success,
    "world": _ref_world, "erosion": _ref_erosion, "economy": _ref_economy, "amara": _ref_amara, "bank": _ref_bank, "ai_labor": _ref_ai_labor,
}

# How each model is run for the comparison: extra JS time settings (so that the grids line up with the Python code)
# and a few alternative parameter sets besides the model's own default / presets.
RUN_TIME = {
    "lv": {"method": "euler", "dt": 0.1},          # lv_euler(dt = T/400)
    "lv@ivp": {"method": "rk4", "dt": 40.0 / 1500},  # solve_ivp sampled on 1501 points
}
ALT_PARAMS = {
    "bathtub": [{"in1": 12, "in2": 2, "out_rate": 6, "L0": 10}],
    "drain": [{"tau": 0.4, "L0": 50, "_dt": 0.5}, {"tau": 0.4, "L0": 50, "_dt": 0.1}, {"tau": 1.0, "L0": 20, "_dt": 0.25}],
    "population": [{"b": 0.025, "d": 0.008, "M": 0.2, "P0": 100, "crowd": 0, "_dt": 10.0, "_method": "euler"},
                   {"b": 0.025, "d": 0.008, "M": 0.2, "P0": 100, "crowd": 0, "_dt": 10.0, "_method": "rk4"},
                   {"b": 0.025, "d": 0.008, "M": 0.2, "P0": 100, "crowd": 1, "Kc": 800, "_end": 800.0}],
    "sir": [{"beta": 1.2, "gamma": 0.2, "vacc": 0.0, "I0_pct": 0.1}, {"beta": 0.5, "gamma": 0.2, "vacc": 0.6, "I0_pct": 0.5}],
    "beer": [{"d1": 8, "alpha": 0.2, "beta": 1.0, "theta": 0.25, "info": 0}, {"d1": 12, "alpha": 0.3, "beta": 0.3, "theta": 0.5, "info": 1}],
    "world": [{"t_policy": 20}, {"eff_g": 0.01, "eff_start": 10, "eff_cap": 3}],
    "economy": [{"policy": 1}, {"policy": 2}, {"policy": 3}, {"policy": 4}, {"policy": 3, "t_policy": 70}],
    "bank": [{"rumor": 0.40}, {"insured": 0.5}, {"liq": 0.4}],
    "ai_labor": [{"tau_tr": 12}, {"bet": 6}, {"omega": 1}],
    "shower": [{"delay_s": 0}, {"delay_s": 12, "gain": 0.4}],
    "delay_order": [{"n": 1}, {"n": 12, "tau": 20}],
    "dde": [{"tau": 6}, {"tau": 13, "phi": 0.5}],
    "firm": [{"policy": 1}, {"policy": 1, "start_week": 30}],
}
