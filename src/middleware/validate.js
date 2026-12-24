const { z } = require('zod');
const { getEnvConfig, getDefaultCourseId } = require('../config/env');

const UNSAFE_MARKUP_REGEX =
  /<\s*\/?\s*(?:iframe|script|object|embed)\b|(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/i;
const COURSE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_COURSE_SLUGS = new Set(['admin']);
const SUBKEY_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function formatZodIssues(error) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || 'request',
    message: issue.message,
  }));
}

function validate({ body, params, query } = {}) {
  return (req, res, next) => {
    const errors = [];

    if (params) {
      const parsed = params.safeParse(req.params);
      if (!parsed.success) {
        errors.push(...formatZodIssues(parsed.error));
      } else {
        req.params = parsed.data;
      }
    }

    if (query) {
      const parsed = query.safeParse(req.query);
      if (!parsed.success) {
        errors.push(...formatZodIssues(parsed.error));
      } else {
        req.query = parsed.data;
      }
    }

    if (body) {
      const parsed = body.safeParse(req.body || {});
      if (!parsed.success) {
        errors.push(...formatZodIssues(parsed.error));
      } else {
        req.body = parsed.data;
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: errors[0].message,
        errors,
      });
    }

    return next();
  };
}

function safeText(minLen, maxLen, fieldLabel = 'Text') {
  let base = z.string({ required_error: `${fieldLabel} is required` }).trim();
  if (minLen > 0) {
    base = base.min(minLen, `${fieldLabel} must be at least ${minLen} character(s)`);
  }
  return base
    .max(maxLen, `${fieldLabel} cannot exceed ${maxLen} characters`)
    .refine((val) => !UNSAFE_MARKUP_REGEX.test(val), {
      message: `${fieldLabel} must not contain raw iframe/script HTML or unsafe URI schemes`,
    });
}

