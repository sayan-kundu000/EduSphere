"""Performance and correctness benchmark for EduSphere grading & analytics utilities (Assessment 05/06)."""

from __future__ import annotations

import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from app.analytics_engine import evaluate_at_risk_learners, generate_synthetic_cohort
from app.grading import grade_assessment_deterministic
from app.schemas import AtRiskRequest, GradeAssessmentRequest, QuestionDefinition


def run_benchmark() -> dict[str, float | int]:
    questions = [
        QuestionDefinition(
            id=f"q-{i}",
            prompt=f"Question {i}",
            question_type="single_choice" if i % 2 == 0 else "multi_choice",
            options=["A", "B", "C", "D"],
            correct_answers=["A"] if i % 2 == 0 else ["A", "C"],
            points=10,
            partial_credit=(i % 2 == 1),
        )
        for i in range(25)
    ]
    answers = {f"q-{i}": (["A"] if i % 2 == 0 else ["A", "C"]) for i in range(25)}

    start_grade = time.perf_counter()
    for idx in range(500):
        res = grade_assessment_deterministic(
            GradeAssessmentRequest(
                assessment_id="bench-assess",
                attempt_id=f"att-{idx}",
                passing_score_percent=70,
                questions=questions,
                submitted_answers=answers,
            )
        )
        assert res.score_percent == 100
        assert res.passed is True
    grade_ms = (time.perf_counter() - start_grade) * 1000.0

    cohort = generate_synthetic_cohort(size=500, seed=99)
    start_risk = time.perf_counter()
    risk_result = evaluate_at_risk_learners(AtRiskRequest(records=cohort))
    risk_ms = (time.perf_counter() - start_risk) * 1000.0
    assert risk_result["evaluated_count"] == 500

    return {
        "graded_attempts": 500,
        "questions_per_attempt": 25,
        "grading_total_ms": round(grade_ms, 2),
        "cohort_size": 500,
        "at_risk_eval_ms": round(risk_ms, 2),
    }


if __name__ == "__main__":
    print(run_benchmark())
