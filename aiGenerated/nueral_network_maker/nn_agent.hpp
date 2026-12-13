// Dependency-free DQN for driving arbitrary C++ games through registered lambdas.
#pragma once
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <functional>
#include <istream>
#include <random>
#include <stdexcept>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

namespace nn {

using Vec = std::vector<float>;

class Agent;

// Feed-forward net of dense and k x k convolution layers (convs run over an H x W grid, zero padded).
// ReLU between layers, linear output. Internally a minibatch goes through each layer at once:
// convolutions become one matrix multiply over every pixel of every sample (im2col).
class Net {
public:
    struct Layer {
        bool conv = false;
        int cin = 0, cout = 0, k = 1;
        Vec W, b, gW, gb, mW, vW, mb, vb;
    };

    Net() = default;
    // Dense net with layer sizes {in, hidden..., out}.
    Net(const std::vector<int>& sizes, unsigned seed = 1, float lr = 1e-3f) : lr(lr) {
        for (size_t i = 0; i + 1 < sizes.size(); i++) add(false, sizes[i], sizes[i + 1]);
        init(seed);
    }
    Net(int h, int w, float lr = 1e-3f) : H(h), Wd(w), lr(lr) {}
    void add(bool conv, int cin, int cout, int k = 1) {
        Layer l;
        l.conv = conv; l.cin = cin; l.cout = cout; l.k = conv ? k : 1;
        L.push_back(std::move(l));
    }
    void init(unsigned seed) {
        std::mt19937 rng(seed);
        alloc();
        for (auto& l : L) {
            std::normal_distribution<float> n(0.f, std::sqrt(2.f / (l.cin * l.k * l.k))); // He init
            for (auto& w : l.W) w = n(rng);
        }
    }

    Vec forward(const Vec& x) const { return forward(x.data(), 1); }

    // One Adam step on a minibatch. Only output A[i] of sample i is trained toward T[i]
    // (Huber loss: gradient clipped to [-1,1]). Returns mean |error|.
    float train(const std::vector<Vec>& X, const std::vector<int>& A, const Vec& T) {
        for (auto& l : L) {
            std::fill(l.gW.begin(), l.gW.end(), 0.f);
            std::fill(l.gb.begin(), l.gb.end(), 0.f);
        }
        int n = (int)X.size(), nIn = (int)inSize(), nOut = (int)outSize();
        s.x.resize((size_t)n * nIn);
        for (int i = 0; i < n; i++) std::copy(X[i].begin(), X[i].end(), s.x.begin() + (size_t)i * nIn);
        fwd(s.x.data(), n);
        float err = 0;
        delta.assign((size_t)n * nOut, 0.f);
        for (int i = 0; i < n; i++) {
            float e = s.act.back()[(size_t)i * nOut + A[i]] - T[i];
            err += std::fabs(e);
            delta[(size_t)i * nOut + A[i]] = std::max(-1.f, std::min(1.f, e));
        }
        for (int li = (int)L.size() - 1; li >= 0; li--) {
            Layer& l = L[li];
            const Vec& a = s.act[li];
            if (l.conv != cm(li + 1)) relayout(delta, n, li + 1, l.conv);
            if (li) prev.assign(a.size(), 0.f);  // no gradient needed w.r.t. the input
            if (l.conv) convBack(l, s.cols[li], s.masks[li], n, li ? &prev : nullptr);
            else for (int i = 0; i < n; i++) denseBack(l, &a[(size_t)i * l.cin], &delta[(size_t)i * l.cout], li ? &prev[(size_t)i * l.cin] : nullptr);
            if (li) {
                for (size_t k = 0; k < a.size(); k++) prev[k] *= a[k] > 0 ? 1.f : 0.f; // ReLU'
                delta.swap(prev);
            }
        }
        adam(1.f / n);
        return err / n;
    }
    void copyFrom(const Net& o) { *this = o; }
    bool empty() const { return L.empty(); }
    size_t inSize() const { return L.empty() ? 0 : size(L.front(), true); }
    size_t outSize() const { return L.empty() ? 0 : size(L.back(), false); }

