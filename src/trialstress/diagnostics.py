"""Monte Carlo convergence diagnostics for a rejection frequency."""

from __future__ import annotations

import math
from collections.abc import Sequence


def convergence_diagnostics(
    rejected: Sequence[bool], *, batches: int = 10, checkpoints: int = 10
) -> dict[str, object]:
    """Standard error, batch-means check, and a running-frequency trace.

    ``mcse`` is the binomial Monte Carlo standard error sqrt(p(1-p)/R). The
    batch-means standard error splits the replications into equal consecutive
    batches and uses the spread of their frequencies. If the draws are
    independent the two agree (ratio near 1); a ratio far from 1 flags
    dependence or too few replications. ``trace`` lists the cumulative
    frequency at evenly spaced replication counts.
    """
    total = len(rejected)
    if total == 0:
        raise ValueError("at least one replication is required")
    flags = [1 if flag else 0 for flag in rejected]
    frequency = sum(flags) / total
    mcse = math.sqrt(frequency * (1.0 - frequency) / total)
    size = total // batches
    batch_mcse: float | None = None
    ratio: float | None = None
    if size >= 1 and batches >= 2:
        means = [sum(flags[i * size : (i + 1) * size]) / size for i in range(batches)]
        centre = sum(means) / batches
        spread = math.sqrt(sum((m - centre) ** 2 for m in means) / (batches - 1))
        batch_mcse = spread / math.sqrt(batches)
        ratio = batch_mcse / mcse if mcse > 0 else None
    steps = sorted({max(1, round(total * (i + 1) / checkpoints)) for i in range(checkpoints)})
    running, trace, seen = 0, [], 0
    for step in steps:
        running += sum(flags[seen:step])
        seen = step
        trace.append({"replications": step, "frequency": running / step})
    return {
        "frequency": frequency,
        "mcse": mcse,
        "batches": batches if size >= 1 else 0,
        "batch_mcse": batch_mcse,
        "batch_to_binomial_ratio": ratio,
        "trace": trace,
    }
