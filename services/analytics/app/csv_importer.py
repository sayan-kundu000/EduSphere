"""Validated CSV bulk importer for EduSphere question banks and learner roster enrollments."""

from __future__ import annotations

import csv
import io
from typing import Any

REQUIRED_QUESTION_COLUMNS = {"prompt", "question_type", "options", "correct_answers", "points"}
ALLOWED_Q_TYPES = {"single_choice", "multi_choice", "short_answer"}


def parse_question_bank_csv(csv_text: str) -> dict[str, Any]:
    """Validate and normalize a CSV question bank import without silently dropping invalid rows."""
    if not csv_text or not csv_text.strip():
        raise ValueError("CSV payload is empty.")

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    headers = set(reader.fieldnames or [])
    missing_cols = sorted(REQUIRED_QUESTION_COLUMNS.difference(headers))
    if missing_cols:
        raise ValueError(f"Missing required CSV columns: {', '.join(missing_cols)}")

    valid_rows: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []

    for idx, row in enumerate(reader, start=2):
        prompt = (row.get("prompt") or "").strip()
        q_type = (row.get("question_type") or "").strip()
        options_raw = (row.get("options") or "").strip()
        answers_raw = (row.get("correct_answers") or "").strip()
        points_raw = (row.get("points") or "").strip()

        row_errors: list[str] = []
        if not prompt:
            row_errors.append("prompt is required")
        if q_type not in ALLOWED_Q_TYPES:
            row_errors.append(f"invalid question_type '{q_type}'")

        options = [opt.strip() for opt in options_raw.split("|") if opt.strip()] if options_raw else []
        correct = [ans.strip() for ans in answers_raw.split("|") if ans.strip()] if answers_raw else []

        if q_type in {"single_choice", "multi_choice"}:
            if len(options) < 2:
                row_errors.append("at least 2 pipe-delimited options required")
            if not correct:
                row_errors.append("correct_answers is required for choice questions")
            elif not set(correct).issubset(set(options)):
                row_errors.append("correct_answers must match listed options")

        try:
            points = int(points_raw)
            if points <= 0 or points > 1000:
                row_errors.append("points must be between 1 and 1000")
        except ValueError:
            row_errors.append("points must be an integer")
            points = 0

        if row_errors:
            errors.append({"line": idx, "errors": row_errors})
        else:
            valid_rows.append(
                {
                    "prompt": prompt,
                    "question_type": q_type,
                    "options": options,
                    "correct_answers": correct,
                    "points": points,
                    "partial_credit": str(row.get("partial_credit") or "").lower() == "true",
                }
            )

    return {
        "total_rows": len(valid_rows) + len(errors),
        "valid_count": len(valid_rows),
        "error_count": len(errors),
        "valid_questions": valid_rows,
        "errors": errors,
    }