    void save(const std::string& path) const {
        std::ofstream f(path);
        save(f);
    }
    void save(std::ostream& f) const {
        f.precision(9);
        f << "net " << H << ' ' << Wd << ' ' << L.size() << '\n';
        for (auto& l : L) f << l.conv << ' ' << l.cin << ' ' << l.cout << ' ' << l.k << '\n';
        for (auto& l : L) {
            for (float w : l.W) f << w << ' ';
            for (float v : l.b) f << v << ' ';
            f << '\n';
        }
    }
    bool load(const std::string& path) {
        std::ifstream f(path);
        return load(f);
    }
    bool load(std::istream& f) {
        std::string tag;
        size_t n;
        if (!(f >> tag >> H >> Wd >> n) || tag != "net") return false;
        L.assign(n, {});
        for (auto& l : L) f >> l.conv >> l.cin >> l.cout >> l.k;
        if (!f) return false;
        alloc();
        for (auto& l : L) {
            for (auto& w : l.W) f >> w;
            for (auto& v : l.b) f >> v;
        }
        return (bool)f;
    }

private:
    friend class Agent;
    int H = 1, Wd = 1;
    std::vector<Layer> L;
    float lr = 1e-3f;
    int t = 0;
    // Scratch reused across calls (no per-call allocation). act[li] is layer li's input for the whole
    // batch, act.back() the output. Conv layer li's im2col matrix cols[li] and its per-tap
    // "neighbour is on the grid" 0/1 masks[li] are kept for the backward pass.
    struct Scratch { Vec x, tmp, dT, dTT, colJ, dcol, WT, dnA, dnO; std::vector<Vec> act, cols, masks; std::vector<int> J; };
    mutable Scratch s;
    Vec delta, prev;

    size_t size(const Layer& l, bool in) const { return (size_t)(in ? l.cin : l.cout) * (l.conv ? H * Wd : 1); }

    void alloc() {
        for (auto& l : L) {
            size_t nw = (size_t)l.cin * l.cout * l.k * l.k;
            for (auto* v : {&l.W, &l.gW, &l.mW, &l.vW}) v->assign(nw, 0.f);
            for (auto* v : {&l.b, &l.gb, &l.mb, &l.vb}) v->assign(l.cout, 0.f);
        }
        t = 0;
    }

    // Outputs of n samples stored back to back in x; returns them back to back.
    const Vec& forward(const float* x, int n) const {
        fwd(x, n);
        return s.act.back();
    }

    // Conv layers keep activations channel-major ([channel][sample][pixel]) so one im2col row covers
    // the whole batch and the matrix multiply writes the next layer's input directly. Dense layers
    // and the net's input/output use [sample][feature]. cm(li): is act[li] channel-major?
    bool cm(size_t li) const { return li < L.size() && L[li].conv; }
    // Switches v, the batch at act[li], to channel-major (toCM) or back. One side of li is a conv layer.
    void relayout(Vec& v, int n, size_t li, bool toCM) const {
        int HW = H * Wd, C = cm(li) ? L[li].cin : L[li - 1].cout, a = toCM ? n : C, b = toCM ? C : n;
        s.tmp.resize(v.size());
        for (int i = 0; i < a; i++)
            for (int j = 0; j < b; j++) std::copy_n(&v[((size_t)i * b + j) * HW], HW, &s.tmp[((size_t)j * a + i) * HW]);
        v.swap(s.tmp);
    }
    // Is the neighbour (dy, dx) of pixel j (any sample) inside the grid?
    bool inside(int j, int dy, int dx) const {
        int p = j % (H * Wd), y = p / Wd + dy, x = p % Wd + dx;
        return y >= 0 && y < H && x >= 0 && x < Wd;
    }
    // C[M x N] (+)= A[M x K] * B[K x N], all row-major. 4x16 tiles keep the accumulators in
    // registers so clang vectorizes the inner loop; columns run outermost so each B panel stays in L1.
    static void gemm(int M, int N, int K, const float* A, const float* B, float* C, bool add) {
        constexpr int TR = 4, TC = 16;
        for (int j = 0; j < N; j += TC)
            for (int i = 0; i < M; i += TR) {
                int r = std::min(TR, M - i), c = std::min(TC, N - j);
                float acc[TR][TC] = {};
                if (r == TR && c == TC)
                    for (int k = 0; k < K; k++) {
                        const float* b = B + (size_t)k * N + j;
                        for (int ii = 0; ii < TR; ii++) {
                            float a = A[(size_t)(i + ii) * K + k];
                            for (int jj = 0; jj < TC; jj++) acc[ii][jj] += a * b[jj];
                        }
                    }
                else
                    for (int k = 0; k < K; k++) {
                        const float* b = B + (size_t)k * N + j;
                        for (int ii = 0; ii < r; ii++) {
                            float a = A[(size_t)(i + ii) * K + k];
                            for (int jj = 0; jj < c; jj++) acc[ii][jj] += a * b[jj];
                        }
                    }
                for (int ii = 0; ii < r; ii++) {
                    float* o = C + (size_t)(i + ii) * N + j;
                    for (int jj = 0; jj < c; jj++) o[jj] = (add ? o[jj] : 0.f) + acc[ii][jj];
                }
            }
    }

