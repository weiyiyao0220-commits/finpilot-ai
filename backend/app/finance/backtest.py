"""Walk-forward, out-of-sample validation for the risk-band optimizer.

Each rebalance uses only market sessions strictly before the rebalance date.
The resulting weights are then held until the next scheduled rebalance, so the
test window is never used to fit the allocation.
"""
import numpy as np
import pandas as pd

from .market import FinanceError, available_series, common_end
from .portfolio import RISK_LIMITS, SESSIONS, estimate, optimize
from .risk import RISK_NAMES


def _rebalance_dates(calendar, start, end, months):
    first = calendar[calendar >= start]
    if not len(first):
        return []
    dates = [first[0]]
    anchor = first[0].normalize().replace(day=1)
    while True:
        anchor = anchor + pd.DateOffset(months=months)
        if anchor > end:
            break
        position = calendar.searchsorted(anchor)
        if position >= len(calendar):
            break
        day = calendar[position]
        if day > end:
            break
        if day > dates[-1]:
            dates.append(day)
    return dates


def _metrics(values, dates, initial):
    values = np.r_[initial, values]
    dates = pd.DatetimeIndex(dates)
    years = max((dates[-1] - dates[0]).days / 365.25, 1 / 365.25)
    changes = values[1:] / values[:-1] - 1 if len(values) > 1 else np.array([])
    deviation = changes.std(ddof=1) if len(changes) > 1 else 0.0
    drawdowns = values / np.maximum.accumulate(values) - 1
    return {
        "total_return": float(values[-1] / values[0] - 1),
        "annualized_return": float((values[-1] / values[0]) ** (1 / years) - 1),
        "volatility": float(deviation * np.sqrt(SESSIONS)),
        "sharpe": (float(changes.mean() / deviation * np.sqrt(SESSIONS))
                   if deviation > 1e-12 else None),
        "max_drawdown": float(-drawdowns.min()),
        "wealth_multiple": float(values[-1] / values[0]),
    }


def _rebalance(positions, weights, cost_bps):
    total = sum(positions.values())
    target = {symbol: total * weight for symbol, weight in weights.items()}
    turnover = .5 * sum(abs(target.get(symbol, 0.) - positions.get(symbol, 0.))
                        for symbol in target.keys() | positions.keys()) / total
    net = total * (1 - turnover * cost_bps / 10000)
    return {symbol: net * weight for symbol, weight in weights.items()}, turnover


def _fit(quotes, calendar, day, level, train_years):
    cutoff = calendar[calendar.searchsorted(day) - 1]
    model = estimate(as_of=cutoff, quotes=quotes, lookback_sessions=train_years * SESSIONS,
                     full_window=True)
    weights, fallback = optimize(model, level)
    return model, {symbol: weight for symbol, weight in weights.items() if weight > 0}, fallback


