"""Transparent rule-based learning analytics and synthetic cohort generator (Assessment 06)."""

from __future__ import annotations

import random
from statistics import mean, median
from typing import Any

from app.schemas import AtRiskRequest, CourseAnalyticsInput, LearnerRecord


def compute_course_completion_summary(data: CourseAnalyticsInput) -> dict[str, Any]:
    """Summarize course completion, average score, and lesson velocity."""
    total = len(data.records)
    if total == 0:
        return {
            "course_id": data.course_id,
            "course_title": data.course_title,
            "total_learners": 0,
            "completed_learners": 0,
            "completion_rate_percent": 0.0,
            "average_progress_percent": 0.0,
            "average_assessment_percent": 0.0,
            "certificates_issued": 0,
        }

    completed = sum(1 for r in data.records if r.progress_percent >= 100)
    certs = sum(1 for r in data.records if r.certificate_issued)
    return {
        "course_id": data.course_id,
        "course_title": data.course_title,
        "total_learners": total,
        "completed_learners": completed,
        "completion_rate_percent": round((completed / total) * 100.0, 2),
        "average_progress_percent": round(mean(r.progress_percent for r in data.records), 2),
        "average_assessment_percent": round(mean(r.avg_assessment_percent for r in data.records), 2),
        "certificates_issued": certs,
    }


def compute_learner_progress_report(record: LearnerRecord) -> dict[str, Any]:
    """Produce a clear learner-level progress breakdown and pacing status."""
    completion_ratio = round((record.completed_lessons / record.total_lessons) * 100.0, 2)
    pacing_status = "on_track"
    if record.days_since_last_activity >= 14 or record.missed_deadlines >= 2:
        pacing_status = "critical"
    elif record.days_since_last_activity >= 7 or record.avg_assessment_percent < 70.0:
        pacing_status = "needs_attention"

    return {
        "learner_id": record.learner_id,
        "learner_name": record.learner_name,
        "course_id": record.course_id,
        "course_title": record.course_title,
        "progress_percent": record.progress_percent,
        "lesson_ratio_percent": completion_ratio,
        "avg_assessment_percent": record.avg_assessment_percent,
        "missed_deadlines": record.missed_deadlines,
        "days_since_last_activity": record.days_since_last_activity,
        "pacing_status": pacing_status,
        "certificate_issued": record.certificate_issued,
    }


def compute_cohort_performance(records: list[LearnerRecord]) -> dict[str, Any]:
    """Compute cohort-wide distributions across courses without opaque black-box models."""
    if not records:
        return {"total_enrollments": 0, "courses": [], "score_distribution": {}}

    scores = [r.avg_assessment_percent for r in records]
    progresses = [r.progress_percent for r in records]
    by_course: dict[str, list[LearnerRecord]] = {}
    for rec in records:
        by_course.setdefault(rec.course_id, []).append(rec)

    course_summaries = [
        compute_course_completion_summary(
            CourseAnalyticsInput(
                course_id=cid,
                course_title=recs[0].course_title,
                records=recs,
            )
        )
        for cid, recs in by_course.items()
    ]

    buckets = {
        "90_100": sum(1 for s in scores if s >= 90),
        "75_89": sum(1 for s in scores if 75 <= s < 90),
        "60_74": sum(1 for s in scores if 60 <= s < 75),
        "below_60": sum(1 for s in scores if s < 60),
    }

    return {
        "total_enrollments": len(records),
        "mean_score_percent": round(mean(scores), 2),
        "median_score_percent": round(median(scores), 2),
        "mean_progress_percent": round(mean(progresses), 2),
        "score_distribution": buckets,
        "courses": course_summaries,
    }


