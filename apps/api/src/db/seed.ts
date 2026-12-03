import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { closeDb, getDb } from './index.js';
import { runMigrations } from './migrate.js';
import {
  assessments,
  assessmentVersions,
  assignments,
  auditLogs,
  courses,
  courseVersions,
  enrollments,
  lessonPrerequisites,
  lessonProgress,
  lessons,
  mediaAssets,
  notifications,
  topics,
  users,
} from './schema.js';

export const SEED_IDS = {
  users: {
    learner1: '11111111-1111-4111-8111-111111111101',
    learner2: '11111111-1111-4111-8111-111111111102',
    instructor: '11111111-1111-4111-8111-111111111103',
    author: '11111111-1111-4111-8111-111111111104',
    assessor: '11111111-1111-4111-8111-111111111105',
    admin: '11111111-1111-4111-8111-111111111106',
  },
  courses: {
    cloud101: '22222222-2222-4222-8222-222222222201',
    sec202: '22222222-2222-4222-8222-222222222202',
    data303: '22222222-2222-4222-8222-222222222203',
  },
  topics: {
    cloudT1: '33333333-3333-4333-8333-333333333301',
    cloudT2: '33333333-3333-4333-8333-333333333302',
    secT1: '33333333-3333-4333-8333-333333333303',
    dataT1: '33333333-3333-4333-8333-333333333304',
  },
  lessons: {
    cloudL1: '44444444-4444-4444-8444-444444444401',
    cloudL2: '44444444-4444-4444-8444-444444444402',
    cloudL3: '44444444-4444-4444-8444-444444444403',
    secL1: '44444444-4444-4444-8444-444444444404',
    secL2: '44444444-4444-4444-8444-444444444405',
    dataL1: '44444444-4444-4444-8444-444444444406',
  },
  assessments: {
    cloudQuiz: '55555555-5555-4555-8555-555555555501',
    secQuiz: '55555555-5555-4555-8555-555555555502',
  },
  assessmentVersions: {
    cloudQuizV1: '56565656-5656-4565-8565-565656565501',
    secQuizV1: '56565656-5656-4565-8565-565656565502',
  },
  assignments: {
    cloudProject: '66666666-6666-4666-8666-666666666601',
    secAudit: '66666666-6666-4666-8666-666666666602',
  },
  assets: {
    sampleGuide: '77777777-7777-4777-8777-777777777701',
    sampleVideo: '77777777-7777-4777-8777-777777777702',
  },
};

function ensureSampleStorageFiles(): { guideChecksum: string; guideSize: number; videoChecksum: string; videoSize: number } {
  const storageDir = path.resolve(env.STORAGE_LOCAL_DIR);
  const attachDir = path.join(storageDir, 'attachments');
  const videoDir = path.join(storageDir, 'videos');
  fs.mkdirSync(attachDir, { recursive: true });
  fs.mkdirSync(videoDir, { recursive: true });

  const guidePath = path.join(attachDir, 'cloud-architecture-study-guide.md');
  const guideContent = Buffer.from(
    [
      '# EduSphere Cloud Engineering Study Guide',
      '',
      '## Key Concepts',
      '1. Service Boundaries: Next.js handles UI, Express handles domain state, FastAPI handles grading and analytics.',
      '2. PostgreSQL Concurrency: Always use transactions and FOR UPDATE row locks for attempt limits.',
      '3. Idempotency: Payment webhooks and submissions carry idempotency keys to avoid duplicates.',
      '',
    ].join('\n'),
    'utf-8'
  );
  fs.writeFileSync(guidePath, guideContent);

  const videoPath = path.join(videoDir, 'cloud-intro.mp4');
  // Create a minimal valid MP4 container placeholder if a rendered MP4 does not exist yet.
  if (!fs.existsSync(videoPath) || fs.statSync(videoPath).size < 64) {
    // Minimal ftyp + moov + mdat MP4 bytes for deterministic streaming tests; replaced with rich video when ffmpeg runs.
    const minimalMp4 = Buffer.from(
      '00000018667479706d703432000000006d70343269736f6d000000086d646174',
      'hex'
    );
    fs.writeFileSync(videoPath, minimalMp4);
  }
  const videoBytes = fs.readFileSync(videoPath);

  return {
    guideChecksum: crypto.createHash('sha256').update(guideContent).digest('hex'),
    guideSize: guideContent.length,
    videoChecksum: crypto.createHash('sha256').update(videoBytes).digest('hex'),
    videoSize: videoBytes.length,
  };
}

