"""Pydantic v2 contracts for EduSphere Python grading, CSV ingestion, and learning analytics."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class QuestionDefinition(BaseModel):
    id: str = Field(..., min_length=1)
    prompt: str = Field(..., min_length=1)
    question_type: Literal["single_choice", "multi_choice", "short_answer"]
    options: list[str] = Field(default_factory=list)
    correct_answers: list[str] = Field(default_factory=list)
    points: int = Field(..., gt=0, le=1000)
    partial_credit: bool = False


class GradeAssessmentRequest(BaseModel):
    assessment_id: str = Field(..., min_length=1)
    attempt_id: str = Field(..., min_length=1)
    passing_score_percent: int = Field(70, ge=1, le=100)
    questions: list[QuestionDefinition] = Field(..., min_length=1)
    submitted_answers: dict[str, list[str] | str] = Field(default_factory=dict)


class QuestionGradeBreakdown(BaseModel):
    question_id: str
    question_type: str
    awarded_points_basis: int  # integer basis points (100 = 1.00 pt) to eliminate float drift
    awarded_points: float
    max_points: int
    is_correct: bool | None
    requires_manual_review: bool
    feedback: str


class GradeAssessmentResponse(BaseModel):
    assessment_id: str
    attempt_id: str
    score_points: int
    max_points: int
    score_percent: int
    passed: bool
    requires_manual_review: bool
    grading_state: Literal["auto_graded", "pending_review"]
    breakdown: list[QuestionGradeBreakdown]


class RubricCriterion(BaseModel):
    criterion_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    max_points: int = Field(..., gt=0, le=500)
    weight: float = Field(1.0, gt=0.0, le=10.0)


class RubricScoreEntry(BaseModel):
    criterion_id: str = Field(..., min_length=1)
    awarded_points: int = Field(..., ge=0, le=500)
    comment: str = ""


class AggregateRubricRequest(BaseModel):
    assignment_id: str
    submission_id: str
    passing_score_percent: int = Field(70, ge=1, le=100)
    criteria: list[RubricCriterion] = Field(..., min_length=1)
    scores: list[RubricScoreEntry] = Field(..., min_length=1)


class AggregateRubricResponse(BaseModel):
    assignment_id: str
    submission_id: str
    total_awarded_points: int
    total_max_points: int
    weighted_percent: int
    passed: bool
    criterion_results: list[dict[str, Any]]


class AssignmentMetadataRequest(BaseModel):
    submission_id: str = Field(..., min_length=1)
    content_text: str = ""
    submission_url: str | None = None
    attachment_name: str | None = None
    attachment_mime: str | None = None
    attachment_size_bytes: int | None = Field(default=None, ge=0)
    submitted_at: datetime | None = None
    due_at: datetime | None = None

    @field_validator("submission_url")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        if value and not value.startswith(("http://", "https://")):
            raise ValueError("submission_url must start with http:// or https://")
        return value


class AssignmentMetadataResponse(BaseModel):
    submission_id: str
    word_count: int
    character_count: int
    line_count: int
    estimated_reading_minutes: float
    content_sha256: str
    has_external_url: bool
    has_safe_attachment: bool
    is_late: bool
    flags: list[str]


class CertificatePrepRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    learner_name: str = Field(..., min_length=1)
    course_id: str = Field(..., min_length=1)
    course_title: str = Field(..., min_length=1)
    completion_percent: int = Field(..., ge=0, le=100)
    assessment_score_percent: int = Field(..., ge=0, le=100)
    assignment_score_percent: int = Field(..., ge=0, le=100)
    passing_threshold: int = Field(70, ge=1, le=100)
    signing_secret: str = Field(..., min_length=8)


class CertificatePrepResponse(BaseModel):
    eligible: bool
    reasons: list[str]
    final_score_percent: int
    verification_code: str | None
    signature_hmac: str | None
    issued_payload: dict[str, Any] | None


class LearnerRecord(BaseModel):
    learner_id: str
    learner_name: str
    course_id: str
    course_title: str
    progress_percent: int = Field(..., ge=0, le=100)
    avg_assessment_percent: float = Field(..., ge=0.0, le=100.0)
    missed_deadlines: int = Field(0, ge=0)
    days_since_last_activity: int = Field(0, ge=0)
    completed_lessons: int = Field(0, ge=0)
    total_lessons: int = Field(1, ge=1)
    certificate_issued: bool = False


class CourseAnalyticsInput(BaseModel):
    course_id: str
    course_title: str
    records: list[LearnerRecord] = Field(default_factory=list)


class AtRiskRequest(BaseModel):
    records: list[LearnerRecord] = Field(..., min_length=1)
    inactivity_threshold_days: int = Field(7, ge=1, le=90)
    low_score_threshold: float = Field(60.0, ge=0.0, le=100.0)
