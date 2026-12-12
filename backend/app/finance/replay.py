"""As-of training followed by next-eligible-close total-return replay."""
from bisect import bisect_right
from datetime import date, timedelta

import numpy as np
import pandas as pd

from .market import FinanceError, available_series
from .portfolio import (
    SESSIONS, analyze, build_portfolio, drawdown, estimate, optimize, recommend, return_statistics,
    validated_weights,
)


def replay_start(start, quotes):
    if "VOO" not in quotes:
        raise FinanceError("VOO benchmark data is unavailable.")
    start = pd.Timestamp(start)
    calendar = quotes["VOO"].index
    if start <= calendar[0] or start >= calendar[-1]:
        raise FinanceError("Choose a replay start date inside the available historical period.")
    return start, calendar, calendar[calendar.searchsorted(start)]


def fit_paper_portfolio(amount, start, risk, weights, quotes):
    start, _, execution = replay_start(start, quotes)
    history = {}
    for symbol, prices in quotes.items():
        observed = prices.loc[prices.index < start]
        if not observed.empty:
            history[symbol] = observed
    model = estimate(as_of=start - pd.Timedelta(days=1), quotes=history)
    recommended_weights, reason = optimize(model, risk["level"])
    recommendation = build_portfolio(model, recommended_weights, risk, amount, reason)
    portfolio = recommendation
    if weights is not None:
        weights = validated_weights(weights)
        if weights.keys() - recommendation["weights"].keys():
            raise FinanceError("Adjust the assets in the starting recommendation.")
        portfolio = build_portfolio(model, weights, risk, amount)
    return recommendation, portfolio, execution.date().isoformat()


def create_replay(amount, start, months, profile, risk, source, selected=None, *, quotes=None, paper_fit=None):
    quotes = available_series() if quotes is None else quotes
    start, calendar, execution = replay_start(start, quotes)
    training_cutoff = (start - pd.Timedelta(days=1)).date().isoformat()
    original_reference = None
    if selected:
        original_reference = {key: selected[key] for key in ("id", "as_of", "weights")}
    if paper_fit is not None:
        recommendation, adjusted, _ = paper_fit
        portfolio = {**adjusted, "status": "historical_paper_position"}
        original_reference = {"id": None, "as_of": recommendation["as_of"], "weights": recommendation["weights"]}
    elif source == "adjusted" and selected:
        portfolio = analyze(selected["weights"], risk, amount, training_cutoff, quotes=quotes)
        # A present-day manual preference may still incorporate hindsight.
        portfolio["status"] = "historical_user_weights"
    else:
        portfolio = recommend(risk, amount, training_cutoff, quotes=quotes)
        portfolio["status"] = "historical_optimization"
    end = execution + pd.DateOffset(months=months)
    # A weekend or holiday at the scheduled endpoint can end on its last known session.
    if end > calendar[-1] and len(pd.bdate_range(calendar[-1] + pd.Timedelta(days=1), end)):
        raise FinanceError("The observation period exceeds the available market cache. Choose an earlier date.")
    sessions = calendar[(calendar >= execution) & (calendar <= end)]
    weights = portfolio["weights"]
    symbols = list(weights)
    assets = pd.DataFrame({s: (pd.Series(1., index=sessions) if s == "CASH" else
                              quotes[s].reindex(sessions)) for s in {*symbols, "VOO"}})
    if len(assets) < 2:
        raise FinanceError("The replay window has missing market sessions for these holdings.")
    missing = list(assets.columns[assets.isna().any()])
    if missing:
        raise FinanceError("The replay window has missing market sessions for: " + ", ".join(sorted(missing)) + ".")
    index_units = pd.Series({s: amount * w / assets[s].iloc[0] for s, w in weights.items()})
    positions = assets[symbols] * index_units
    value = positions.sum(axis=1)
    benchmark = amount * assets["VOO"] / assets["VOO"].iloc[0]
    decline = drawdown(value)
    records = [{"date": ts.date().isoformat(), "value": float(v), "benchmark": float(b),
                "return": float(v / amount - 1.), "benchmark_return": float(b / amount - 1.),
                "drawdown": float(d)} for ts, v, b, d in zip(sessions, value, benchmark, decline)]
    holdings = [{"ticker": s, "units": float(index_units[s]), "initial": amount * weights[s],
                 "values": list(map(float, positions[s]))}
                for s in symbols]
    return {"amount": amount, "months": months, "start": execution.date().isoformat(),
            "requested_start": start.date().isoformat(), "scheduled_end": end.date().isoformat(),
            "portfolio": portfolio, "records": records, "positions": holdings,
            "source": source, "risk": risk, "profile": profile, "original_reference": original_reference}


def public_replay(data, cursor):
    records = data["records"][:cursor + 1]
    current = records[-1]
    observations = len(records) - 1
    values = np.array([r["value"] for r in records])
    risk_metrics = (return_statistics(values[1:] / values[:-1] - 1)
                    if observations >= 63 else {"volatility": None, "sharpe": None})
    holdings = [{"ticker": h["ticker"], "units": h["units"], "initial": h["initial"],
                 "value": h["values"][cursor], "pnl": h["values"][cursor] - h["initial"],
                 "return": h["values"][cursor] / h["initial"] - 1.}
                for h in data["positions"]]
    return {
        **{k: v for k, v in data.items() if k not in {"records", "positions", "request_digest"}},
        "history": records, "holdings": holdings, "current": current, "cursor": cursor,
        "total_sessions": len(data["records"]) - 1, "complete": cursor >= len(data["records"]) - 1,
        "profit_loss": current["value"] - data["amount"], "max_drawdown": -min(r["drawdown"] for r in records),
        "benchmark_max_drawdown": float(-min(drawdown([r["benchmark"] for r in records]))),
        "annualized_return": float((values[-1] / values[0])**(SESSIONS/observations)-1) if observations >= 252 else None,
        **risk_metrics,
    }


def observe_cursor(records, cursor, observation_date, scheduled_end):
    observed = observation_date.isoformat()
    if observed < records[cursor]["date"] or observed > scheduled_end:
        raise FinanceError("Choose a visit date between the current observation and the end of the holding period.")
    return bisect_right(records, observed, key=lambda record: record["date"]) - 1


def advance_cursor(records, cursor, step):
    if step == "day":
        return min(cursor + 1, len(records)-1)
    current = date.fromisoformat(records[cursor]["date"])
    target = (current + timedelta(days=7) if step == "week" else
              (pd.Timestamp(current) + pd.DateOffset(months=1)).date())
    return next((i for i in range(cursor + 1, len(records))
                 if date.fromisoformat(records[i]["date"]) >= target), len(records)-1)