    // Calls f(row of the im2col matrix, ci, dy, dx) for each kernel tap; row order matches W's layout.
    template <class F>
    static void taps(const Layer& l, F f) {
        int p = l.k / 2;
        for (int ci = 0; ci < l.cin; ci++)
            for (int ky = 0; ky < l.k; ky++)
                for (int kx = 0; kx < l.k; kx++) f((ci * l.k + ky) * l.k + kx, ci, ky - p, kx - p);
    }

    void fwd(const float* x, int n) const {
        s.act.resize(L.size() + 1);
        s.cols.resize(L.size());
        s.masks.resize(L.size());
        s.act[0].assign(x, x + (size_t)n * inSize());
        if (cm(0)) relayout(s.act[0], n, 0, true);
        for (size_t li = 0; li < L.size(); li++) {
            const Layer& l = L[li];
            const float* in = s.act[li].data();
            Vec& o = s.act[li + 1];
            o.resize((size_t)n * size(l, false));
            if (l.conv) {
                int HW = H * Wd, P = n * HW, K = l.cin * l.k * l.k, p = l.k / 2;
                auto& mask = s.masks[li];
                mask.resize((size_t)l.k * l.k * P);
                for (int ty = 0; ty < l.k; ty++)
                    for (int tx = 0; tx < l.k; tx++) {
                        float* mt = &mask[(size_t)(ty * l.k + tx) * P];
                        for (int j = 0; j < P; j++) mt[j] = j < HW ? inside(j, ty - p, tx - p) : mt[j - HW];
                    }
                Vec& col = s.cols[li];
                col.resize((size_t)K * P);
                taps(l, [&](int row, int ci, int dy, int dx) {
                    float* r = &col[(size_t)row * P];
                    const float* src = in + (size_t)ci * P;
                    const float* m = &mask[(size_t)((dy + p) * l.k + dx + p) * P];
                    // Outside [lo, hi) the neighbour is off the grid anyway; inside, src[j + off] stays in channel ci.
                    int off = dy * Wd + dx, lo = std::max(0, -off), hi = std::min(P, P - off);
                    std::fill(r, r + lo, 0.f);
                    std::fill(r + hi, r + P, 0.f);
                    for (int j = lo; j < hi; j++) r[j] = m[j] * src[j + off];  // 0/1 mask: a select here doesn't vectorize
                });
                gemm(l.cout, P, K, l.W.data(), col.data(), o.data(), false);
                for (int co = 0; co < l.cout; co++)
                    for (int j = 0; j < P; j++) o[(size_t)co * P + j] += l.b[co];
            } else if (n >= 8) {
                // Batch: O^T = W * A^T through gemm, so W streams through cache once instead of once per sample.
                s.dnA.resize((size_t)l.cin * n);
                for (int sm = 0; sm < n; sm++)
                    for (int j = 0; j < l.cin; j++) s.dnA[(size_t)j * n + sm] = in[(size_t)sm * l.cin + j];
                s.dnO.resize((size_t)l.cout * n);
                gemm(l.cout, n, l.cin, l.W.data(), s.dnA.data(), s.dnO.data(), false);
                for (int sm = 0; sm < n; sm++)
                    for (int k = 0; k < l.cout; k++) o[(size_t)sm * l.cout + k] = l.b[k] + s.dnO[(size_t)k * n + sm];
            } else {
                for (int sm = 0; sm < n; sm++)
                    for (int k = 0; k < l.cout; k++) {
                        float acc = l.b[k];
                        const float* w = &l.W[(size_t)k * l.cin];
                        const float* a = in + (size_t)sm * l.cin;
                        for (int j = 0; j < l.cin; j++) acc += w[j] * a[j];
                        o[(size_t)sm * l.cout + k] = acc;
                    }
            }
            if (li + 1 < L.size()) for (auto& v : o) v = std::max(v, 0.f); // ReLU hidden, linear output
            if (l.conv != cm(li + 1)) relayout(o, n, li + 1, !l.conv);
        }
    }
    static void denseBack(Layer& l, const float* a, const float* d, float* prev) {
        for (int o = 0; o < l.cout; o++) {
            float dv = d[o];
            if (dv == 0.f) continue;
            l.gb[o] += dv;
            float* g = &l.gW[(size_t)o * l.cin];
            const float* w = &l.W[(size_t)o * l.cin];
            for (int k = 0; k < l.cin; k++) g[k] += dv * a[k];
            if (prev) for (int k = 0; k < l.cin; k++) prev[k] += dv * w[k];
        }
    }
    // Backward of a conv layer for the whole batch: delta ([cout][pixels]) in, *prev out if given.
    // Only pixels with a nonzero delta in some channel take part: with one trained output per
    // sample the deltas are sparse (one pixel per sample at the last layer), which saves most of the work.
    void convBack(Layer& l, const Vec& col, const Vec& mask, int n, Vec* prev) {
        int P = n * H * Wd, K = l.cin * l.k * l.k;
        s.tmp.assign(P, 0.f);
        for (int co = 0; co < l.cout; co++)
            for (int j = 0; j < P; j++) s.tmp[j] += std::fabs(delta[(size_t)co * P + j]);
        auto& J = s.J;
        J.clear();
        for (int j = 0; j < P; j++) if (s.tmp[j] != 0.f) J.push_back(j);
        int m = (int)J.size(), mp = (m + 15) / 16 * 16;  // dT padded with zero columns: no edge tiles below
        if (!m) return;
        s.dT.assign((size_t)l.cout * mp, 0.f);
        s.dTT.resize((size_t)m * l.cout);
        for (int co = 0; co < l.cout; co++) {
            float sb = 0;
            for (int j = 0; j < m; j++) sb += s.dT[(size_t)co * mp + j] = s.dTT[(size_t)j * l.cout + co] = delta[(size_t)co * P + J[j]];
            l.gb[co] += sb;
        }
        s.colJ.resize((size_t)K * m);
        for (int kk = 0; kk < K; kk++)
            for (int j = 0; j < m; j++) s.colJ[(size_t)kk * m + j] = col[(size_t)kk * P + J[j]];
        // gW += dT * colJ^T, computed transposed so both multiplies are plain row-major ones
        s.WT.resize((size_t)K * l.cout);
        gemm(K, l.cout, m, s.colJ.data(), s.dTT.data(), s.WT.data(), false);
        for (int co = 0; co < l.cout; co++)
            for (int kk = 0; kk < K; kk++) l.gW[(size_t)co * K + kk] += s.WT[(size_t)kk * l.cout + co];
        if (!prev) return;
        for (int co = 0; co < l.cout; co++)
            for (int kk = 0; kk < K; kk++) s.WT[(size_t)kk * l.cout + co] = l.W[(size_t)co * K + kk];
        s.dcol.resize((size_t)K * mp);
        gemm(K, mp, l.cout, s.WT.data(), s.dT.data(), s.dcol.data(), false);
        taps(l, [&](int row, int ci, int dy, int dx) {
            const float* r = &s.dcol[(size_t)row * mp];
            const float* mt = &mask[(size_t)((dy + l.k / 2) * l.k + dx + l.k / 2) * P];
            float* pc = prev->data() + (size_t)ci * P;
            int off = dy * Wd + dx;
            for (int j = 0; j < m; j++) if (mt[J[j]] != 0.f) pc[J[j] + off] += r[j];
        });
    }
    static void adamUpdate(Vec& p, const Vec& g, Vec& m, Vec& v, float scale, float lr, float c1, float c2) {
        for (size_t i = 0; i < p.size(); i++) {
            float gi = g[i] * scale;
            m[i] = 0.9f * m[i] + 0.1f * gi;
            v[i] = 0.999f * v[i] + 0.001f * gi * gi;
            p[i] -= lr * (m[i] / c1) / (std::sqrt(v[i] / c2) + 1e-8f);
        }
    }
    void adam(float scale) {
        t++;
        float c1 = 1 - std::pow(0.9f, t), c2 = 1 - std::pow(0.999f, t);
        for (auto& l : L) {
            adamUpdate(l.W, l.gW, l.mW, l.vW, scale, lr, c1, c2);
            adamUpdate(l.b, l.gb, l.mb, l.vb, scale, lr, c1, c2);
        }
    }
};
using MLP = Net;

// Flattens a 1D or 2D container of numbers into floats.
template <class C>
Vec flatten(const C& c) {
    Vec out;
    for (const auto& x : c) {
        if constexpr (std::is_convertible_v<decltype(x), float>) out.push_back((float)x);  // also vector<bool>'s proxy refs
        else for (const auto& y : x) out.push_back((float)y);
    }
    return out;
}

// Learned input encoding, fitted on states seen while probing the game with random play.
// Every raw value is kept (scaled to about [-1,1]); a feature that only takes a few distinct
// values (cells, flags, positions) also gets one-hot inputs, so "-1 = hidden" and "0" stop
// looking almost the same. The network still isn't told what any value means.
// With a grid, the first gridN features share one encoding and become channel planes; every
// other encoded feature becomes a constant plane, so the convolutions see it everywhere.
struct Encoder {
    static constexpr size_t MAX_CATS = 32;
    struct Feat { float scale = 1; Vec cats; };
    int gridN = 0;
    Feat grid;
    std::vector<Feat> feats;  // features after the grid

