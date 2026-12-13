// Projected Gauss-Seidel constraint solver: the hot loop of physics.js, compiled to WebAssembly.
// Build: npm run build:solver  (needs emcc). physics.js fills these flat arrays once per physics step.
//
// Per equation j: Jacobian J[12] = (linear A, angular A, linear B, angular B), MJ[12] = the same pre-multiplied by
// each body's inverse mass / inverse world inertia, right-hand side B, 1/(J M⁻¹ Jᵀ + eps), SPOOK regularisation eps,
// impulse limits lo/hi, and how the limits are found:
//   kind 0: fixed lo/hi
//   kind 1: Coulomb friction of one contact: |λ| ≤ mu · max(0, λ[ci])
//   kind 2: foot anchor: |λ| ≤ mu · Σ max(0, λ[cis…]), and its pair (pi) is projected onto the round friction cone.

#define MAXE 16384
#define MAXB 2048
#define MAXC 65536

static double J[MAXE * 12], MJ[MAXE * 12], Bv[MAXE], invC[MAXE], eps[MAXE], lo[MAXE], hi[MAXE], mu[MAXE], lam[MAXE];
static int ia[MAXE], ib[MAXE], kind[MAXE], ci[MAXE], pi[MAXE], cOff[MAXE], cCnt[MAXE], cis[MAXC], ord[2 * MAXE], inner[MAXE];
static double vl[MAXB * 6]; // per body: Δv (3) then Δω (3)

#define EXPORT __attribute__((used, visibility("default")))
EXPORT double *pJ(void) { return J; }
EXPORT double *pMJ(void) { return MJ; }
EXPORT double *pB(void) { return Bv; }
EXPORT double *pInvC(void) { return invC; }
EXPORT double *pEps(void) { return eps; }
EXPORT double *pLo(void) { return lo; }
EXPORT double *pHi(void) { return hi; }
EXPORT double *pMu(void) { return mu; }
EXPORT double *pLam(void) { return lam; }
EXPORT int *pIa(void) { return ia; }
EXPORT int *pIb(void) { return ib; }
EXPORT int *pKind(void) { return kind; }
EXPORT int *pCi(void) { return ci; }
EXPORT int *pPi(void) { return pi; }
EXPORT int *pCOff(void) { return cOff; }
EXPORT int *pCCnt(void) { return cCnt; }
EXPORT int *pCis(void) { return cis; }
EXPORT int *pOrd(void) { return ord; }
EXPORT double *pVl(void) { return vl; }
EXPORT int *pInner(void) { return inner; }
EXPORT int maxE(void) { return MAXE; }
EXPORT int maxB(void) { return MAXB; }
EXPORT int maxC(void) { return MAXC; }

static inline double pos(double x) { return x > 0 ? x : 0; }

static inline void addTo(int j, double d) {
  double *a = vl + ia[j] * 6, *b = vl + ib[j] * 6;
  const double *m = MJ + j * 12;
  for (int k = 0; k < 6; k++) { a[k] += d * m[k]; b[k] += d * m[6 + k]; }
}

// One projected Gauss-Seidel update of equation j; returns |Δλ|.
static double update(int j) {
  double lim = 0;
  if (kind[j] == 1) { lim = mu[j] * pos(lam[ci[j]]); lo[j] = -lim; hi[j] = lim; }
  else if (kind[j] == 2) { for (int c = 0; c < cCnt[j]; c++) lim += pos(lam[cis[cOff[j] + c]]); lim *= mu[j]; lo[j] = -lim; hi[j] = lim; }
  const double *g = J + j * 12, *a = vl + ia[j] * 6, *b = vl + ib[j] * 6;
  double gw = 0;
  for (int k = 0; k < 6; k++) gw += g[k] * a[k] + g[6 + k] * b[k];
  double dl = invC[j] * (Bv[j] - gw - eps[j] * lam[j]);
  if (lam[j] + dl < lo[j]) dl = lo[j] - lam[j];
  else if (lam[j] + dl > hi[j]) dl = hi[j] - lam[j];
  lam[j] += dl;
  addTo(j, dl);
  if (kind[j] == 2 && pi[j] >= 0) { // round friction cone: scale the pair back onto |F| = μN
    const int k = pi[j];
    const double mag2 = lam[j] * lam[j] + lam[k] * lam[k];
    if (mag2 > lim * lim && mag2 > 0) {
      const double s = lim / __builtin_sqrt(mag2), d1 = lam[k] * (s - 1), d2 = lam[j] * (s - 1);
      lam[k] += d1; addTo(k, d1); lam[j] += d2; addTo(j, d2);
    }
  }
  return dl < 0 ? -dl : dl;
}

// n equations, nb bodies; sweep order ord[0..n) on even iterations, ord[n..2n) on odd ones. After each sweep, the ni
// equations listed in inner[] (a stiff, light sub-structure such as a tray's panels) get reps extra back-and-forth passes.
// Returns iterations used.
EXPORT int solve(int n, int nb, int iters, double tol2, int ni, int reps) {
  for (int k = 0; k < nb * 6; k++) vl[k] = 0;
  for (int j = 0; j < n; j++) lam[j] = 0;
  int it = 0;
  for (; it < iters; it++) {
    double tot = 0;
    const int *o = ord + (it & 1) * n;
    for (int q = 0; q < n; q++) tot += update(o[q]);
    for (int r = 0; r < reps; r++) {
      if (r & 1) for (int q = ni - 1; q >= 0; q--) update(inner[q]);
      else for (int q = 0; q < ni; q++) update(inner[q]);
    }
    if (tot * tot < tol2) { it++; break; }
  }
  return it;
}
