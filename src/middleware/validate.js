const { z } = require('zod');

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

const positiveInt = z.coerce
  .number({ invalid_type_error: 'Must be a valid positive integer' })
  .int('Must be an integer')
  .min(1, 'Must be greater than or equal to 1');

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

const schemas = {
  sessionBody: z
    .object({
      email: z
        .string({ required_error: 'A valid email is required' })
        .trim()
        .email('A valid email is required'),
      name: z.string().trim().min(1).max(80).optional(),
    })
    .strict(),

  coursesQuery: z.object({
    ...paginationFields,
  }),

  courseIdParam: z.object({
    courseId: z.string().trim().min(1).max(80),
  }),

  createCourseBody: z
    .object({
      courseId: z.string().trim().min(2).max(80),
      title: z.string().trim().min(2).max(160),
      description: z.string().max(1000).optional(),
      level: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
      totalLessons: z.number().int().min(0).optional(),
      category: z.string().trim().max(80).optional(),
    })
    .strict(),

  lessonIdParam: z.object({
    lessonId: positiveInt,
  }),

  lessonsQuery: z.object({
    courseId: z.string().trim().min(1).max(80).optional(),
    level: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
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
        .min(1, 'Answer cannot be empty'),
    })
    .strict(),

  createLessonBody: z
    .object({
      lessonId: positiveInt,
      courseId: z.string().trim().min(1).max(80),
      title: z.string().trim().min(1).max(160),
      level: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
      minutes: positiveInt,
      order: positiveInt,
      sections: z.array(z.record(z.any())).optional(),
      keyTakeaway: z.string().optional(),
      learningOutcomes: z.array(z.string()).optional(),
      resources: z.array(z.record(z.any())).optional(),
      video: z.record(z.any()).optional(),
    })
    .strict(),

  puzzlesQuery: z.object({
    courseId: z.string().trim().min(1).max(80).optional(),
    lessonId: positiveInt.optional(),
    ...paginationFields,
  }),

  puzzleIdParam: z.object({
    puzzleId: positiveInt,
  }),

  submitPuzzleBatchBody: z
    .object({
      lessonId: positiveInt,
      courseId: z.string().trim().min(1).max(80).optional().default('react-fundamentals'),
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
    courseId: z.string().trim().min(1).max(80).optional().default('react-fundamentals'),
    userId: z.string().trim().max(160).optional(),
    userEmail: z.string().trim().max(160).optional(),
  }),

  completeLessonBody: z
    .object({
      lessonId: positiveInt,
      courseId: z.string().trim().min(1).max(80).optional().default('react-fundamentals'),
    })
    .strict(),
};

module.exports = { validate, schemas };