    static Feat fitOne(const std::vector<Vec>& xs, size_t from, size_t to) {
        Feat f;
        float m = 0;
        Vec vals;
        for (auto& x : xs)
            for (size_t j = from; j < to; j++) {
                m = std::max(m, std::fabs(x[j]));
                if (vals.size() <= MAX_CATS && std::find(vals.begin(), vals.end(), x[j]) == vals.end()) vals.push_back(x[j]);
            }
        if (m > 1) f.scale = 1 / m;
        if (vals.size() > 1 && vals.size() <= MAX_CATS) {
            std::sort(vals.begin(), vals.end());
            f.cats = vals;
        }
        return f;
    }
    static void encode(const Feat& f, float x, Vec& o) {
        o.push_back(x * f.scale);
        for (float c : f.cats) o.push_back(x == c ? 1.f : 0.f);
    }
    void fit(const std::vector<Vec>& xs, int gridCells) {
        gridN = gridCells;
        if (gridN) grid = fitOne(xs, 0, gridN);
        feats.clear();
        for (size_t j = gridN; j < xs[0].size(); j++) feats.push_back(fitOne(xs, j, j + 1));
    }
    int extraSize() const {
        int n = 0;
        for (auto& f : feats) n += 1 + (int)f.cats.size();
        return n;
    }
    int channels() const { return 1 + (int)grid.cats.size() + extraSize(); }
    int size() const { return gridN ? channels() * gridN : extraSize(); }