def evaluate_at_risk_learners(payload: AtRiskRequest) -> dict[str, Any]:
    """Evaluate at-risk learners using deterministic, explainable weighted rules.

    Rule weights (0-100 risk score):
    - Inactivity >= threshold days: +35 pts (or +50 if >= 2x threshold)
    - Assessment score < low_score_threshold: +30 pts
    - Missed deadlines >= 1: +15 pts per missed deadline (capped at 30)
    - Progress < 30% while inactive: +15 pts
    """
    evaluated: list[dict[str, Any]] = []
    for rec in payload.records:
        if rec.progress_percent >= 100 and rec.certificate_issued:
            continue

        risk_points = 0
        reasons: list[str] = []

        if rec.days_since_last_activity >= payload.inactivity_threshold_days * 2:
            risk_points += 50
            reasons.append(f"Inactive for {rec.days_since_last_activity} days (severe)")
        elif rec.days_since_last_activity >= payload.inactivity_threshold_days:
            risk_points += 35
            reasons.append(f"Inactive for {rec.days_since_last_activity} days")

        if rec.avg_assessment_percent < payload.low_score_threshold:
            risk_points += 30
            reasons.append(f"Average assessment score {rec.avg_assessment_percent}% below {payload.low_score_threshold}%")

        if rec.missed_deadlines > 0:
            deadline_pts = min(30, rec.missed_deadlines * 15)
            risk_points += deadline_pts
            reasons.append(f"Missed {rec.missed_deadlines} deadline(s)")

        if rec.progress_percent < 30 and rec.days_since_last_activity >= 5:
            risk_points += 15
            reasons.append(f"Low progress ({rec.progress_percent}%) with stalled momentum")

        risk_score = min(100, risk_points)
        risk_tier = "high" if risk_score >= 60 else ("medium" if risk_score >= 30 else "low")
        if risk_tier in {"high", "medium"}:
            evaluated.append(
                {
                    "learner_id": rec.learner_id,
                    "learner_name": rec.learner_name,
                    "course_id": rec.course_id,
                    "course_title": rec.course_title,
                    "risk_score": risk_score,
                    "risk_tier": risk_tier,
                    "reasons": reasons,
                }
            )

    evaluated.sort(key=lambda item: item["risk_score"], reverse=True)
    return {
        "evaluated_count": len(payload.records),
        "at_risk_count": len(evaluated),
        "high_risk_count": sum(1 for e in evaluated if e["risk_tier"] == "high"),
        "medium_risk_count": sum(1 for e in evaluated if e["risk_tier"] == "medium"),
        "rules_summary": {
            "inactivity_threshold_days": payload.inactivity_threshold_days,
            "low_score_threshold": payload.low_score_threshold,
            "tiers": {"high": ">=60", "medium": "30-59", "low": "<30"},
        },
        "learners": evaluated,
    }


def generate_synthetic_cohort(size: int = 30, seed: int = 42) -> list[LearnerRecord]:
    """Generate deterministic synthetic learner telemetry records for demos, testing, and benchmarking."""
    rng = random.Random(seed)
    courses = [
        ("course-cloud-101", "Distributed Cloud Engineering"),
        ("course-sec-202", "Application Security & RBAC"),
        ("course-data-303", "PostgreSQL Performance & Data Modeling"),
    ]
    records: list[LearnerRecord] = []
    for i in range(1, size + 1):
        cid, ctitle = courses[i % len(courses)]
        total_lessons = 10
        completed_lessons = rng.randint(0, total_lessons)
        progress = round((completed_lessons / total_lessons) * 100)
        avg_score = round(rng.uniform(42.0, 98.5), 1)
        missed = rng.choices([0, 1, 2, 3], weights=[55, 25, 12, 8])[0]
        inactive_days = rng.choices([1, 3, 8, 16], weights=[45, 25, 18, 12])[0]
        cert = progress == 100 and avg_score >= 70.0
        records.append(
            LearnerRecord(
                learner_id=f"syn-learner-{i:03d}",
                learner_name=f"Synthetic Learner {i}",
                course_id=cid,
                course_title=ctitle,
                progress_percent=progress,
                avg_assessment_percent=avg_score,
                missed_deadlines=missed,
                days_since_last_activity=inactive_days,
                completed_lessons=completed_lessons,
                total_lessons=total_lessons,
                certificate_issued=cert,
            )
        )
    return records
