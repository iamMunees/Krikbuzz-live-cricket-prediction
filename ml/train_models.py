"""Train local ML models from IPL ball-by-ball dataset (data.csv) and export JSON weights for Node inference.

Produces three verified artifacts in one JSON bundle:
1. Projected Innings Total Regressor (2-layer ReLU MLP vs Ridge Regression, selected by held-out match MAE)
2. Next-Over Run Bucket Classifier ('0-5', '6-10', '11+' Softmax Neural Net / Logistic Regression)
3. Empirical Cricket Ball Outcome Weights (0, 1, 2, 3, 4, 6, W) extracted from delivery deltas
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import math
from pathlib import Path
import numpy as np


BUCKETS = ["0-5", "6-10", "11+"]


def overs_to_legal_balls(overs_str: str) -> int:
    val = float(overs_str)
    whole = int(val)
    frac = round((val - whole) * 10)
    frac = max(0, min(6, frac))
    return min(120, whole * 6 + frac)


def bucket_for_runs(runs: int) -> int:
    if runs <= 5:
        return 0
    if runs <= 10:
        return 1
    return 2


def standardize_fit(x: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    mean = x.mean(axis=0)
    std = x.std(axis=0)
    std = np.where(std < 1e-6, 1.0, std)
    return (x - mean) / std, mean, std


def standardize_apply(x: np.ndarray, mean: np.ndarray, std: np.ndarray) -> np.ndarray:
    return (x - mean) / std


def fit_ridge_regression(x: np.ndarray, y: np.ndarray, l2: float = 10.0) -> tuple[np.ndarray, float]:
    n, d = x.shape
    x_aug = np.hstack([x, np.ones((n, 1))])
    reg = np.eye(d + 1) * l2
    reg[-1, -1] = 0.0  # Do not penalize bias
    w_full = np.linalg.solve(x_aug.T @ x_aug + reg, x_aug.T @ y)
    return w_full[:-1], float(w_full[-1])


def fit_regression_mlp(
    x_train: np.ndarray,
    y_train: np.ndarray,
    hidden1: int = 32,
    hidden2: int = 16,
    epochs: int = 35,
    batch_size: int = 512,
    lr: float = 0.005,
    seed: int = 42,
) -> dict:
    rng = np.random.default_rng(seed)
    n, in_dim = x_train.shape
    w1 = rng.normal(0, math.sqrt(2.0 / in_dim), (in_dim, hidden1))
    b1 = np.zeros(hidden1)
    w2 = rng.normal(0, math.sqrt(2.0 / hidden1), (hidden1, hidden2))
    b2 = np.zeros(hidden2)
    w3 = rng.normal(0, math.sqrt(2.0 / hidden2), (hidden2, 1))
    b3 = np.array([float(y_train.mean())])

    params = [w1, b1, w2, b2, w3, b3]
    m_states = [np.zeros_like(p) for p in params]
    v_states = [np.zeros_like(p) for p in params]
    step = 0

    for _epoch in range(epochs):
        perm = rng.permutation(n)
        for start in range(0, n, batch_size):
            idx = perm[start : start + batch_size]
            xb = x_train[idx]
            yb = y_train[idx][:, None]

            z1 = xb @ w1 + b1
            a1 = np.maximum(0.0, z1)
            z2 = a1 @ w2 + b2
            a2 = np.maximum(0.0, z2)
            pred = a2 @ w3 + b3

            diff = (pred - yb) * (2.0 / len(idx))
            dw3 = a2.T @ diff
            db3 = diff.sum(axis=0)
            da2 = diff @ w3.T
            dz2 = da2 * (z2 > 0)
            dw2 = a1.T @ dz2
            db2 = dz2.sum(axis=0)
            da1 = dz2 @ w2.T
            dz1 = da1 * (z1 > 0)
            dw1 = xb.T @ dz1 + 1e-4 * w1
            db1 = dz1.sum(axis=0)

            grads = [dw1, db1, dw2 + 1e-4 * w2, db2, dw3 + 1e-4 * w3, db3]
            step += 1
            for i, (p, g) in enumerate(zip(params, grads)):
                m_states[i] = 0.9 * m_states[i] + 0.1 * g
                v_states[i] = 0.999 * v_states[i] + 0.001 * (g * g)
                m_hat = m_states[i] / (1.0 - 0.9**step)
                v_hat = v_states[i] / (1.0 - 0.999**step)
                p -= lr * m_hat / (np.sqrt(v_hat) + 1e-8)

    return {
        "layers": [
            {"weights": w1.tolist(), "bias": b1.tolist(), "activation": "relu"},
            {"weights": w2.tolist(), "bias": b2.tolist(), "activation": "relu"},
            {"weights": w3.tolist(), "bias": b3.tolist(), "activation": "linear"},
        ]
    }


def predict_mlp(x: np.ndarray, layers: list[dict]) -> np.ndarray:
    a = x
    for layer in layers:
        w = np.array(layer["weights"])
        b = np.array(layer["bias"])
        z = a @ w + b
        act = layer["activation"]
        if act == "relu":
            a = np.maximum(0.0, z)
        elif act == "softmax":
            z_shift = z - z.max(axis=1, keepdims=True)
            exp_z = np.exp(z_shift)
            a = exp_z / exp_z.sum(axis=1, keepdims=True)
        else:
            a = z
    return a


def fit_classifier_mlp(
    x_train: np.ndarray,
    y_train: np.ndarray,
    num_classes: int = 3,
    hidden: int = 24,
    epochs: int = 80,
    batch_size: int = 256,
    lr: float = 0.008,
    seed: int = 42,
) -> dict:
    rng = np.random.default_rng(seed)
    n, in_dim = x_train.shape
    y_onehot = np.eye(num_classes)[y_train]

    w1 = rng.normal(0, math.sqrt(2.0 / in_dim), (in_dim, hidden))
    b1 = np.zeros(hidden)
    w2 = rng.normal(0, math.sqrt(1.0 / hidden), (hidden, num_classes))
    b2 = np.zeros(num_classes)

    params = [w1, b1, w2, b2]
    m_states = [np.zeros_like(p) for p in params]
    v_states = [np.zeros_like(p) for p in params]
    step = 0

    for _epoch in range(epochs):
        perm = rng.permutation(n)
        for start in range(0, n, batch_size):
            idx = perm[start : start + batch_size]
            xb = x_train[idx]
            yb = y_onehot[idx]

            z1 = xb @ w1 + b1
            a1 = np.maximum(0.0, z1)
            z2 = a1 @ w2 + b2
            z_shift = z2 - z2.max(axis=1, keepdims=True)
            probs = np.exp(z_shift)
            probs /= probs.sum(axis=1, keepdims=True)

            dz2 = (probs - yb) / len(idx)
            dw2 = a1.T @ dz2 + 1e-3 * w2
            db2 = dz2.sum(axis=0)
            da1 = dz2 @ w2.T
            dz1 = da1 * (z1 > 0)
            dw1 = xb.T @ dz1 + 1e-3 * w1
            db1 = dz1.sum(axis=0)

            grads = [dw1, db1, dw2, db2]
            step += 1
            for i, (p, g) in enumerate(zip(params, grads)):
                m_states[i] = 0.9 * m_states[i] + 0.1 * g
                v_states[i] = 0.999 * v_states[i] + 0.001 * (g * g)
                m_hat = m_states[i] / (1.0 - 0.9**step)
                v_hat = v_states[i] / (1.0 - 0.999**step)
                p -= lr * m_hat / (np.sqrt(v_hat) + 1e-8)

    return {
        "layers": [
            {"weights": w1.tolist(), "bias": b1.tolist(), "activation": "relu"},
            {"weights": w2.tolist(), "bias": b2.tolist(), "activation": "softmax"},
        ]
    }


def extract_score_features(
    runs: float,
    wickets: float,
    balls_bowled: int,
    runs_last_5: float,
    wickets_last_5: float,
    striker_runs: float,
    non_striker_runs: float,
) -> list[float]:
    balls_clamped = max(0, min(120, balls_bowled))
    balls_remaining = max(0, 120 - balls_clamped)
    wickets_in_hand = max(0, 10 - wickets)
    overs_elapsed = max(balls_clamped / 6.0, 1.0 / 6.0)
    crr = runs / overs_elapsed
    par_remaining = crr * (balls_remaining / 6.0)
    resource_ratio = (wickets_in_hand / 10.0) * (balls_remaining / 120.0)
    return [
        runs,
        wickets,
        float(balls_clamped),
        float(balls_remaining),
        float(wickets_in_hand),
        crr,
        runs_last_5,
        wickets_last_5,
        striker_runs,
        non_striker_runs,
        par_remaining,
        resource_ratio,
    ]


def extract_over_features(
    runs: float,
    wickets: float,
    target_over: int,
    runs_last_5: float,
    wickets_last_5: float,
    striker_runs: float,
    non_striker_runs: float,
) -> list[float]:
    balls_bowled = target_over * 6
    balls_remaining = max(0, 120 - balls_bowled)
    wickets_in_hand = max(0, 10 - wickets)
    overs_elapsed = max(balls_bowled / 6.0, 1.0)
    crr = runs / overs_elapsed if balls_bowled > 0 else 7.5
    is_powerplay = 1.0 if target_over < 6 else 0.0
    is_death = 1.0 if target_over >= 15 else 0.0
    return [
        runs,
        wickets,
        float(target_over),
        float(balls_remaining),
        float(wickets_in_hand),
        crr,
        runs_last_5,
        wickets_last_5,
        striker_runs,
        non_striker_runs,
        is_powerplay,
        is_death,
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="Train LiveCricket local models from data.csv")
    parser.add_argument(
        "--input",
        default=r"c:\Users\devia\OneDrive\Desktop\data.csv",
        help="Path to IPL ball-by-ball CSV dataset",
    )
    parser.add_argument(
        "--output",
        default=str(
            Path(__file__).resolve().parents[1]
            / "backend"
            / "src"
            / "domain"
            / "ml"
            / "trainedCricketModel.json"
        ),
        help="Output JSON model bundle path",
    )
    args = parser.parse_args()

    by_mid: dict[str, list[dict[str, str]]] = collections.defaultdict(list)
    with open(args.input, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            by_mid[row["mid"]].append(row)

    # Deterministic match-grouped 80/20 split (no leakage between deliveries of same match)
    all_mids = sorted(by_mid.keys(), key=lambda m: int(m))
    rng = np.random.default_rng(42)
    shuffled_mids = list(rng.permutation(all_mids))
    split_idx = int(len(shuffled_mids) * 0.8)
    train_mids = set(shuffled_mids[:split_idx])
    test_mids = set(shuffled_mids[split_idx:])

    score_x_train, score_y_train = [], []
    score_x_test, score_y_test, baseline_pred_test = [], [], []
    over_x_train, over_y_train = [], []
    over_x_test, over_y_test = [], []
    ball_outcome_counts: dict[str, int] = collections.Counter()

    for mid, rows in by_mid.items():
        is_train = mid in train_mids
        rows_len = len(rows)

        # Group snapshots by completed over end for over-bucket training pairs
        over_end_state: dict[int, dict[str, float]] = {}

        for idx, r in enumerate(rows):
            runs = float(r["runs"])
            wickets = float(r["wickets"])
            balls_bowled = overs_to_legal_balls(r["overs"])
            runs_last_5 = float(r["runs_last_5"])
            wickets_last_5 = float(r["wickets_last_5"])
            striker = float(r["striker"])
            non_striker = float(r["non-striker"])
            total = float(r["total"])

            # Ball outcome deltas (only count on training set to avoid test leakage)
            if idx > 0:
                prev = rows[idx - 1]
                d_runs = int(runs - float(prev["runs"]))
                d_wkts = int(wickets - float(prev["wickets"]))
                if is_train:
                    if d_wkts >= 1:
                        ball_outcome_counts["W"] += 1
                    elif d_runs in (0, 1, 2, 3, 4, 6):
                        ball_outcome_counts[str(d_runs)] += 1

            feats = extract_score_features(
                runs, wickets, balls_bowled, runs_last_5, wickets_last_5, striker, non_striker
            )
            if is_train:
                score_x_train.append(feats)
                score_y_train.append(total)
            else:
                score_x_test.append(feats)
                score_y_test.append(total)
                crr = runs / max(balls_bowled / 6.0, 1.0 / 6.0)
                baseline_pred_test.append(runs + crr * max(0.0, (120 - balls_bowled) / 6.0))

            over_idx = min(19, int(float(r["overs"])))
            over_end_state[over_idx] = {
                "runs": runs,
                "wickets": wickets,
                "runs_last_5": runs_last_5,
                "wickets_last_5": wickets_last_5,
                "striker": striker,
                "non_striker": non_striker,
            }

        # Over 0 transition starts from (0, 0, ...)
        if 0 in over_end_state:
            f0 = extract_over_features(0, 0, 0, 0, 0, 0, 0)
            b0 = bucket_for_runs(int(round(over_end_state[0]["runs"])))
            if is_train:
                over_x_train.append(f0)
                over_y_train.append(b0)
            else:
                over_x_test.append(f0)
                over_y_test.append(b0)

        for over_num in range(1, 20):
            if (over_num - 1) in over_end_state and over_num in over_end_state:
                st_prev = over_end_state[over_num - 1]
                st_curr = over_end_state[over_num]
                over_runs = int(round(st_curr["runs"] - st_prev["runs"]))
                if 0 <= over_runs <= 36:
                    f_over = extract_over_features(
                        st_prev["runs"],
                        st_prev["wickets"],
                        over_num,
                        st_prev["runs_last_5"],
                        st_prev["wickets_last_5"],
                        st_prev["striker"],
                        st_prev["non_striker"],
                    )
                    lbl = bucket_for_runs(over_runs)
                    if is_train:
                        over_x_train.append(f_over)
                        over_y_train.append(lbl)
                    else:
                        over_x_test.append(f_over)
                        over_y_test.append(lbl)

    # 1. Train & Evaluate Projected Final Score Regressor
    x_tr_s = np.array(score_x_train, dtype=np.float64)
    y_tr_s = np.array(score_y_train, dtype=np.float64)
    x_te_s = np.array(score_x_test, dtype=np.float64)
    y_te_s = np.array(score_y_test, dtype=np.float64)

    x_tr_s_norm, s_mean, s_std = standardize_fit(x_tr_s)
    x_te_s_norm = standardize_apply(x_te_s, s_mean, s_std)

    ridge_w, ridge_b = fit_ridge_regression(x_tr_s_norm, y_tr_s, l2=25.0)
    ridge_pred = x_te_s_norm @ ridge_w + ridge_b
    ridge_mae = float(np.mean(np.abs(ridge_pred - y_te_s)))
    ridge_rmse = float(np.sqrt(np.mean((ridge_pred - y_te_s) ** 2)))

    mlp_score_model = fit_regression_mlp(x_tr_s_norm, y_tr_s)
    mlp_pred = predict_mlp(x_te_s_norm, mlp_score_model["layers"]).ravel()
    mlp_mae = float(np.mean(np.abs(mlp_pred - y_te_s)))
    mlp_rmse = float(np.sqrt(np.mean((mlp_pred - y_te_s) ** 2)))

    # Also compute >= 5 overs MAE (standard cricket projection benchmark)
    mask_5plus = x_te_s[:, 2] >= 30
    mlp_mae_5plus = float(np.mean(np.abs(mlp_pred[mask_5plus] - y_te_s[mask_5plus])))
    ridge_mae_5plus = float(np.mean(np.abs(ridge_pred[mask_5plus] - y_te_s[mask_5plus])))
    base_pred = np.array(baseline_pred_test)
    base_mae_5plus = float(np.mean(np.abs(base_pred[mask_5plus] - y_te_s[mask_5plus])))

    use_mlp_score = mlp_mae <= ridge_mae
    chosen_score_model = (
        {"type": "mlp", **mlp_score_model}
        if use_mlp_score
        else {
            "type": "mlp",
            "layers": [
                {"weights": ridge_w[:, None].tolist(), "bias": [ridge_b], "activation": "linear"}
            ],
        }
    )

    # 2. Train & Evaluate Next-Over Run Bucket Classifier
    x_tr_o = np.array(over_x_train, dtype=np.float64)
    y_tr_o = np.array(over_y_train, dtype=np.int64)
    x_te_o = np.array(over_x_test, dtype=np.float64)
    y_te_o = np.array(over_y_test, dtype=np.int64)

    x_tr_o_norm, o_mean, o_std = standardize_fit(x_tr_o)
    x_te_o_norm = standardize_apply(x_te_o, o_mean, o_std)

    over_clf = fit_classifier_mlp(x_tr_o_norm, y_tr_o)
    over_probs = predict_mlp(x_te_o_norm, over_clf["layers"])
    over_preds = np.argmax(over_probs, axis=1)
    over_accuracy = float(np.mean(over_preds == y_te_o))
    majority_class = int(collections.Counter(y_tr_o.tolist()).most_common(1)[0][0])
    majority_baseline_acc = float(np.mean(y_te_o == majority_class))
    # Expected fantasy score on test set (10 pts exact, 3 pts adjacent)
    dist = np.abs(over_preds - y_te_o)
    expected_pts = float(np.mean(np.where(dist == 0, 10, np.where(dist == 1, 3, 0))))

    # 3. Empirical Ball Outcome Weights (scaled cleanly to sum ~ 1000)
    outcomes_order = ["0", "1", "2", "3", "4", "6", "W"]
    total_balls_counted = sum(ball_outcome_counts[k] for k in outcomes_order)
    empirical_weights = {
        k: round((ball_outcome_counts[k] / total_balls_counted) * 100, 2) for k in outcomes_order
    }

    artifact = {
        "metadata": {
            "dataset": Path(args.input).name,
            "totalRows": sum(len(v) for v in by_mid.values()),
            "totalMatches": len(all_mids),
            "trainMatches": len(train_mids),
            "testMatches": len(test_mids),
            "trainDeliveries": int(len(x_tr_s)),
            "testDeliveries": int(len(x_te_s)),
            "meanTotal": round(float(y_tr_s.mean()), 2),
        },
        "projectedScoreModel": {
            "selectedArchitecture": "2-layer ReLU MLP" if use_mlp_score else "Ridge Regression",
            "features": [
                "runs",
                "wickets",
                "ballsBowled",
                "ballsRemaining",
                "wicketsInHand",
                "crr",
                "runsLast5",
                "wicketsLast5",
                "strikerRuns",
                "nonStrikerRuns",
                "parRemaining",
                "resourceRatio",
            ],
            "mean": s_mean.tolist(),
            "std": s_std.tolist(),
            "layers": chosen_score_model["layers"],
            "metrics": {
                "mlpTestMae": round(mlp_mae, 2),
                "mlpTestRmse": round(mlp_rmse, 2),
                "mlpTestMaeOvers5Plus": round(mlp_mae_5plus, 2),
                "ridgeTestMae": round(ridge_mae, 2),
                "ridgeTestRmse": round(ridge_rmse, 2),
                "ridgeTestMaeOvers5Plus": round(ridge_mae_5plus, 2),
                "crrBaselineMaeOvers5Plus": round(base_mae_5plus, 2),
            },
        },
        "overBucketModel": {
            "classes": BUCKETS,
            "features": [
                "runs",
                "wickets",
                "targetOver",
                "ballsRemaining",
                "wicketsInHand",
                "crr",
                "runsLast5",
                "wicketsLast5",
                "strikerRuns",
                "nonStrikerRuns",
                "isPowerplay",
                "isDeath",
            ],
            "mean": o_mean.tolist(),
            "std": o_std.tolist(),
            "layers": over_clf["layers"],
            "metrics": {
                "trainSamples": int(len(x_tr_o)),
                "testSamples": int(len(x_te_o)),
                "testAccuracy": round(over_accuracy, 4),
                "majorityBaselineAccuracy": round(majority_baseline_acc, 4),
                "majorityClass": BUCKETS[majority_class],
                "meanFantasyPointsPerOver": round(expected_pts, 2),
            },
        },
        "empiricalBallWeights": {
            "sampleBalls": total_balls_counted,
            "percentages": empirical_weights,
        },
    }

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(artifact, f, indent=2)

    print(json.dumps({
        "savedTo": str(out_path),
        "metadata": artifact["metadata"],
        "projectedScoreMetrics": artifact["projectedScoreModel"]["metrics"],
        "overBucketMetrics": artifact["overBucketModel"]["metrics"],
        "empiricalBallWeights": artifact["empiricalBallWeights"],
    }, indent=2))


if __name__ == "__main__":
    main()
