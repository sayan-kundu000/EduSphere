import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  index,
} from 'drizzle-orm/pg-core';

export type UserRole = 'learner' | 'instructor' | 'course_author' | 'assessor' | 'administrator';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  role: text('role').$type<UserRole>().notNull().default('learner'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedById: uuid('replaced_by_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_refresh_tokens_user').on(t.userId)]
);

export const mediaAssets = pgTable('media_assets', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull().unique(),
  originalName: text('original_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256Checksum: text('sha256_checksum').notNull(),
  assetKind: text('asset_kind').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const courses = pgTable(
  'courses',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    subtitle: text('subtitle').notNull().default(''),
    description: text('description').notNull(),
    category: text('category').notNull(),
    level: text('level').notNull().default('beginner'),
    priceCents: integer('price_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    passingScorePercent: integer('passing_score_percent').notNull().default(70),
    status: text('status').notNull().default('draft'),
    currentVersion: integer('current_version').notNull().default(1),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    instructorId: uuid('instructor_id')
      .notNull()
      .references(() => users.id),
    prerequisiteCourseId: uuid('prerequisite_course_id'),
    sequentialLock: boolean('sequential_lock').notNull().default(true),
    thumbnailUrl: text('thumbnail_url').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_courses_status_category').on(t.status, t.category)]
);

export const courseVersions = pgTable(
  'course_versions',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    changeSummary: text('change_summary').notNull(),
    snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_course_version_number').on(t.courseId, t.versionNumber)]
);

export const topics = pgTable(
  'topics',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_topic_course_position').on(t.courseId, t.position)]
);

export const lessons = pgTable(
  'lessons',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    topicId: uuid('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    lessonType: text('lesson_type').notNull().default('reading'),
    contentMarkdown: text('content_markdown').notNull().default(''),
    videoAssetId: uuid('video_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    attachmentAssetId: uuid('attachment_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    durationSeconds: integer('duration_seconds').notNull().default(300),
    position: integer('position').notNull(),
    isRequired: boolean('is_required').notNull().default(true),
    isPreview: boolean('is_preview').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_lesson_topic_position').on(t.topicId, t.position),
    index('idx_lessons_course').on(t.courseId),
  ]
);

export const lessonPrerequisites = pgTable(
  'lesson_prerequisites',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    requiredLessonId: uuid('required_lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
  },
  (t) => [uniqueIndex('uq_lesson_prerequisite').on(t.lessonId, t.requiredLessonId)]
);

export const enrollments = pgTable(
  'enrollments',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('active'),
    progressPercent: integer('progress_percent').notNull().default(0),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('uq_enrollment_user_course').on(t.userId, t.courseId),
    index('idx_enrollments_course').on(t.courseId),
  ]
);

export const paymentTransactions = pgTable('payment_transactions', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  courseId: uuid('course_id')
    .notNull()
    .references(() => courses.id, { onDelete: 'cascade' }),
  enrollmentId: uuid('enrollment_id').references(() => enrollments.id, { onDelete: 'set null' }),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  provider: text('provider').notNull().default('sandbox_pay'),
  providerSessionId: text('provider_session_id').notNull().unique(),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull().default('pending'),
  webhookEventId: text('webhook_event_id').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonProgress = pgTable(
  'lesson_progress',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    watchedSeconds: integer('watched_seconds').notNull().default(0),
    status: text('status').notNull().default('not_started'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_lesson_progress_user_lesson').on(t.userId, t.lessonId),
    index('idx_lesson_progress_user_course').on(t.userId, t.courseId),
  ]
);

export interface QuestionSnapshot {
  id: string;
  prompt: string;
  question_type: 'single_choice' | 'multi_choice' | 'short_answer';
  options: string[];
  correct_answers: string[];
  points: number;
  partial_credit: boolean;
}

export const assessments = pgTable('assessments', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  courseId: uuid('course_id')
    .notNull()
    .references(() => courses.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').references(() => topics.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  maxAttempts: integer('max_attempts').notNull().default(3),
  timeLimitMinutes: integer('time_limit_minutes').notNull().default(30),
  passingScorePercent: integer('passing_score_percent').notNull().default(70),
  dueAt: timestamp('due_at', { withTimezone: true }),
  activeVersionNumber: integer('active_version_number').notNull().default(1),
  isRequiredForCertificate: boolean('is_required_for_certificate').notNull().default(true),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const assessmentVersions = pgTable(
  'assessment_versions',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    questionsSnapshot: jsonb('questions_snapshot').$type<QuestionSnapshot[]>().notNull(),
    totalPoints: integer('total_points').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [uniqueIndex('uq_assessment_version_number').on(t.assessmentId, t.versionNumber)]
);

export const assessmentAttempts = pgTable(
  'assessment_attempts',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    assessmentVersionId: uuid('assessment_version_id')
      .notNull()
      .references(() => assessmentVersions.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull(),
    idempotencyKey: text('idempotency_key').unique(),
    status: text('status').notNull().default('in_progress'),
    answersJson: jsonb('answers_json').$type<Record<string, string[] | string>>().notNull().default({}),
    scorePoints: integer('score_points').notNull().default(0),
    maxPoints: integer('max_points').notNull().default(100),
    scorePercent: integer('score_percent').notNull().default(0),
    passed: boolean('passed').notNull().default(false),
    gradingBreakdownJson: jsonb('grading_breakdown_json').$type<unknown[]>().notNull().default([]),
    feedback: text('feedback').notNull().default(''),
    gradedBy: uuid('graded_by').references(() => users.id),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    gradedAt: timestamp('graded_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('uq_attempt_number').on(t.assessmentId, t.userId, t.attemptNumber),
    index('idx_attempts_user_assessment').on(t.userId, t.assessmentId),
  ]
);

export interface RubricCriterionDef {
  criterion_id: string;
  title: string;
  description: string;
  max_points: number;
  weight: number;
}

export const assignments = pgTable('assignments', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  courseId: uuid('course_id')
    .notNull()
    .references(() => courses.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').references(() => topics.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  instructions: text('instructions').notNull(),
  maxPoints: integer('max_points').notNull().default(100),
  passingScorePercent: integer('passing_score_percent').notNull().default(70),
  dueAt: timestamp('due_at', { withTimezone: true }),
  allowLate: boolean('allow_late').notNull().default(true),
  rubricJson: jsonb('rubric_json').$type<RubricCriterionDef[]>().notNull(),
  isRequiredForCertificate: boolean('is_required_for_certificate').notNull().default(true),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const assignmentSubmissions = pgTable(
  'assignment_submissions',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    submissionNumber: integer('submission_number').notNull().default(1),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    contentText: text('content_text').notNull().default(''),
    submissionUrl: text('submission_url'),
    attachmentAssetId: uuid('attachment_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    isLate: boolean('is_late').notNull().default(false),
    status: text('status').notNull().default('submitted'),
    scorePoints: integer('score_points'),
    scorePercent: integer('score_percent'),
    passed: boolean('passed').notNull().default(false),
    rubricScoresJson: jsonb('rubric_scores_json').$type<unknown[]>().notNull().default([]),
    feedback: text('feedback').notNull().default(''),
    gradedBy: uuid('graded_by').references(() => users.id),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    gradedAt: timestamp('graded_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('uq_submission_number').on(t.assignmentId, t.userId, t.submissionNumber),
    index('idx_submissions_status').on(t.status, t.courseId),
  ]
);

export const certificates = pgTable(
  'certificates',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    verificationCode: text('verification_code').notNull().unique(),
    signatureHmac: text('signature_hmac').notNull(),
    finalScorePercent: integer('final_score_percent').notNull(),
    status: text('status').notNull().default('issued'),
    revocationReason: text('revocation_reason'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('uq_certificate_user_course').on(t.userId, t.courseId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull().default('in_app'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    deliveryStatus: text('delivery_status').notNull().default('delivered'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_notifications_user_read').on(t.userId, t.isRead)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: text('actor_role'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    requestId: text('request_id'),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_audit_logs_resource').on(t.resourceType, t.resourceId)]
);

export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    jobName: text('job_name').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    lastError: text('last_error'),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_background_jobs_status_next').on(t.status, t.nextRunAt)]
);
