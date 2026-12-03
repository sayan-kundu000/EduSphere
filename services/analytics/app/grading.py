"""Deterministic grading, rubric aggregation, assignment metadata, and certificate payload engine."""

from __future__ import annotations

import hashlib
import hmac
import math
import re
from datetime import UTC

from app.schemas import (
    AggregateRubricRequest,
    AggregateRubricResponse,
    AssignmentMetadataRequest,
    AssignmentMetadataResponse,
    CertificatePrepRequest,
    CertificatePrepResponse,
    GradeAssessmentRequest,
    GradeAssessmentResponse,
    QuestionGradeBreakdown,
)

ALLOWED_UPLOAD_MIMES = {
    "application/pdf",
    "text/plain",
    "text/markdown",
    "application/zip",
    "application/json",
    "image/png",
    "image/jpeg",
}


def _normalize_answers(raw: list[str] | str | None) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        stripped = raw.strip()
        return [stripped] if stripped else []
    return [item.strip() for item in raw if isinstance(item, str) and item.strip()]


def grade_assessment_deterministic(payload: GradeAssessmentRequest) -> GradeAssessmentResponse:
    """Grade MCQ and multi-select questions using integer basis points (100 = 1.0 pt) to prevent float drift."""
    total_max_points = sum(q.points for q in payload.questions)
    total_awarded_basis = 0
    requires_manual_review = False
    breakdown: list[QuestionGradeBreakdown] = []

    for q in payload.questions:
        ans = _normalize_answers(payload.submitted_answers.get(q.id))
        expected = [c.strip() for c in q.correct_answers if c.strip()]

        if q.question_type == "short_answer":
            requires_manual_review = True
            breakdown.append(
                QuestionGradeBreakdown(
                    question_id=q.id,
                    question_type=q.question_type,
                    awarded_points_basis=0,
                    awarded_points=0.0,
                    max_points=q.points,
                    is_correct=None,
                    requires_manual_review=True,
                    feedback="Queued for assessor rubric evaluation.",
                )
            )
            continue

        if q.question_type == "single_choice":
            is_correct = len(ans) == 1 and len(expected) >= 1 and ans[0].lower() == expected[0].lower()
            basis = q.points * 100 if is_correct else 0
            total_awarded_basis += basis
            breakdown.append(
                QuestionGradeBreakdown(
                    question_id=q.id,
                    question_type=q.question_type,
                    awarded_points_basis=basis,
                    awarded_points=round(basis / 100.0, 2),
                    max_points=q.points,
                    is_correct=is_correct,
                    requires_manual_review=False,
                    feedback="Correct choice selected." if is_correct else "Incorrect choice selected.",
                )
            )
            continue

        # Multi-choice deterministic scoring
        ans_set = {a.lower() for a in ans}
        exp_set = {e.lower() for e in expected}
        if not exp_set:
            raise ValueError(f"Question {q.id} has no expected answers configured.")

        if ans_set == exp_set:
            basis = q.points * 100
            is_correct = True
            feedback = "All correct options selected."
        elif q.partial_credit and ans_set:
            correct_hits = len(ans_set.intersection(exp_set))
            wrong_hits = len(ans_set.difference(exp_set))
            net_hits = max(0, correct_hits - wrong_hits)
            basis = (q.points * 100 * net_hits) // len(exp_set)
            is_correct = False
            feedback = f"Partial credit applied: {correct_hits} correct, {wrong_hits} incorrect."
        else:
            basis = 0
            is_correct = False
            feedback = "Selected option set did not match answer key."

        total_awarded_basis += basis
        breakdown.append(
            QuestionGradeBreakdown(
                question_id=q.id,
                question_type=q.question_type,
                awarded_points_basis=basis,
                awarded_points=round(basis / 100.0, 2),
                max_points=q.points,
                is_correct=is_correct,
                requires_manual_review=False,
                feedback=feedback,
            )
        )

    score_points = round(total_awarded_basis / 100.0)
    score_percent = round((total_awarded_basis / (total_max_points * 100)) * 100) if total_max_points > 0 else 0
    passed = (not requires_manual_review) and (score_percent >= payload.passing_score_percent)
    grading_state = "pending_review" if requires_manual_review else "auto_graded"

    return GradeAssessmentResponse(
        assessment_id=payload.assessment_id,
        attempt_id=payload.attempt_id,
        score_points=score_points,
        max_points=total_max_points,
        score_percent=score_percent,
        passed=passed,
        requires_manual_review=requires_manual_review,
        grading_state=grading_state,
        breakdown=breakdown,
    )