    Vec operator()(const Vec& x) const {
        Vec e;
        e.reserve(extraSize());
        for (size_t j = 0; j < feats.size(); j++) encode(feats[j], x[gridN + j], e);
        if (!gridN) return e;
        Vec o((size_t)channels() * gridN);
        for (int i = 0; i < gridN; i++) {
            o[i] = x[i] * grid.scale;
            for (size_t c = 0; c < grid.cats.size(); c++) o[(c + 1) * gridN + i] = x[i] == grid.cats[c] ? 1.f : 0.f;
        }
        size_t base = (1 + grid.cats.size()) * gridN;
        for (size_t c = 0; c < e.size(); c++) std::fill_n(o.begin() + base + c * gridN, gridN, e[c]);
        return o;
    }
    void save(std::ostream& f) const {
        f.precision(9);
        f << gridN << ' ' << feats.size() << '\n';
        auto one = [&](const Feat& ft) {
            f << ft.scale << ' ' << ft.cats.size();
            for (float c : ft.cats) f << ' ' << c;
            f << '\n';
        };
        one(grid);
        for (auto& ft : feats) one(ft);
    }
    bool load(std::istream& f) {
        size_t n;
        if (!(f >> gridN >> n)) return false;
        feats.assign(n, {});
        auto one = [&](Feat& ft) {
            size_t k;
            f >> ft.scale >> k;
            ft.cats.assign(k, 0.f);
            for (auto& c : ft.cats) f >> c;
        };
        one(grid);
        for (auto& ft : feats) one(ft);
        return (bool)f;
    }
};

class Agent {
public:
    explicit Agent(std::vector<int> hidden = {64, 64}) : hidden(std::move(hidden)) {}

    std::vector<int> hidden;  // dense hidden layer sizes; set in nn_setup before training to change them

