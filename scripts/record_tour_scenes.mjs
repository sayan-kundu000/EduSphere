import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const OUT_DIR = path.resolve('C:/Users/DELL/.gemini/antigravity/brain/59ebd541-28fe-40d7-af28-9b8175bc0128/scratch/tour_clips');
fs.mkdirSync(OUT_DIR, { recursive: true });

const BASE = 'http://127.0.0.1:3000';

async function pause(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function recordChapter(browser, id, fn) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: OUT_DIR, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  const video = page.video();
  await fn(page);
  await ctx.close();
  const rawPath = await video.path();
  const targetPath = path.join(OUT_DIR, `${id}.webm`);
  if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
  fs.renameSync(rawPath, targetPath);
  console.log(`Recorded ${id} -> ${targetPath}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });

  try {
    // Chapter 1: Homepage tour
    await recordChapter(browser, 'ch01_intro', async (page) => {
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      await pause(2500);
      await page.mouse.wheel(0, 420);
      await pause(2500);
      await page.mouse.wheel(0, 420);
      await pause(2000);
    });

    // Chapter 3: Login & Roles -> sign in as Learner
    await recordChapter(browser, 'ch03_auth_roles', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await pause(2500);
      await page.mouse.wheel(0, 300);
      await pause(2000);
      await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
      await page.waitForURL('**/dashboard');
      await pause(2500);
    });

    // Chapter 4: Dashboard + Catalog + Course Detail
    await recordChapter(browser, 'ch04_dashboard_catalog', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
      await page.waitForURL('**/dashboard');
      await pause(2500);
      await page.goto(`${BASE}/courses`, { waitUntil: 'networkidle' });
      await pause(2500);
      await page.getByText('Distributed Cloud Engineering').first().click();
      await page.waitForURL('**/courses/distributed-cloud-engineering');
      await pause(3000);
      await page.mouse.wheel(0, 350);
      await pause(2000);
    });

    // Chapter 5: Lesson Player, Video, Sequential Lock, Complete Lesson 1.2 & 2.1
    await recordChapter(browser, 'ch05_lesson_player', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
      await page.waitForURL('**/dashboard');
      await page.getByRole('link', { name: 'Open Workspace' }).first().click();
      await page.waitForURL('**/learn/**');
      await pause(2500);
      // Click locked Lesson 2.1 to show server/UI lock banner
      await page.getByRole('button', { name: /2\.1 Idempotent Background/i }).click();
      await pause(2500);
      // Click Lesson 1.2 and complete it
      await page.getByRole('button', { name: /1\.2 PostgreSQL Constraints/i }).click();
      await pause(1500);
      await page.getByRole('button', { name: /Mark Lesson Complete/i }).click();
      await pause(2000);
      // Now open unlocked Lesson 2.1 and complete it
      await page.getByRole('button', { name: /2\.1 Idempotent Background/i }).click();
      await pause(1500);
      await page.getByRole('button', { name: /Mark Lesson Complete/i }).click();
      await pause(2500);
    });

    // Chapter 6: Versioned Assessment & FastAPI Grading
    await recordChapter(browser, 'ch06_assessment', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
      await page.waitForURL('**/dashboard');
      await page.goto(`${BASE}/assessments/55555555-5555-4555-8555-555555555501`, { waitUntil: 'networkidle' });
      await pause(2000);
      const startBtn = page.getByRole('button', { name: /Start Attempt/i });
      if (await startBtn.isVisible()) {
        await startBtn.click();
        await pause(1500);
      }
      await page.getByLabel('Express API + PostgreSQL').check();
      await page.getByLabel('PostgreSQL SELECT ... FOR UPDATE transaction lock').check();
      await page.getByLabel('UNIQUE partial index on active attempts').check();
      await page.getByLabel('Idempotency key enforcement').check();
      await page.getByLabel('Typed Pydantic v2 validation and deterministic calculation').check();
      await pause(1500);
      await page.getByRole('button', { name: /Submit Attempt/i }).click();
      await pause(3000);
      await page.mouse.wheel(0, 350);
      await pause(2000);
    });

    // Chapter 7: Assignment submission + Assessor Rubric Workbench
    await recordChapter(browser, 'ch07_assignment_assessor', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
      await page.waitForURL('**/dashboard');
      await page.goto(`${BASE}/assignments/66666666-6666-4666-8666-666666666601`, { waitUntil: 'networkidle' });
      await pause(2000);
      await page.fill(
        '#sub-text',
        'EduSphere separates UI, Express REST API, PostgreSQL row-locked transactions, and Python FastAPI deterministic grading.'
      );
      await page.fill('#sub-url', 'https://github.com/sayan-kundu000/EduSphere');
      await page.getByRole('button', { name: /Submit Assignment/i }).click();
      await pause(2500);

      // Switch to Assessor Marcus
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Assessor \(Marcus\)/i }).click();
      await page.waitForURL('**/assessor');
      await pause(2500);
      await page.fill('#assessor-feedback', 'Excellent service boundaries, transaction design, and clear documentation.');
      await page.getByRole('button', { name: /Save Grade/i }).click();
      await pause(3000);
    });

    // Chapter 8: Issue & Verify Certificate
    await recordChapter(browser, 'ch08_certificate', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
      await page.waitForURL('**/dashboard');
      await page.goto(`${BASE}/learn/22222222-2222-4222-8222-222222222201`, { waitUntil: 'networkidle' });
      await pause(2500);
      const issueBtn = page.getByRole('button', { name: /Issue Verified Certificate/i });
      if (await issueBtn.isVisible()) {
        await issueBtn.click();
        await page.waitForURL('**/certificates/**');
      } else {
        await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
      }
      await pause(3500);
    });

    // Chapter 9: Author Studio, Admin Analytics & Swagger UI
    await recordChapter(browser, 'ch09_author_admin_api', async (page) => {
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Course Author \(Elena\)/i }).click();
      await page.waitForURL('**/instructor');
      await pause(2500);
      await page.mouse.wheel(0, 500);
      await pause(2000);

      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Admin \(Sayan\)/i }).click();
      await page.waitForURL('**/admin');
      await pause(3000);
      await page.mouse.wheel(0, 520);
      await pause(2500);

      await page.goto(`${BASE}/api-docs`, { waitUntil: 'networkidle' });
      await pause(3000);
    });
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