def run_backtest(risk_level, start=None, end=None, train_years=3, rebalance_months=6,
                 cost_bps=10, initial=10000, *, quotes=None):
    """Fit on trailing data and hold out-of-sample until the next rebalance."""
    quotes = available_series() if quotes is None else quotes
    if "VOO" not in quotes or "BND" not in quotes:
        raise FinanceError("Validation requires both VOO and BND benchmark data.")
    if risk_level not in RISK_LIMITS:
        raise FinanceError("Choose a risk level from C1 to C5.")
    if not 1 <= train_years <= 5:
        raise FinanceError("The training window must be between one and five years.")
    if not 1 <= rebalance_months <= 24:
        raise FinanceError("The rebalance interval must be between one and 24 months.")
    if not 0 <= cost_bps <= 200:
        raise FinanceError("Trading costs must be between 0 and 200 basis points.")
    if not 100 <= initial <= 1e9:
        raise FinanceError("The starting amount must be between $100 and $1 billion.")

    cutoff = common_end(quotes)
    calendar = quotes["VOO"].loc[:cutoff].index
    if end is None:
        end = cutoff
    else:
        end = pd.Timestamp(end)
        if end > cutoff:
            raise FinanceError(f"The common market data ends on {cutoff.date()}. Choose an earlier test end.")
    position = train_years * SESSIONS + 1
    if position >= len(calendar):
        raise FinanceError("The selected training window is longer than the available market history.")
    earliest = calendar[position]
    start = pd.Timestamp(start) if start is not None else earliest
    if start >= end:
        raise FinanceError("The test period must end after it starts.")
    sessions = calendar[(calendar >= start) & (calendar <= end)]
    if len(sessions) < 63:
        raise FinanceError("The test period needs at least three months of trading sessions.")
    if sessions[0] < earliest:
        raise FinanceError(f"The selected training window needs a test start on or after {earliest.date()}.")

    dates = _rebalance_dates(calendar, start, end, rebalance_months)
    if not dates:
        raise FinanceError("No rebalance date fits inside this test period.")
    rebalance_set = set(dates)
    prices = pd.DataFrame({symbol: series.reindex(calendar) for symbol, series in quotes.items()})
    prices["CASH"] = 1.0
    returns = prices.pct_change(fill_method=None)
    returns["CASH"] = 0.0

    strategy = float(initial)
    voo_value = float(initial)
    balanced = float(initial)
    strategy_positions = {"CASH": float(initial)}
    balanced_positions = strategy_positions.copy()
    balanced_weights = {"VOO": .6, "BND": .4}
    rebalances = []
    latest = None
    curve = []

    def change(symbol, session):
        value = returns.at[session, symbol]
        if not np.isfinite(value):
            raise FinanceError(f"Missing price history for {symbol} on {session.date()} in the test window.")
        return float(value)

    for index, session in enumerate(sessions):
        if index:
            for positions in (strategy_positions, balanced_positions):
                for symbol in positions:
                    positions[symbol] *= 1 + change(symbol, session)
            voo_value *= 1 + change("VOO", session)

        if session in rebalance_set:
            model, weights, fallback = _fit(quotes, calendar, session, risk_level, train_years)
            for symbol in weights.keys() | balanced_weights.keys():
                if not np.isfinite(prices.at[session, symbol]):
                    raise FinanceError(f"Missing execution price for {symbol} on {session.date()}.")
            strategy_positions, turnover = _rebalance(strategy_positions, weights, cost_bps)
            balanced_positions, _ = _rebalance(balanced_positions, balanced_weights, cost_bps)
            latest = {"date": session.date().isoformat(), "cutoff": model.as_of, "weights": weights,
                      "training_start": model.returns.index[0].date().isoformat(),
                      "training_observations": len(model.returns), "fallback": fallback}
            rebalances.append({
                **latest,
                "turnover": float(turnover), "cost_bps": float(cost_bps),
                "top": [{"ticker": symbol, "weight": weight}
                        for symbol, weight in sorted(weights.items(), key=lambda pair: -pair[1])[:6]],
                "holdings": len(weights),
                "assets_available": len(model.returns.columns),
            })

        strategy = sum(strategy_positions.values())
        balanced = sum(balanced_positions.values())
        curve.append({"date": session.date().isoformat(), "strategy": float(strategy),
                      "voo": float(voo_value), "balanced": float(balanced)})

    if latest is None:
        raise FinanceError("The backtest did not produce a rebalance.")

    dates_index = [pd.Timestamp(row["date"]) for row in curve]
    metrics = {key: _metrics([row[key] for row in curve], dates_index, initial)
               for key in ("strategy", "voo", "balanced")}
    ending_values = pd.DataFrame(curve, index=dates_index).drop(columns="date")
    ending_values = ending_values.groupby(ending_values.index.year).last()
    annual_returns = ending_values / ending_values.shift(fill_value=initial) - 1
    yearly_rows = [{"year": int(year), **values} for year, values in annual_returns.to_dict("index").items()]

    for key in ("strategy", "voo", "balanced"):
        metrics[key]["excess_vs_voo"] = metrics[key]["annualized_return"] - metrics["voo"]["annualized_return"]
    metrics["strategy"]["excess_vs_balanced"] = (metrics["strategy"]["annualized_return"]
                                                 - metrics["balanced"]["annualized_return"])

    return {
        "risk_level": risk_level,
        "risk_name": RISK_NAMES[risk_level],
        "start": sessions[0].date().isoformat(),
        "end": sessions[-1].date().isoformat(),
        "requested_start": start.date().isoformat(),
        "requested_end": end.date().isoformat(),
        "training_years": train_years,
        "rebalance_months": rebalance_months,
        "cost_bps": cost_bps,
        "initial": float(initial),
        "sessions": len(sessions),
        "coverage": {"assets": len(latest["weights"]),
                     "available_at_last_fit": rebalances[-1]["assets_available"],
                     "rebalances": len(rebalances),
                     "missing_return_days": 0,
                     "first": sessions[0].date().isoformat(),
                     "last": sessions[-1].date().isoformat()},
        "metrics": metrics,
        "yearly": yearly_rows,
        "curve": curve,
        "rebalances": rebalances,
        "latest": latest,
        "notes": [
            "Each allocation is fitted only on sessions strictly before its rebalance date.",
            "The strategy and 60/40 benchmark pay turnover costs at entry and each rebalance.",
            "VOO is a buy-and-hold total-return benchmark with no explicit fees.",
            "Past out-of-sample results do not guarantee future performance.",
        ],
    }