function isLocalhostDevAllowed(parsedUrl) {
  const { nodeEnv } = getEnvConfig();
  if (nodeEnv !== 'development') return false;
  return (
    parsedUrl.protocol === 'http:' &&
    (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1')
  );
}

function isApprovedVideoHost(hostname) {
  const host = hostname.toLowerCase();
  const { allowedVideoHosts } = getEnvConfig();
  if (allowedVideoHosts.includes(host)) return true;
  if (host.endsWith('.amazonaws.com') || host.endsWith('.cloudfront.net')) return true;
  return false;
}

function buildUrlSchema({ kind, requireApprovedVideoHost = false }) {
  return z
    .string()
    .trim()
    .max(2048, `${kind} URL cannot exceed 2048 characters`)
    .superRefine((raw, ctx) => {
      if (raw === '') return;

      if (UNSAFE_MARKUP_REGEX.test(raw) || /[\s<>]/.test(raw)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${kind} URL must be a valid URL, not raw HTML or iframe markup`,
        });
        return;
      }

      let parsed;
      try {
        parsed = new URL(raw);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${kind} URL is malformed`,
        });
        return;
      }

      const devLocal = isLocalhostDevAllowed(parsed);
      if (parsed.protocol !== 'https:' && !devLocal) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${kind} URL must use https:// (http://localhost is allowed only in development)`,
        });
        return;
      }

      if (requireApprovedVideoHost && !devLocal && !isApprovedVideoHost(parsed.hostname)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Video URL host "${parsed.hostname}" is not in the approved video provider allowlist`,
        });
      }
    });
}

const positiveInt = z.coerce
  .number({ invalid_type_error: 'Must be a valid positive integer' })
  .int('Must be an integer')
  .min(1, 'Must be greater than or equal to 1')
  .max(Number.MAX_SAFE_INTEGER, 'Exceeds maximum safe integer');

const nonNegativeNumber = z
  .number({ invalid_type_error: 'Must be a valid non-negative number' })
  .finite('Must be finite')
  .min(0, 'Must be 0 or greater');

const levelEnum = z.enum(['Beginner', 'Intermediate', 'Advanced']);
const toneEnum = z.enum(['primary', 'tip', 'violet', 'success']);
const statusEnum = z.enum(['draft', 'published']);
const videoProviderEnum = z.enum(['cloudinary', 's3', 'youtube', 'vimeo', 'cdn']);

const newCourseSlugSchema = z
  .string({ required_error: 'courseId is required' })
  .trim()
  .toLowerCase()
  .min(2, 'courseId must be at least 2 characters')
  .max(80, 'courseId cannot exceed 80 characters')
  .regex(COURSE_SLUG_REGEX, 'courseId must be lowercase kebab-case (e.g. react-fundamentals)')
  .refine((slug) => !RESERVED_COURSE_SLUGS.has(slug), {
    message: 'courseId "admin" is reserved and cannot be used as a course slug',
  });

const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9._:-]{1,128}$/;

const courseIdLookupSchema = z
  .string({ required_error: 'courseId is required' })
  .trim()
  .min(1, 'courseId is required')
  .max(120, 'courseId cannot exceed 120 characters');

const paginationFields = {
  page: positiveInt.optional().default(1),
  limit: z.coerce
    .number({ invalid_type_error: 'Limit must be an integer between 1 and 100' })
    .int('Limit must be an integer')
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .optional()
    .default(50),
};

const includeArchivedField = z
  .enum(['true', 'false'])
  .optional()
  .default('false')
  .transform((val) => val === 'true');

const videoUrlSchema = buildUrlSchema({ kind: 'Video', requireApprovedVideoHost: true });
const thumbnailUrlSchema = buildUrlSchema({ kind: 'Thumbnail', requireApprovedVideoHost: false });
const resourceUrlSchema = buildUrlSchema({ kind: 'Resource', requireApprovedVideoHost: false });

const noteSectionSchema = z
  .object({
    sectionId: z
      .string()
      .trim()
      .min(1, 'sectionId is required')
      .max(80)
      .regex(
        SUBKEY_ID_REGEX,
        'sectionId may only contain letters, numbers, hyphens, and underscores'
      ),
    title: safeText(1, 160, 'Section title'),
    body: safeText(1, 8000, 'Section body'),
    label: safeText(0, 120, 'Section label').optional().default(''),
    code: z
      .string()
      .max(12000, 'Section code cannot exceed 12000 characters')
      .optional()
      .default(''),
  })
  .strict();

const resourceSchema = z
  .object({
    resourceId: z
      .string()
      .trim()
      .min(1, 'resourceId is required')
      .max(80)
      .regex(
        SUBKEY_ID_REGEX,
        'resourceId may only contain letters, numbers, hyphens, and underscores'
      ),
    label: safeText(1, 160, 'Resource label'),
    kind: z.enum(['code', 'transcript', 'pdf', 'link']).optional().default('code'),
    url: resourceUrlSchema.optional().default(''),
  })
  .strict();

const transcriptSegmentSchema = z
  .object({
    sec: nonNegativeNumber,
    text: safeText(1, 1000, 'Transcript segment text'),
  })
  .strict();

const transcriptSchema = z
  .object({
    text: safeText(0, 40000, 'Transcript text').optional().default(''),
    segments: z.array(transcriptSegmentSchema).max(500).optional().default([]),
  })
  .strict();

const videoMarkerSchema = z
  .object({
    sec: nonNegativeNumber,
    label: safeText(1, 160, 'Marker label'),
    description: safeText(0, 500, 'Marker description').optional().default(''),
    checkpoint: z.boolean().optional().default(false),
  })
  .strict();

const checkpointQuestionSchema = z
  .object({
    sec: nonNegativeNumber,
    prompt: safeText(1, 500, 'Checkpoint prompt'),
    label: safeText(0, 120, 'Checkpoint label').optional().default(''),
    code: z.string().min(1, 'Checkpoint code is required').max(8000),
    answers: z
      .array(z.string().trim().min(1, 'Checkpoint answer cannot be empty').max(300))
      .min(1, 'At least one accepted checkpoint answer is required')
      .max(20),
    explanation: safeText(0, 1000, 'Checkpoint explanation').optional().default(''),
  })
  .strict();

function validateVideoInvariants(video, ctx) {
  const markers = Array.isArray(video.markers) ? video.markers : [];
  const checkpoints = Array.isArray(video.checkpoints) ? video.checkpoints : [];
  const durationSeconds = Number(video.durationSeconds) || 0;
  const startSec = Number(video.startSec) || 0;

  const seenMarkerSecs = new Set();
  for (let i = 0; i < markers.length; i += 1) {
    const marker = markers[i];
    if (seenMarkerSecs.has(marker.sec)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['markers', i, 'sec'],
        message: `Duplicate marker timestamp (${marker.sec}s)`,
      });
    }
    seenMarkerSecs.add(marker.sec);

    if (durationSeconds > 0 && marker.sec > durationSeconds) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['markers', i, 'sec'],
        message: `Marker timestamp (${marker.sec}s) cannot exceed video duration (${durationSeconds}s)`,
      });
    }
  }

  const seenCheckpointSecs = new Set();
  let missingCheckpointMarkers = 0;

  for (let i = 0; i < checkpoints.length; i += 1) {
    const cp = checkpoints[i];
    if (seenCheckpointSecs.has(cp.sec)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkpoints', i, 'sec'],
        message: `Duplicate checkpoint timestamp (${cp.sec}s)`,
      });
    }
    seenCheckpointSecs.add(cp.sec);

    if (durationSeconds > 0 && cp.sec > durationSeconds) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkpoints', i, 'sec'],
        message: `Checkpoint timestamp (${cp.sec}s) cannot exceed video duration (${durationSeconds}s)`,
      });
    }

    const matchingMarkers = markers.filter((m) => m.sec === cp.sec);
    if (matchingMarkers.length === 0) {
      missingCheckpointMarkers += 1;
    } else if (matchingMarkers.some((m) => !m.checkpoint)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['markers'],
        message: `Marker at ${cp.sec}s must set checkpoint: true when a checkpoint question exists at ${cp.sec}s`,
      });
    }
  }

  for (let i = 0; i < markers.length; i += 1) {
    const marker = markers[i];
    if (marker.checkpoint && !seenCheckpointSecs.has(marker.sec)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['markers', i, 'checkpoint'],
        message: `Marker at ${marker.sec}s sets checkpoint: true, but no checkpoint question exists at ${marker.sec}s`,
      });
    }
  }

  if (markers.length + missingCheckpointMarkers > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['markers'],
      message:
        'Total stored video markers (including auto-generated checkpoint markers) cannot exceed 100',
    });
  }

  if (durationSeconds > 0 && startSec > durationSeconds) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['startSec'],
      message: 'startSec cannot exceed durationSeconds',
    });
  }
}

const videoSchema = z
  .object({
    title: safeText(0, 200, 'Video title').optional().default(''),
    url: videoUrlSchema.optional().default(''),
    durationSeconds: nonNegativeNumber.optional().default(0),
    startSec: nonNegativeNumber.optional().default(0),
    caption: safeText(0, 600, 'Video caption').optional().default(''),
    code: z.string().max(12000).optional().default(''),
    captions: z
      .array(safeText(1, 400, 'Caption line'))
      .max(200)
      .optional()
      .default([]),
    provider: videoProviderEnum.optional().default('cdn'),
    thumbnailUrl: thumbnailUrlSchema.optional().default(''),
    markers: z.array(videoMarkerSchema).max(100).optional().default([]),
    checkpoints: z.array(checkpointQuestionSchema).max(50).optional().default([]),
  })
  .strict()
  .superRefine(validateVideoInvariants);

const updateVideoSchema = z
  .object({
    title: safeText(0, 200, 'Video title').optional(),
    url: videoUrlSchema.optional(),
    durationSeconds: nonNegativeNumber.optional(),
    startSec: nonNegativeNumber.optional(),
    caption: safeText(0, 600, 'Video caption').optional(),
    code: z.string().max(12000).optional(),
    captions: z
      .array(safeText(1, 400, 'Caption line'))
      .max(200)
      .optional(),
    provider: videoProviderEnum.optional(),
    thumbnailUrl: thumbnailUrlSchema.optional(),
    markers: z.array(videoMarkerSchema).max(100).optional(),
    checkpoints: z.array(checkpointQuestionSchema).max(50).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Provide at least one video field to update',
  });

const schemas = {
  sessionBody: z
    .object({
      email: z
        .string({ required_error: 'A valid email is required' })
        .trim()
        .email('A valid email is required'),
      name: safeText(1, 80, 'Name').optional(),
    })
    .strict(),

  coursesQuery: z.object({
    ...paginationFields,
  }),

  adminCoursesQuery: z.object({
    includeArchived: includeArchivedField,
    status: statusEnum.optional(),
    ...paginationFields,
  }),

  courseIdParam: z.object({
    courseId: courseIdLookupSchema,
  }),

  attemptIdParam: z.object({
    attemptId: z
      .string({ required_error: 'attemptId is required' })
      .trim()
      .regex(/^[a-fA-F0-9]{24}$/, 'Invalid attemptId format'),
  }),

  createCourseBody: z
    .object({
      courseId: newCourseSlugSchema,
      title: safeText(2, 160, 'Course title'),
      description: safeText(0, 1000, 'Course description').optional(),
      level: levelEnum.optional(),
      totalLessons: z.number().int().min(0).optional(),
      category: safeText(1, 80, 'Course category').optional(),
      icon: safeText(1, 60, 'Course icon').optional(),
      status: statusEnum.optional(),
    })
    .strict(),

  updateCourseBody: z
    .object({
      title: safeText(2, 160, 'Course title').optional(),
      description: safeText(0, 1000, 'Course description').optional(),
      level: levelEnum.optional(),
      category: safeText(1, 80, 'Course category').optional(),
      icon: safeText(1, 60, 'Course icon').optional(),
      status: statusEnum.optional(),
    })
    .strict()
    .refine((obj) => Object.keys(obj).length > 0, {
      message: 'Provide at least one field to update',
    }),

  lessonIdParam: z.object({
    lessonId: positiveInt,
  }),

  lessonsQuery: z.object({
    courseId: courseIdLookupSchema.optional(),
    moduleId: z.string().trim().max(80).optional(),
    level: levelEnum.optional(),
    view: z.enum(['full', 'summary']).optional().default('full'),
    ...paginationFields,
  }),

  adminLessonsQuery: z.object({
    courseId: courseIdLookupSchema.optional(),
    moduleId: z.string().trim().max(80).optional(),
    level: levelEnum.optional(),
    status: statusEnum.optional(),
    includeArchived: includeArchivedField,
    ...paginationFields,
  }),

  verifyCheckpointBody: z
    .object({
      sec: z.coerce
        .number({ invalid_type_error: 'Checkpoint timestamp (sec) is required' })
        .finite(),
      answer: z
        .string({ required_error: 'Answer cannot be empty' })
        .trim()
        .min(1, 'Answer cannot be empty')
        .max(2000),
    })
    .strict(),

  createLessonBody: z
    .object({
      courseId: courseIdLookupSchema,
      title: safeText(1, 160, 'Lesson title'),
      level: levelEnum.optional(),
      minutes: positiveInt,
      order: positiveInt,
      moduleId: z.string().trim().max(80).optional(),
      moduleTitle: safeText(0, 160, 'Module title').optional(),
      moduleOrder: positiveInt.optional(),
      glyph: safeText(1, 16, 'Lesson glyph').optional(),
      tone: toneEnum.optional(),
      status: statusEnum.optional(),
      sections: z.array(noteSectionSchema).max(50).optional(),
      keyTakeaway: safeText(0, 500, 'Key takeaway').optional(),
      learningOutcomes: z
        .array(safeText(1, 240, 'Learning outcome'))
        .max(20)
        .optional(),
      resources: z.array(resourceSchema).max(20).optional(),
      transcript: transcriptSchema.optional(),
      video: videoSchema.optional(),
    })
    .strict(),

  updateLessonBody: z
    .object({
      title: safeText(1, 160, 'Lesson title').optional(),
      level: levelEnum.optional(),
      minutes: positiveInt.optional(),
      order: positiveInt.optional(),
      moduleId: z.string().trim().max(80).optional(),
      moduleTitle: safeText(0, 160, 'Module title').optional(),
      moduleOrder: positiveInt.optional(),
      glyph: safeText(1, 16, 'Lesson glyph').optional(),
      tone: toneEnum.optional(),
      status: statusEnum.optional(),
      sections: z.array(noteSectionSchema).max(50).optional(),
      keyTakeaway: safeText(0, 500, 'Key takeaway').optional(),
      learningOutcomes: z
        .array(safeText(1, 240, 'Learning outcome'))
        .max(20)
        .optional(),
      resources: z.array(resourceSchema).max(20).optional(),
      transcript: transcriptSchema.optional(),
      video: updateVideoSchema.optional(),
    })
    .strict()
    .refine((obj) => Object.keys(obj).length > 0, {
      message: 'Provide at least one field to update',
    }),

  puzzlesQuery: z.object({
    courseId: courseIdLookupSchema.optional(),
    lessonId: positiveInt.optional(),
    ...paginationFields,
  }),

  adminPuzzlesQuery: z.object({
    courseId: courseIdLookupSchema.optional(),
    lessonId: positiveInt.optional(),
    includeArchived: includeArchivedField,
    ...paginationFields,
  }),

  puzzleIdParam: z.object({
    puzzleId: positiveInt,
  }),

  createPuzzleBody: z
    .object({
      courseId: courseIdLookupSchema,
      lessonId: positiveInt,
      order: positiveInt.optional().default(1),
      topic: safeText(1, 120, 'Puzzle topic'),
      prompt: safeText(1, 500, 'Puzzle prompt'),
      instruction: safeText(1, 1000, 'Puzzle instruction'),
      fileName: safeText(1, 120, 'File name').optional().default('Component.js'),
      code: z.string().min(1, 'Puzzle code template is required').max(12000),
      answers: z
        .array(z.string().trim().min(1, 'Puzzle answer cannot be empty').max(300))
        .min(1, 'At least one accepted puzzle answer is required')
        .max(20),
      hint: safeText(0, 600, 'Puzzle hint').optional().default(''),
      explanation: safeText(0, 1000, 'Puzzle explanation').optional().default(''),
      xpReward: z.number().int().min(5).max(500).optional().default(25),
    })
    .strict(),

  updatePuzzleBody: z
    .object({
      order: positiveInt.optional(),
      topic: safeText(1, 120, 'Puzzle topic').optional(),
      prompt: safeText(1, 500, 'Puzzle prompt').optional(),
      instruction: safeText(1, 1000, 'Puzzle instruction').optional(),
      fileName: safeText(1, 120, 'File name').optional(),
      code: z.string().min(1).max(12000).optional(),
      answers: z
        .array(z.string().trim().min(1, 'Puzzle answer cannot be empty').max(300))
        .min(1)
        .max(20)
        .optional(),
      hint: safeText(0, 600, 'Puzzle hint').optional(),
      explanation: safeText(0, 1000, 'Puzzle explanation').optional(),
      xpReward: z.number().int().min(5).max(500).optional(),
    })
    .strict()
    .refine((obj) => Object.keys(obj).length > 0, {
      message: 'Provide at least one field to update',
    }),

  submitPuzzleBatchBody: z
    .object({
      lessonId: positiveInt,
      courseId: courseIdLookupSchema.optional().default(getDefaultCourseId),
      answers: z
        .record(z.string(), z.string())
        .refine(
          (val) =>
            Object.keys(val).length > 0 && Object.values(val).some((v) => v.trim().length > 0),
          { message: 'Provide at least one non-empty answer' }
        ),
    })
    .strict(),

  progressQuery: z.object({
    courseId: courseIdLookupSchema.optional().default(getDefaultCourseId),
    userId: z.string().trim().max(160).optional(),
    userEmail: z.string().trim().max(160).optional(),
  }),

  completeLessonBody: z
    .object({
      lessonId: positiveInt,
      courseId: courseIdLookupSchema.optional().default(getDefaultCourseId),
    })
    .strict(),
};

function parseIdempotencyKeyHeader(rawHeader) {
  if (rawHeader === undefined || rawHeader === null || rawHeader === '') {
    return { valid: true, key: null };
  }
  const trimmed = String(rawHeader).trim();
  if (!IDEMPOTENCY_KEY_REGEX.test(trimmed)) {
    return {
      valid: false,
      message:
        'X-Idempotency-Key must be 1-128 characters using letters, numbers, dots, underscores, colons, or hyphens',
    };
  }
  return { valid: true, key: trimmed };
}

module.exports = {
  UNSAFE_MARKUP_REGEX,
  videoSchema,
  parseIdempotencyKeyHeader,
  validate,
  schemas,
};