export async function seedDatabase(): Promise<void> {
  await runMigrations();
  const db = await getDb();

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.id, SEED_IDS.users.admin));
  if (existing.length > 0) {
    logger.info('seed_skipped_already_exists');
    return;
  }

  const passwordHash = await bcrypt.hash('Password123!', 10);
  const files = ensureSampleStorageFiles();
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const twoWeeks = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  await db.insert(users).values([
    { id: SEED_IDS.users.learner1, email: 'learner@edusphere.dev', passwordHash, fullName: 'Aarav Patel', role: 'learner' },
    { id: SEED_IDS.users.learner2, email: 'learner2@edusphere.dev', passwordHash, fullName: 'Maya Lin', role: 'learner' },
    { id: SEED_IDS.users.instructor, email: 'instructor@edusphere.dev', passwordHash, fullName: 'Dr. Rohan Verma', role: 'instructor' },
    { id: SEED_IDS.users.author, email: 'author@edusphere.dev', passwordHash, fullName: 'Elena Vance', role: 'course_author' },
    { id: SEED_IDS.users.assessor, email: 'assessor@edusphere.dev', passwordHash, fullName: 'Marcus Reid', role: 'assessor' },
    { id: SEED_IDS.users.admin, email: 'admin@edusphere.dev', passwordHash, fullName: 'Sayan Kundu', role: 'administrator' },
  ]);

  await db.insert(mediaAssets).values([
    {
      id: SEED_IDS.assets.sampleGuide,
      ownerId: SEED_IDS.users.author,
      storageKey: 'attachments/cloud-architecture-study-guide.md',
      originalName: 'cloud-architecture-study-guide.md',
      mimeType: 'text/markdown',
      sizeBytes: files.guideSize,
      sha256Checksum: files.guideChecksum,
      assetKind: 'attachment',
    },
    {
      id: SEED_IDS.assets.sampleVideo,
      ownerId: SEED_IDS.users.instructor,
      storageKey: 'videos/cloud-intro.mp4',
      originalName: 'cloud-intro.mp4',
      mimeType: 'video/mp4',
      sizeBytes: files.videoSize,
      sha256Checksum: files.videoChecksum,
      assetKind: 'video',
    },
  ]);

  await db.insert(courses).values([
    {
      id: SEED_IDS.courses.cloud101,
      slug: 'distributed-cloud-engineering',
      title: 'Distributed Cloud Engineering',
      subtitle: 'Master resilient APIs, PostgreSQL transactions, queues, and container deployments',
      description:
        'A hands-on advanced engineering track covering modular backends, database concurrency control, asynchronous workers, and production observability.',
      category: 'Cloud Architecture',
      level: 'intermediate',
      priceCents: 0,
      passingScorePercent: 70,
      status: 'published',
      currentVersion: 1,
      ownerId: SEED_IDS.users.author,
      instructorId: SEED_IDS.users.instructor,
      sequentialLock: true,
    },
    {
      id: SEED_IDS.courses.sec202,
      slug: 'application-security-and-rbac',
      title: 'Application Security & Server-Side Authorization',
      subtitle: 'Prevent privilege escalation, replay attacks, and state tampering in web platforms',
      description:
        'Deep dive into JWT refresh rotation, resource-level ownership checks, webhook HMAC verification, and idempotent payment processing.',
      category: 'Security',
      level: 'advanced',
      priceCents: 4900,
      passingScorePercent: 75,
      status: 'published',
      currentVersion: 1,
      ownerId: SEED_IDS.users.author,
      instructorId: SEED_IDS.users.instructor,
      sequentialLock: true,
    },
    {
      id: SEED_IDS.courses.data303,
      slug: 'postgresql-data-modeling-mastery',
      title: 'PostgreSQL Data Modeling & Query Performance',
      subtitle: 'Design normalized schemas, constraints, composite indexes, and row locks',
      description:
        'Learn how relational constraints and transaction boundaries guarantee data integrity across high-concurrency learning and SaaS systems.',
      category: 'Databases',
      level: 'advanced',
      priceCents: 2900,
      passingScorePercent: 70,
      status: 'published',
      currentVersion: 1,
      ownerId: SEED_IDS.users.author,
      instructorId: SEED_IDS.users.instructor,
      prerequisiteCourseId: SEED_IDS.courses.cloud101,
      sequentialLock: true,
    },
  ]);

  await db.insert(courseVersions).values([
    {
      id: crypto.randomUUID(),
      courseId: SEED_IDS.courses.cloud101,
      versionNumber: 1,
      changeSummary: 'Initial published curriculum with 2 topics, 3 lessons, assessment, and capstone lab.',
      snapshotJson: { title: 'Distributed Cloud Engineering', lessons: 3, passingScorePercent: 70 },
      createdBy: SEED_IDS.users.author,
    },
    {
      id: crypto.randomUUID(),
      courseId: SEED_IDS.courses.sec202,
      versionNumber: 1,
      changeSummary: 'Initial published security track with RBAC and webhook verification labs.',
      snapshotJson: { title: 'Application Security & Server-Side Authorization', lessons: 2, passingScorePercent: 75 },
      createdBy: SEED_IDS.users.author,
    },
  ]);

  await db.insert(topics).values([
    {
      id: SEED_IDS.topics.cloudT1,
      courseId: SEED_IDS.courses.cloud101,
      title: 'Module 1: Service Boundaries & Resilient Storage',
      summary: 'Learn how web portals, REST APIs, and Python workers divide ownership cleanly.',
      position: 1,
    },
    {
      id: SEED_IDS.topics.cloudT2,
      courseId: SEED_IDS.courses.cloud101,
      title: 'Module 2: Concurrency, Queues & Certification',
      summary: 'Apply PostgreSQL locks, BullMQ retries, and cryptographic verification.',
      position: 2,
    },
    {
      id: SEED_IDS.topics.secT1,
      courseId: SEED_IDS.courses.sec202,
      title: 'Module 1: Token Security & Webhook Verification',
      summary: 'Implement JWT revocation and HMAC verification.',
      position: 1,
    },
    {
      id: SEED_IDS.topics.dataT1,
      courseId: SEED_IDS.courses.data303,
      title: 'Module 1: Relational Constraints & Indexing',
      summary: 'Enforce uniqueness and prevent race conditions at the DB layer.',
      position: 1,
    },
  ]);

  await db.insert(lessons).values([
    {
      id: SEED_IDS.lessons.cloudL1,
      topicId: SEED_IDS.topics.cloudT1,
      courseId: SEED_IDS.courses.cloud101,
      title: '1.1 Welcome & Multi-Service Architecture Walkthrough',
      lessonType: 'video',
      contentMarkdown:
        '### Overview\nWatch the architectural introduction explaining why **Next.js**, **Express.js**, **FastAPI**, and **PostgreSQL** work together with clear ownership boundaries.\n\n- UI renders state and collects validated inputs\n- Express API enforces business rules and DB transactions\n- FastAPI handles deterministic grading and cohort analytics',
      videoAssetId: SEED_IDS.assets.sampleVideo,
      attachmentAssetId: SEED_IDS.assets.sampleGuide,
      durationSeconds: 180,
      position: 1,
      isRequired: true,
      isPreview: true,
    },
    {
      id: SEED_IDS.lessons.cloudL2,
      topicId: SEED_IDS.topics.cloudT1,
      courseId: SEED_IDS.courses.cloud101,
      title: '1.2 PostgreSQL Constraints, Transactions & Row Locking',
      lessonType: 'reading',
      contentMarkdown:
        '### Database Integrity\nNever trust client-side state for attempt counters or completion checks. Wrap critical state transitions inside `BEGIN ... COMMIT` and use `SELECT ... FOR UPDATE` on parent rows.\n\n```sql\nSELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2 FOR UPDATE;\n```',
      attachmentAssetId: SEED_IDS.assets.sampleGuide,
      durationSeconds: 420,
      position: 2,
      isRequired: true,
      isPreview: false,
    },
    {
      id: SEED_IDS.lessons.cloudL3,
      topicId: SEED_IDS.topics.cloudT2,
      courseId: SEED_IDS.courses.cloud101,
      title: '2.1 Idempotent Background Workers & Final Check',
      lessonType: 'lab',
      contentMarkdown:
        '### Lab Objective\nReview how idempotency keys prevent duplicate payment enrollments, duplicate assessment submissions, and duplicate notification emails during network retries.\n\nOnce you complete this lesson, the **Module Mastery Assessment** and **Capstone Assignment** are ready for certification!',
      durationSeconds: 360,
      position: 1,
      isRequired: true,
      isPreview: false,
    },
    {
      id: SEED_IDS.lessons.secL1,
      topicId: SEED_IDS.topics.secT1,
      courseId: SEED_IDS.courses.sec202,
      title: '1.1 Role-Based vs Resource-Level Authorization',
      lessonType: 'reading',
      contentMarkdown:
        '### Beyond Role Checks\nChecking `req.user.role === "instructor"` is not enough. Always verify `course.ownerId === req.user.id || req.user.role === "administrator"`.',
      durationSeconds: 300,
      position: 1,
      isRequired: true,
      isPreview: true,
    },
    {
      id: SEED_IDS.lessons.secL2,
      topicId: SEED_IDS.topics.secT1,
      courseId: SEED_IDS.courses.sec202,
      title: '1.2 HMAC Webhooks & Replay Protection',
      lessonType: 'lab',
      contentMarkdown:
        '### Timing-Safe Signatures\nVerify signatures with `crypto.timingSafeEqual` and persist `webhook_event_id` in a `UNIQUE` column to block replays.',
      durationSeconds: 360,
      position: 2,
      isRequired: true,
      isPreview: false,
    },
    {
      id: SEED_IDS.lessons.dataL1,
      topicId: SEED_IDS.topics.dataT1,
      courseId: SEED_IDS.courses.data303,
      title: '1.1 Composite Indexes & Partial Unique Constraints',
      lessonType: 'reading',
      contentMarkdown:
        '### Partial Unique Indexes\nUse `CREATE UNIQUE INDEX ... WHERE status = \'in_progress\'` so only one active attempt can exist per learner per assessment.',
      durationSeconds: 300,
      position: 1,
      isRequired: true,
      isPreview: true,
    },
  ]);

  await db.insert(lessonPrerequisites).values([
    {
      id: crypto.randomUUID(),
      lessonId: SEED_IDS.lessons.cloudL2,
      requiredLessonId: SEED_IDS.lessons.cloudL1,
    },
    {
      id: crypto.randomUUID(),
      lessonId: SEED_IDS.lessons.cloudL3,
      requiredLessonId: SEED_IDS.lessons.cloudL2,
    },
    {
      id: crypto.randomUUID(),
      lessonId: SEED_IDS.lessons.secL2,
      requiredLessonId: SEED_IDS.lessons.secL1,
    },
  ]);

  const cloudQuestions = [
    {
      id: 'q-cloud-1',
      prompt: 'Which service owns authoritative LMS business state and transactions in EduSphere?',
      question_type: 'single_choice' as const,
      options: ['Next.js Browser State', 'Express API + PostgreSQL', 'Client LocalStorage', 'Static CDN Cache'],
      correct_answers: ['Express API + PostgreSQL'],
      points: 20,
      partial_credit: false,
    },
    {
      id: 'q-cloud-2',
      prompt: 'Select all mechanisms that prevent duplicate concurrent assessment attempts.',
      question_type: 'multi_choice' as const,
      options: [
        'PostgreSQL SELECT ... FOR UPDATE transaction lock',
        'UNIQUE partial index on active attempts',
        'Hiding the submit button with CSS only',
        'Idempotency key enforcement',
      ],
      correct_answers: [
        'PostgreSQL SELECT ... FOR UPDATE transaction lock',
        'UNIQUE partial index on active attempts',
        'Idempotency key enforcement',
      ],
      points: 30,
      partial_credit: true,
    },
    {
      id: 'q-cloud-3',
      prompt: 'Which FastAPI strength makes it ideal for EduSphere grading and cohort analytics?',
      question_type: 'single_choice' as const,
      options: [
        'Typed Pydantic v2 validation and deterministic calculation',
        'Bypassing server authentication',
        'Replacing relational foreign keys',
        'Serving raw unvalidated CSV strings',
      ],
      correct_answers: ['Typed Pydantic v2 validation and deterministic calculation'],
      points: 20,
      partial_credit: false,
    },
  ];

  await db.insert(assessments).values([
    {
      id: SEED_IDS.assessments.cloudQuiz,
      courseId: SEED_IDS.courses.cloud101,
      topicId: SEED_IDS.topics.cloudT2,
      title: 'Distributed Cloud Engineering Mastery Quiz',
      description: 'Versioned deterministic assessment verifying architecture, transactions, and worker knowledge.',
      maxAttempts: 3,
      timeLimitMinutes: 20,
      passingScorePercent: 70,
      dueAt: nextWeek,
      activeVersionNumber: 1,
      isRequiredForCertificate: true,
      createdBy: SEED_IDS.users.author,
    },
    {
      id: SEED_IDS.assessments.secQuiz,
      courseId: SEED_IDS.courses.sec202,
      topicId: SEED_IDS.topics.secT1,
      title: 'Security & Authorization Verification Quiz',
      description: 'Covers RBAC, refresh revocation, and webhook signatures.',
      maxAttempts: 2,
      timeLimitMinutes: 15,
      passingScorePercent: 75,
      dueAt: twoWeeks,
      activeVersionNumber: 1,
      isRequiredForCertificate: true,
      createdBy: SEED_IDS.users.author,
    },
  ]);

  await db.insert(assessmentVersions).values([
    {
      id: SEED_IDS.assessmentVersions.cloudQuizV1,
      assessmentId: SEED_IDS.assessments.cloudQuiz,
      versionNumber: 1,
      questionsSnapshot: cloudQuestions,
      totalPoints: 70,
      createdBy: SEED_IDS.users.author,
    },
    {
      id: SEED_IDS.assessmentVersions.secQuizV1,
      assessmentId: SEED_IDS.assessments.secQuiz,
      versionNumber: 1,
      questionsSnapshot: [
        {
          id: 'q-sec-1',
          prompt: 'Which comparison protects against timing attacks when checking HMAC webhooks?',
          question_type: 'single_choice',
          options: ['crypto.timingSafeEqual', '== string equality', 'Math.random()', 'JSON.stringify'],
          correct_answers: ['crypto.timingSafeEqual'],
          points: 50,
          partial_credit: false,
        },
      ],
      totalPoints: 50,
      createdBy: SEED_IDS.users.author,
    },
  ]);

  await db.insert(assignments).values([
    {
      id: SEED_IDS.assignments.cloudProject,
      courseId: SEED_IDS.courses.cloud101,
      topicId: SEED_IDS.topics.cloudT2,
      title: 'Capstone: Fault-Tolerant LMS Architecture Proposal',
      instructions:
        'Submit a concise architectural write-up explaining transaction boundaries, idempotent webhook handling, and certificate verification.',
      maxPoints: 100,
      passingScorePercent: 70,
      dueAt: nextWeek,
      allowLate: true,
      rubricJson: [
        {
          criterion_id: 'crit-arch',
          title: 'Service Boundaries & DB Design',
          description: 'Clear ownership across frontend, Express API, PostgreSQL, and FastAPI.',
          max_points: 50,
          weight: 1.5,
        },
        {
          criterion_id: 'crit-rel',
          title: 'Reliability & Idempotency',
          description: 'Safe retries, unique constraints, and dead-letter recovery.',
          max_points: 50,
          weight: 1.0,
        },
      ],
      isRequiredForCertificate: true,
      createdBy: SEED_IDS.users.instructor,
    },
    {
      id: SEED_IDS.assignments.secAudit,
      courseId: SEED_IDS.courses.sec202,
      topicId: SEED_IDS.topics.secT1,
      title: 'Security Threat Model & RBAC Matrix',
      instructions: 'Document threat mitigations for learner privilege escalation and payment replay.',
      maxPoints: 100,
      passingScorePercent: 75,
      dueAt: twoWeeks,
      allowLate: true,
      rubricJson: [
        {
          criterion_id: 'crit-threat',
          title: 'Threat Modeling Completeness',
          description: 'Covers auth, ownership, and input tampering.',
          max_points: 100,
          weight: 1.0,
        },
      ],
      isRequiredForCertificate: true,
      createdBy: SEED_IDS.users.instructor,
    },
  ]);

  // Pre-enroll learner1 in cloud101 with Lesson 1.1 completed so learner can immediately explore Lesson 1.2 & see sequential lock on 2.1!
  await db.insert(enrollments).values([
    {
      id: crypto.randomUUID(),
      userId: SEED_IDS.users.learner1,
      courseId: SEED_IDS.courses.cloud101,
      status: 'active',
      progressPercent: 33,
    },
    {
      id: crypto.randomUUID(),
      userId: SEED_IDS.users.learner2,
      courseId: SEED_IDS.courses.cloud101,
      status: 'active',
      progressPercent: 0,
    },
  ]);

  await db.insert(lessonProgress).values([
    {
      id: crypto.randomUUID(),
      userId: SEED_IDS.users.learner1,
      courseId: SEED_IDS.courses.cloud101,
      lessonId: SEED_IDS.lessons.cloudL1,
      watchedSeconds: 180,
      status: 'completed',
      completedAt: new Date(),
    },
  ]);

  await db.insert(notifications).values([
    {
      id: crypto.randomUUID(),
      userId: SEED_IDS.users.learner1,
      channel: 'in_app',
      title: 'Welcome to Distributed Cloud Engineering',
      body: 'Lesson 1.2 is now unlocked. Complete all lessons, pass the quiz, and submit your capstone for your verified certificate.',
      deliveryStatus: 'delivered',
    },
    {
      id: crypto.randomUUID(),
      userId: SEED_IDS.users.learner1,
      channel: 'email_sandbox',
      title: '[Email Sandbox] Enrollment Confirmed: Distributed Cloud Engineering',
      body: 'Receipt & calendar reminder generated for your active enrollment.',
      deliveryStatus: 'delivered',
    },
  ]);

  await db.insert(auditLogs).values([
    {
      id: crypto.randomUUID(),
      actorId: SEED_IDS.users.admin,
      actorRole: 'administrator',
      action: 'system.seed_completed',
      resourceType: 'system',
      resourceId: 'edusphere-v1',
      detailsJson: { courses: 3, users: 6, assessments: 2 },
    },
  ]);

  logger.info('seed_completed', { courses: 3, users: 6 });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seedDatabase()
    .then(() => closeDb())
    .catch((err) => {
      logger.error('seed_failed', { error: err instanceof Error ? err.message : String(err) });
      process.exit(1);
    });
}
