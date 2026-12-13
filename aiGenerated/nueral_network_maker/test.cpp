#include <cassert>
#include <cstdio>
#include <random>
#define private public  // the gradient check reads the nets' weights and gradients
#include "nn_agent.hpp"
#undef private

// (1) analytic gradients from Net::train (lr = 0 so weights stay put) vs finite differences
double gradcheck(nn::Net net, int n, unsigned seed) {
    std::mt19937 r(seed); std::normal_distribution<float> N(0, 1);
    int in = net.inSize(), out = net.outSize();
    std::vector<nn::Vec> X(n, nn::Vec(in)); std::vector<int> A(n); nn::Vec T(n);
    for (auto& x : X) for (auto& v : x) v = N(r);
    for (int i = 0; i < n; i++) { A[i] = r() % out; T[i] = net.forward(X[i])[A[i]] + 0.3f * N(r); }  // |error| < 1: Huber == MSE here
    auto loss = [&](nn::Net& m) { double L = 0; for (int i = 0; i < n; i++) { double e = m.forward(X[i])[A[i]] - T[i]; L += 0.5 * e * e; } return L; };
    nn::Net g = net; g.lr = 0; g.train(X, A, T);
    double worst = 0;
    for (size_t li = 0; li < net.L.size(); li++)
        for (int pass = 0; pass < 2; pass++) {
            auto& P = pass ? net.L[li].b : net.L[li].W;
            auto& G = pass ? g.L[li].gb : g.L[li].gW;
            for (size_t k = 0; k < P.size(); k += std::max<size_t>(1, P.size() / 25)) {
                float keep = P[k], h = 1e-3f;
                P[k] = keep + h; double lp = loss(net);
                P[k] = keep - h; double lm = loss(net);
                P[k] = keep;
                double num = (lp - lm) / (2 * h), an = G[k];
                worst = std::max(worst, std::fabs(num - an) / (std::fabs(num) + std::fabs(an) + 1e-2));
            }
        }
    return worst;
}

int main() {
    // (1) MLP regression on XOR
    nn::MLP m({2, 8, 1}, 1, 1e-2f);
    std::vector<std::vector<float>> X{{0, 0}, {0, 1}, {1, 0}, {1, 1}};
    std::vector<int> A(4, 0);
    std::vector<float> T{0, 1, 1, 0};
    for (int i = 0; i < 3000; i++) m.train(X, A, T);
    for (int i = 0; i < 4; i++) assert(std::fabs(m.forward(X[i])[0] - T[i]) < 0.1f);

    // (2) Agent on a trivial matching game
    std::mt19937 rng(5);
    int cur = 0, steps = 0;
    float score = 0;
    auto newCue = [&] { cur = rng() % 4; };
    nn::Agent agent({16});
    agent.sensor([&] { std::vector<float> v(4, 0.f); v[cur] = 1; return v; });
    for (int a = 0; a < 4; a++)
        agent.action("a" + std::to_string(a), [&, a] {
            steps++;
            bool ok = a == cur;
            if (ok) score++;
            newCue();
            return ok ? 0 : 1;
        });
    agent.score([&] { return score; });
    agent.over([&] { return steps >= 10; });
    agent.reset([&] { steps = 0; score = 0; newCue(); });
    agent.maxSteps = 10;
    agent.train(400);
    float total = 0;
    for (int i = 0; i < 20; i++) total += agent.play();
    assert(total / 20 >= 9);
    // (3) gradients of every layer type vs finite differences, (4) learned values vs the exact answer
    nn::Net dense({6, 8, 8, 3}, 1);
    nn::Net cellconv(3, 4); cellconv.add(true, 2, 4, 3); cellconv.add(true, 4, 4, 3); cellconv.add(true, 4, 1, 1); cellconv.init(2);
    nn::Net convdense(3, 4); convdense.add(true, 2, 4, 3); convdense.add(false, 4 * 12, 8); convdense.add(false, 8, 3); convdense.init(3);
    // batches of 12 go through the batched (gemm) dense path; it must match one-at-a-time exactly
    for (nn::Net* net : {&dense, &convdense}) {
        std::mt19937 r(5); std::normal_distribution<float> N;
        nn::Vec X(12 * net->inSize()); for (auto& v : X) v = N(r);
        nn::Vec all = net->forward(X.data(), 12);
        for (int i = 0; i < 12; i++) {
            const nn::Vec& one = net->forward(X.data() + (size_t)i * net->inSize(), 1);
            for (int k = 0; k < 3; k++) assert(std::fabs(all[i * 3 + k] - one[k]) < 1e-4f);
        }
    }
    double e1 = gradcheck(dense, 12, 7), e2 = gradcheck(cellconv, 5, 8), e3 = gradcheck(convdense, 12, 9);
    printf("gradient check (worst relative error): dense %.2e  conv per-cell %.2e  conv+dense %.2e\n", e1, e2, e3);
    assert(e1 < 2e-2 && e2 < 2e-2 && e3 < 2e-2);

    // corridor of 6 cells, start in the middle, reward 1 for reaching the right end (game over),
    // left end is a dead end (game over, no reward). True values: Q(s, right) = gamma^(cells to go - 1).
    int pos = 2, moves = 0; const int LEN = 6;
    nn::Agent ag({16});
    ag.sensor([&] { nn::Vec v(LEN, 0.f); v[pos] = 1; return v; });
    ag.action("left", [&] { pos--; moves++; return 0; });
    ag.action("right", [&] { pos++; moves++; return 0; });
    ag.score([&] { return pos == LEN - 1 ? 1.f : 0.f; });
    ag.over([&] { return pos == 0 || pos == LEN - 1; });
    ag.reset([&] { pos = 2; moves = 0; });
    ag.maxSteps = 30; ag.gamma = 0.9f; ag.patience = 0;
    FILE* o = stdout; stdout = fopen("/dev/null", "w"); ag.train(1500); fclose(stdout); stdout = o;
    double worst = 0;
    for (int p = 1; p < LEN - 1; p++) {
        pos = p;
        nn::Vec qv = ag.q.forward(ag.enc(ag.raw()));
        double right = std::pow(0.9, LEN - 2 - p), left = p == 1 ? 0 : std::pow(0.9, LEN - 2 - p + 2);
        printf("cell %d: Q(left) %.3f (true %.3f)  Q(right) %.3f (true %.3f)\n", p, qv[0], left, qv[1], right);
        worst = std::max({worst, std::fabs(qv[0] - left), std::fabs(qv[1] - right)});
    }
    printf("value check: worst error %.3f\n", worst);
    assert(worst < 0.05);
    std::printf("PASS\n");
}