    void sensor(std::function<Vec()> f) { sensors.push_back(std::move(f)); }
    // A board-shaped sensor (width*height values, row by row). Gives the network convolution
    // layers that learn local patterns once and reuse them on every cell. If the game has exactly
    // one action per cell (registered in the same row-by-row order), each cell's action is scored
    // straight from that cell's neighbourhood.
    void grid(int width, int height, std::function<Vec()> f) { gridW = width; gridH = height; gridFn = std::move(f); }
    void action(const std::string&, std::function<int()> f) { actions.push_back(std::move(f)); }
    void tick(std::function<int()> f) { tickFn = std::move(f); }
    void score(std::function<float()> f) { scoreFn = std::move(f); }
    // Optional: what the network is rewarded for, when it should differ from the reported score
    // (e.g. progress toward a goal). Without it the reward is the score's change.
    void reward(std::function<float()> f) { rewardFn = std::move(f); }
    void over(std::function<bool()> f) { overFn = std::move(f); }
    void reset(std::function<void()> f) { resetFn = std::move(f); }
    void show(std::function<void()> f) { showFn = std::move(f); }

    int maxSteps = 1000;
    // How much the network values later rewards (0..1). Raise toward 0.99 for games where a good
    // move pays off many steps later (survival, building toward a goal).
    float gamma = 0.95f;
    float lastFailures = 0;  // failures in the most recent run

    // Every CHECK training games, play TEST games with no random moves to see if it's really improving.
    // The best network seen is the one kept, and training stops early once it stalls.
    static constexpr int CHECK = 500, TEST = 500, EXPLORE = 3000;  // 100 test games left a +-5% luck margin, enough to keep a worse network as "best"
    // checks in a row without a new best before stopping early (0 = never stop). Generous on purpose:
    // test scores are noisy, so the "best" so far is partly luck and slow learners need room to beat it.
    int patience = 20;

    float train(int episodes) {
        if (nIn == 0) build();
        auto test = [&] {
            float e = eps, sum = 0;
            eps = 0;
            for (int i = 0; i < TEST; i++) sum += run(false, false);
            eps = e;
            return sum / TEST;
        };
        // Random moves fade out over the first EXPLORE games (or 70% of a shorter run). Tying this to the
        // requested count made a 300,000-game run spend its first 200,000 games mostly moving at random.
        float fade = std::max(1.f, std::min(0.7f * episodes, (float)EXPLORE));
        float best = test(), recent = 0;
        int bestAt = 0, stale = 0, n = 0;
        Net bestQ = q;
        std::printf("game %6d  test avg %9.2f  (before training)\n", 0, best);
        for (int ep = 0; ep < episodes; ep++) {
            eps = std::max(0.01f, eps0 - (eps0 - 0.01f) * ep / fade);
            recent += run(true, false);
            n++;
            if ((ep + 1) % CHECK == 0 || ep + 1 == episodes) {
                float t = test();
                bool better = t > best;
                // A tie keeps the newer (more trained) network, but still counts toward stopping, so a
                // game that's already perfect stops early instead of training forever.
                if (t >= best) { best = t; bestQ = q; bestAt = ep + 1; }
                stale = better ? 0 : stale + 1;
                std::printf("game %6d  test avg %9.2f  training avg %9.2f  exploring %2.0f%%  %s\n", ep + 1, t, recent / n,
                            eps * 100, better ? "new best" : ("no gain (" + std::to_string(stale) + ")").c_str());
                std::fflush(stdout);
                recent = 0;
                n = 0;
                if (patience && stale >= patience) {
                    std::printf("no improvement in the last %d games: stopping early\n", stale * CHECK);
                    break;
                }
            }
        }
        q = bestQ;  // a late dip doesn't throw away the best network
        target.copyFrom(q);
        std::printf("keeping the best network: test avg %.2f (from game %d)\n", best, bestAt);
        eps0 = 0.3f;  // a later train() continues gently, same as after load()
        return best;
    }

    // Greedy, no learning. watch: draw the game with show() after reset and every step.
    float play(bool watch = false) {
        eps = 0;
        return run(false, watch && showFn);
    }

    void save(const std::string& path) const {
        std::ofstream f(path);
        f << "nn-agent-4\n" << rewardScale << '\n';
        enc.save(f);
        q.save(f);
    }
    bool load(const std::string& path) {
        std::ifstream f(path);
        return load(f);
    }
    bool load(std::istream& f) {
        std::string tag;
        if (!(f >> tag) || tag != "nn-agent-4" || !(f >> rewardScale)) return false;  // older formats: retrain
        if (!enc.load(f) || !q.load(f)) return false;
        target.copyFrom(q);
        eps0 = 0.3f;  // trained net: resume with light exploration instead of restarting at 1.0
        return true;
    }

private:
    std::vector<std::function<Vec()>> sensors;
    std::function<Vec()> gridFn;
    int gridW = 0, gridH = 0;
    std::vector<std::function<int()>> actions;
    std::function<int()> tickFn;
    std::function<float()> scoreFn, rewardFn;
    std::function<bool()> overFn;
    std::function<void()> resetFn, showFn;