def aggregate_rubric_scores(payload: AggregateRubricRequest) -> AggregateRubricResponse:
    """Validate and aggregate assessor rubric criterion scores with weighted percentage calculation."""
    criteria_map = {c.criterion_id: c for c in payload.criteria}
    score_map = {s.criterion_id: s for s in payload.scores}

    missing = [cid for cid in criteria_map if cid not in score_map]
    if missing:
        raise ValueError(f"Missing rubric scores for criteria: {', '.join(missing)}")

    unknown = [sid for sid in score_map if sid not in criteria_map]
    if unknown:
        raise ValueError(f"Unknown rubric criterion IDs supplied: {', '.join(unknown)}")

    total_awarded = 0
    total_max = 0
    weighted_sum = 0.0
    weight_total = 0.0
    results: list[dict[str, object]] = []

    for cid, crit in criteria_map.items():
        entry = score_map[cid]
        if entry.awarded_points > crit.max_points:
            raise ValueError(
                f"Criterion {cid} awarded_points ({entry.awarded_points}) exceeds max_points ({crit.max_points})."
            )
        total_awarded += entry.awarded_points
        total_max += crit.max_points
        ratio = entry.awarded_points / crit.max_points
        weighted_sum += ratio * crit.weight
        weight_total += crit.weight
        results.append(
            {
                "criterion_id": cid,
                "title": crit.title,
                "awarded_points": entry.awarded_points,
                "max_points": crit.max_points,
                "weight": crit.weight,
                "comment": entry.comment,
            }
        )

    weighted_percent = round((weighted_sum / weight_total) * 100) if weight_total > 0 else 0
    return AggregateRubricResponse(
        assignment_id=payload.assignment_id,
        submission_id=payload.submission_id,
        total_awarded_points=total_awarded,
        total_max_points=total_max,
        weighted_percent=weighted_percent,
        passed=weighted_percent >= payload.passing_score_percent,
        criterion_results=results,
    )


def process_assignment_metadata(payload: AssignmentMetadataRequest) -> AssignmentMetadataResponse:
    """Extract deterministic metadata, checksums, and late/safety flags from an assignment submission."""
    text = payload.content_text or ""
    words = re.findall(r"\b\w+\b", text)
    word_count = len(words)
    char_count = len(text)
    line_count = len(text.splitlines()) if text else 0
    est_minutes = round(max(0.1, word_count / 200.0), 2) if word_count > 0 else 0.0
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()

    flags: list[str] = []
    has_safe_attachment = True
    if payload.attachment_mime and payload.attachment_mime not in ALLOWED_UPLOAD_MIMES:
        has_safe_attachment = False
        flags.append(f"disallowed_mime:{payload.attachment_mime}")
    if payload.attachment_size_bytes is not None and payload.attachment_size_bytes > 25 * 1024 * 1024:
        has_safe_attachment = False
        flags.append("attachment_exceeds_25mb")

    is_late = False
    if payload.submitted_at and payload.due_at:
        sub_utc = payload.submitted_at.replace(tzinfo=UTC) if payload.submitted_at.tzinfo is None else payload.submitted_at
        due_utc = payload.due_at.replace(tzinfo=UTC) if payload.due_at.tzinfo is None else payload.due_at
        if sub_utc > due_utc:
            is_late = True
            flags.append("submitted_after_deadline")

    if word_count == 0 and not payload.submission_url and not payload.attachment_name:
        flags.append("empty_submission_content")

    return AssignmentMetadataResponse(
        submission_id=payload.submission_id,
        word_count=word_count,
        character_count=char_count,
        line_count=line_count,
        estimated_reading_minutes=est_minutes,
        content_sha256=digest,
        has_external_url=bool(payload.submission_url),
        has_safe_attachment=has_safe_attachment,
        is_late=is_late,
        flags=flags,
    )


def prepare_certificate_payload(payload: CertificatePrepRequest) -> CertificatePrepResponse:
    """Verify strict eligibility criteria and compute deterministic HMAC-SHA256 certificate digest."""
    reasons: list[str] = []
    if payload.completion_percent < 100:
        reasons.append(f"Course progress is {payload.completion_percent}% (must be 100%).")
    if payload.assessment_score_percent < payload.passing_threshold:
        reasons.append(
            f"Assessment score {payload.assessment_score_percent}% is below required {payload.passing_threshold}%."
        )
    if payload.assignment_score_percent < payload.passing_threshold:
        reasons.append(
            f"Assignment score {payload.assignment_score_percent}% is below required {payload.passing_threshold}%."
        )

    final_score = math.floor((payload.assessment_score_percent + payload.assignment_score_percent) / 2)
    if reasons:
        return CertificatePrepResponse(
            eligible=False,
            reasons=reasons,
            final_score_percent=final_score,
            verification_code=None,
            signature_hmac=None,
            issued_payload=None,
        )

    canonical = f"{payload.user_id}:{payload.course_id}:{final_score}"
    signature = hmac.new(payload.signing_secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    verification_code = f"EDU-{signature[:12].upper()}"

    return CertificatePrepResponse(
        eligible=True,
        reasons=[],
        final_score_percent=final_score,
        verification_code=verification_code,
        signature_hmac=signature,
        issued_payload={
            "user_id": payload.user_id,
            "learner_name": payload.learner_name,
            "course_id": payload.course_id,
            "course_title": payload.course_title,
            "final_score_percent": final_score,
            "verification_code": verification_code,
            "signature_hmac": signature,
        },
    )
