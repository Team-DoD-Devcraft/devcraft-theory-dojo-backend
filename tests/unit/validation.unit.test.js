const { schemas } = require('../../src/middleware/validate');

describe('Strict Nested Zod Schemas & Three-Tier URL Validation (Unit)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const baseLessonPayload = {
    courseId: 'react-fundamentals',
    title: 'Components and Props',
    level: 'Beginner',
    minutes: 8,
    order: 4,
  };

  describe('Session & Mass-Assignment Protection (.strict())', () => {
    it('should reject role or permissions injection on sessionBody', () => {
      const roleInject = schemas.sessionBody.safeParse({
        email: 'learner@devcraft.io',
        role: 'admin',
      });
      expect(roleInject.success).toBe(false);

      const permInject = schemas.sessionBody.safeParse({
        email: 'learner@devcraft.io',
        permissions: ['course:create'],
      });
      expect(permInject.success).toBe(false);
    });

    it('should reject unknown or lifecycle fields on create/update bodies', () => {
      const courseInject = schemas.createCourseBody.safeParse({
        courseId: 'node-basics',
        title: 'Node Basics',
        isArchived: true,
      });
      expect(courseInject.success).toBe(false);

      const emptyUpdate = schemas.updateCourseBody.safeParse({});
      expect(emptyUpdate.success).toBe(false);

      const reservedAdminSlug = schemas.createCourseBody.safeParse({
        courseId: 'admin',
        title: 'Reserved Admin Slug',
      });
      expect(reservedAdminSlug.success).toBe(false);

      // Legacy lookups preserve case, underscores, and arbitrary base-valid stored keys
      expect(schemas.courseIdParam.safeParse({ courseId: 'intro_js' }).data.courseId).toBe(
        'intro_js'
      );
      expect(schemas.courseIdParam.safeParse({ courseId: 'React-Basics' }).data.courseId).toBe(
        'React-Basics'
      );
      expect(schemas.courseIdParam.safeParse({ courseId: 'legacy<script>-id' }).data.courseId).toBe(
        'legacy<script>-id'
      );
      expect(
        schemas.createCourseBody.safeParse({ courseId: 'intro_js', title: 'Intro JS' }).success
      ).toBe(false);

      // Client-supplied explicit IDs on create and parent reassignment on update are rejected
      expect(
        schemas.createLessonBody.safeParse({
          ...baseLessonPayload,
          lessonId: 999,
        }).success
      ).toBe(false);
      expect(
        schemas.updateLessonBody.safeParse({
          courseId: 'other-course',
          title: 'Moved',
        }).success
      ).toBe(false);
      expect(
        schemas.createPuzzleBody.safeParse({
          puzzleId: 999,
          courseId: 'react-fundamentals',
          lessonId: 1,
          topic: 'T',
          prompt: 'P',
          instruction: 'I',
          code: '__BLANK__',
          answers: ['a'],
        }).success
      ).toBe(false);
      expect(
        schemas.updatePuzzleBody.safeParse({
          courseId: 'other-course',
          topic: 'Moved',
        }).success
      ).toBe(false);
    });
  });

  describe('Nested Lesson Sub-Schemas (sections, resources, video)', () => {
    it('should reject arbitrary loose keys inside sections, resources, markers, and checkpoints', () => {
      const badSection = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        sections: [
          {
            sectionId: 's-1',
            title: 'Intro',
            body: 'Body text',
            unexpectedField: 'not allowed',
          },
        ],
      });
      expect(badSection.success).toBe(false);

      const badCheckpoint = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          durationSeconds: 60,
          checkpoints: [
            {
              sec: 10,
              prompt: 'Fill blank',
              code: '__BLANK__',
              answers: [],
            },
          ],
        },
      });
      expect(badCheckpoint.success).toBe(false);
    });

    it('should allow valid JSX code snippets in prose/glyphs while blocking raw iframe, script, and javascript: payloads', () => {
      const validJsxTeaching = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        glyph: '</>',
        sections: [
          {
            sectionId: 'jsx-props',
            title: 'Rendering <Greeting />',
            body: 'Pass props like `name="Kaushalya"` to `<Greeting name="Kaushalya" />`.',
            code: 'export default function App() { return <Greeting name="Kaushalya" />; }',
          },
        ],
      });
      expect(validJsxTeaching.success).toBe(true);

      const iframeInBody = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        sections: [
          {
            sectionId: 'xss-1',
            title: 'Embed',
            body: 'Watch here: <iframe src="https://evil.example/embed"></iframe>',
          },
        ],
      });
      expect(iframeInBody.success).toBe(false);

      const scriptInTitle = schemas.createCourseBody.safeParse({
        courseId: 'xss-course',
        title: '<script>alert(1)</script>',
      });
      expect(scriptInTitle.success).toBe(false);
    });

    it('should enforce checkpoint uniqueness, marker flag consistency, and duration bounds', () => {
      const duplicateSec = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=abc123',
          durationSeconds: 30,
          checkpoints: [
            { sec: 10, prompt: 'Q1', code: '__BLANK__', answers: ['a'] },
            { sec: 10, prompt: 'Q2', code: '__BLANK__', answers: ['b'] },
          ],
        },
      });
      expect(duplicateSec.success).toBe(false);

      const outOfBounds = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=abc123',
          durationSeconds: 15,
          checkpoints: [{ sec: 25, prompt: 'Q1', code: '__BLANK__', answers: ['a'] }],
        },
      });
      expect(outOfBounds.success).toBe(false);

      const inconsistentMarker = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=abc123',
          durationSeconds: 30,
          markers: [{ sec: 10, label: 'Topic only', checkpoint: false }],
          checkpoints: [{ sec: 10, prompt: 'Q1', code: '__BLANK__', answers: ['a'] }],
        },
      });
      expect(inconsistentMarker.success).toBe(false);

      const orphanCheckpointMarker = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=abc123',
          durationSeconds: 30,
          markers: [{ sec: 10, label: 'Orphan checkpoint', checkpoint: true }],
          checkpoints: [],
        },
      });
      expect(orphanCheckpointMarker.success).toBe(false);

      const duplicateMarkers = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=abc123',
          durationSeconds: 30,
          markers: [
            { sec: 10, label: 'First', checkpoint: true },
            { sec: 10, label: 'Second', checkpoint: true },
          ],
          checkpoints: [{ sec: 10, prompt: 'Q1', code: '__BLANK__', answers: ['a'] }],
        },
      });
      expect(duplicateMarkers.success).toBe(false);

      const hundredRegularMarkers = Array.from({ length: 100 }, (_, idx) => ({
        sec: idx + 1,
        label: `M${idx + 1}`,
        checkpoint: false,
      }));
      const projectedOverflow = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: {
          url: 'https://www.youtube.com/watch?v=abc123',
          durationSeconds: 200,
          markers: hundredRegularMarkers,
          checkpoints: [{ sec: 150, prompt: 'Q1', code: '__BLANK__', answers: ['a'] }],
        },
      });
      expect(projectedOverflow.success).toBe(false);

      const longLegacyVerify = schemas.verifyCheckpointBody.safeParse({
        sec: 5,
        answer: 'a'.repeat(450),
      });
      expect(longLegacyVerify.success).toBe(true);
    });
  });

  describe('Separate URL Policies (Video vs Thumbnail vs Resource)', () => {
    it('should allow approved HTTPS video providers and reject unapproved hosts or raw iframe strings', () => {
      const approvedUrls = [
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://youtu.be/dQw4w9WgXcQ',
        'https://player.vimeo.com/video/123456',
        'https://res.cloudinary.com/devcraft/video/upload/v1/lesson1.mp4',
        'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        'https://devcraft-media.s3.amazonaws.com/lessons/1.mp4',
        'https://d111111abcdef8.cloudfront.net/lessons/1.mp4',
      ];

      for (const url of approvedUrls) {
        const res = schemas.createLessonBody.safeParse({
          ...baseLessonPayload,
          video: { url },
        });
        expect(res.success).toBe(true);
      }

      const unapprovedHost = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: { url: 'https://unapproved-cdn.invalid/video.mp4' },
      });
      expect(unapprovedHost.success).toBe(false);

      const rawIframe = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: { url: '<iframe src="https://www.youtube.com/embed/123"></iframe>' },
      });
      expect(rawIframe.success).toBe(false);

      const jsScheme = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        video: { url: 'javascript:alert(1)' },
      });
      expect(jsScheme.success).toBe(false);
    });

    it('should permit http://localhost URLs ONLY when NODE_ENV is development', () => {
      process.env.NODE_ENV = 'development';
      const devLocalAllowed = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        resources: [
          {
            resourceId: 'local-doc',
            label: 'Local Docs',
            kind: 'transcript',
            url: 'http://localhost:5173/transcripts/1.txt',
          },
        ],
        video: {
          url: 'http://localhost:8080/videos/sample.mp4',
          thumbnailUrl: 'http://127.0.0.1:8080/thumbs/1.png',
        },
      });
      expect(devLocalAllowed.success).toBe(true);

      for (const nonDevEnv of ['test', 'staging', 'production']) {
        process.env.NODE_ENV = nonDevEnv;
        const localVideoRejected = schemas.createLessonBody.safeParse({
          ...baseLessonPayload,
          video: { url: 'http://localhost:8080/videos/sample.mp4' },
        });
        expect(localVideoRejected.success).toBe(false);

        const localThumbRejected = schemas.createLessonBody.safeParse({
          ...baseLessonPayload,
          video: { thumbnailUrl: 'http://localhost:8080/thumbs/1.png' },
        });
        expect(localThumbRejected.success).toBe(false);

        const localResourceRejected = schemas.createLessonBody.safeParse({
          ...baseLessonPayload,
          resources: [
            {
              resourceId: 'local-doc',
              label: 'Local Docs',
              url: 'http://localhost:5173/transcripts/1.txt',
            },
          ],
        });
        expect(localResourceRejected.success).toBe(false);
      }
    });

    it('should allow empty inline resource URLs and general HTTPS documentation/thumbnail hosts', () => {
      process.env.NODE_ENV = 'production';
      const parsed = schemas.createLessonBody.safeParse({
        ...baseLessonPayload,
        resources: [
          { resourceId: 'starter-1', label: 'Starter code', kind: 'code' },
          {
            resourceId: 'react-docs',
            label: 'React Official Docs',
            kind: 'transcript',
            url: 'https://react.dev/learn/passing-props-to-a-component',
          },
        ],
        video: {
          url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
          thumbnailUrl: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee',
        },
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data.resources[0].url).toBe('');
      expect(parsed.data.resources[1].url).toBe(
        'https://react.dev/learn/passing-props-to-a-component'
      );
    });
  });
});