    Net q, target;
    Encoder enc;
    float rewardScale = 1;  // set by probe(), saved with the weights
    std::mt19937 rng{42};
    float eps = 1.f, eps0 = 1.f;
    int nIn = 0, nRaw = 0, steps = 0;
    // Ring replay buffer of raw sensor values (encoded when sampled: one-hot encoding is several
    // times larger, and two copies per move x 50,000 moves added up to hundreds of MB).
    static constexpr size_t CAP = 50000;
    static constexpr int BATCH = 32, WARMUP = 500, SYNC = 500, CHANNELS = 32, CONVS = 3;
    Vec S, S2, R;
    std::vector<int> A;
    std::vector<char> D;
    size_t head = 0, size = 0;

    Vec raw() const {
        Vec s;
        if (gridFn) {
            s = gridFn();
            if ((int)s.size() != gridW * gridH) throw std::runtime_error("nn::Agent: grid sensor size isn't width*height");
        }
        for (auto& f : sensors) { Vec v = f(); s.insert(s.end(), v.begin(), v.end()); }
        return s;
    }
    static uint64_t hash(const Vec& v, float extra) {  // FNV-1a over the raw bytes
        uint64_t h = 1469598103934665603ull;
        auto mix = [&](const void* p, size_t n) {
            for (size_t i = 0; i < n; i++) h = (h ^ ((const unsigned char*)p)[i]) * 1099511628211ull;
        };
        mix(v.data(), v.size() * sizeof(float));
        mix(&extra, sizeof extra);
        return h;
    }
    float rewardNow() const { return rewardFn ? rewardFn() : scoreFn ? scoreFn() : 0.f; }
    static int argmax(const Vec& v) { return int(std::max_element(v.begin(), v.end()) - v.begin()); }

    // Random play to see what values the sensors produce, then fit the encoder.
    void probe() {
        std::vector<Vec> seen;
        double sum = 0;
        int n = 0;
        for (int ep = 0; ep < 500 && seen.size() < 20000; ep++) {
            resetFn();
            seen.push_back(raw());
            float prev = rewardNow();
            for (int i = 0; i < maxSteps && !overFn() && seen.size() < 20000; i++) {
                actions[rng() % actions.size()]();
                if (tickFn) tickFn();
                seen.push_back(raw());
                float rw = rewardNow();
                if (rw != prev) { sum += std::fabs(rw - prev); n++; }
                prev = rw;
            }
        }
        enc.fit(seen, gridFn ? gridW * gridH : 0);
        // The loss clips errors at 1, so big rewards (2048's merges are worth hundreds) would blur
        // which move is better. Shrink rewards so a typical one is about 1; small ones stay as they are.
        if (n && sum / n > 1) rewardScale = float(n / sum);
    }

    void build() {
        if (q.empty()) {
            probe();
            if (gridFn) {
                int cells = gridW * gridH, nA = (int)actions.size();
                q = Net(gridH, gridW);
                q.add(true, enc.channels(), CHANNELS, 3);
                for (int i = 1; i < CONVS; i++) q.add(true, CHANNELS, CHANNELS, 3);
                if (nA == cells) q.add(true, CHANNELS, 1, 1);  // one score per cell
                else {
                    q.add(false, CHANNELS * cells, 64);
                    q.add(false, 64, nA);
                }
                q.init(1);
            } else {
                std::vector<int> sz{enc.size()};
                sz.insert(sz.end(), hidden.begin(), hidden.end());
                sz.push_back((int)actions.size());
                q = Net(sz, 1);
            }
            target.copyFrom(q);
        }
        nIn = enc.size();
        nRaw = (int)raw().size();
        // loaded weights must match this game's sensors/actions or forward() reads out of bounds
        if (q.inSize() != (size_t)nIn || q.outSize() != actions.size() || enc.gridN != (gridFn ? gridW * gridH : 0) ||
            enc.gridN + enc.feats.size() != (size_t)nRaw)
            throw std::runtime_error("nn::Agent: loaded weights don't match sensor/action count");
    }

    void store(const Vec& s, int a, float r, const Vec& s2, bool d) {
        if (S.empty()) { S.resize(CAP * nRaw); S2.resize(CAP * nRaw); R.resize(CAP); A.resize(CAP); D.resize(CAP); }
        std::copy(s.begin(), s.end(), S.begin() + head * nRaw);
        std::copy(s2.begin(), s2.end(), S2.begin() + head * nRaw);
        R[head] = r; A[head] = a; D[head] = d;
        head = (head + 1) % CAP;
        size = std::min(size + 1, CAP);
    }

    // Minibatch scratch, reused every step.
    std::vector<Vec> bX = std::vector<Vec>(BATCH);
    std::vector<int> bA = std::vector<int>(BATCH), bK;
    Vec bT = Vec(BATCH), bN;

    void learn() {
        bK.clear();
        bN.clear();
        for (int i = 0; i < BATCH; i++) {
            size_t k = rng() % size;
            bX[i] = enc(Vec(S.begin() + k * nRaw, S.begin() + (k + 1) * nRaw));
            bA[i] = A[k];
            bT[i] = R[k];
            if (!D[k]) {
                bK.push_back(i);
                Vec e = enc(Vec(S2.begin() + k * nRaw, S2.begin() + (k + 1) * nRaw));
                bN.insert(bN.end(), e.begin(), e.end());
            }
        }
        if (int n = (int)bK.size()) {
            // Double DQN: online net picks the next action, target net scores it (curbs overestimation)
            size_t nA = actions.size();
            const Vec* tp;
            auto scoreNext = [&] { tp = &target.forward(bN.data(), n); };
            std::thread th;  // the two nets are independent: run them at once if a thread pays off (conv nets)
            if (gridFn) th = std::thread(scoreNext); else scoreNext();
            const Vec& qn = q.forward(bN.data(), n);
            if (th.joinable()) th.join();
            const Vec& tn = *tp;
            for (int j = 0; j < n; j++) {
                const float* row = &qn[j * nA];
                bT[bK[j]] += gamma * tn[j * nA + (std::max_element(row, row + nA) - row)];
            }
        }
        q.train(bX, bA, bT);
    }

    float run(bool learning, bool watch) {
        auto draw = [&] { showFn(); std::fflush(stdout); std::this_thread::sleep_for(std::chrono::milliseconds(120)); };
        if (nIn == 0) build();
        resetFn();
        Vec s = raw();
        float& failures = lastFailures;
        failures = 0;
        if (watch) draw();
        float prevScore = scoreFn ? scoreFn() : 0;
        float prevReward = rewardNow();
        // A failed action that left the state unchanged would fail again: block it until the state changes.
        std::vector<char> blocked(actions.size(), 0);
        int nBlocked = 0;
        // Greedy play is deterministic, so one small misjudgement can become an endless loop
        // (step left, step right, ...). The same state at the same score a third time gets a random move instead.
        std::unordered_map<uint64_t, int> seen;
        for (int i = 0; i < maxSteps && !overFn(); i++) {
            int a;
            // keyed on state + score: a view that comes back while the score climbs (every pipe, every catch) is progress
            bool looping = ++seen[hash(s, prevScore)] > 2;
            if (looping || std::uniform_real_distribution<float>(0, 1)(rng) < eps) {
                do a = (int)(rng() % actions.size()); while (blocked[a]);
            } else {
                Vec qv = q.forward(enc(s));
                for (size_t k = 0; k < qv.size(); k++) if (blocked[k]) qv[k] = -1e30f;
                a = argmax(qv);
            }
            bool fail = actions[a]() != 0;
            if (tickFn) fail |= tickFn() != 0;
            float rw = rewardNow();
            float r = (fail ? -1.f : 0.f) + (rw - prevReward) * rewardScale;
            prevReward = rw;
            prevScore = scoreFn ? scoreFn() : 0;
            failures += fail;
            Vec s2 = raw();
            if (fail && s2 == s && ++nBlocked < (int)actions.size()) blocked[a] = 1;
            else if (s2 != s) { std::fill(blocked.begin(), blocked.end(), 0); nBlocked = 0; }
            if (learning) {
                // Hitting maxSteps is truncation, not terminal, so only over() cuts bootstrapping.
                // A failure that changed nothing is valued as just its penalty: otherwise it looks
                // nearly as good as the best move (-1 now, then carry on as if nothing happened).
                store(s, a, r, s2, overFn() || (fail && s2 == s));
                if (size >= (size_t)WARMUP) learn();
                if (++steps % SYNC == 0) target.copyFrom(q);
            }
            s = std::move(s2);
            if (watch) draw();
        }
        if (watch) std::printf("final score %.0f\n", prevScore);
        return prevScore;
    }
};

} // namespace nn
