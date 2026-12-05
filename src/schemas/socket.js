import { z } from "zod";

const MAX_ANSWER_BYTES = 16 * 1024;

/**
 * Schema for initial WebSocket Authentication handshake.
 * Expected in socket.handshake.auth.
 * @type {z.ZodObject<{token: z.ZodString}>}
 */
export const socketAuthSchema = z
  .object({
    token: z
      .string()
      .min(1, "Token is required")
      .describe(
        "JWT Capability Token containing jti, sessionId, role and scope.",
      ),
  })
  .describe("WebSocket client handshake initialization payload.");

/**
 * Schema for a student answer event.
 * Flexible for multiple answer types (multiple-choice string, array, etc).
 * @type {z.ZodObject<{questionId: z.ZodString, answer: z.ZodAny, timestamp: z.ZodNumber}>}
 */
export const studentAnswerSchema = z
  .object({
    questionId: z
      .string()
      .uuid()
      .describe("A UUID representing the specific question being answered."),
    answer: z
      .any()
      .describe(
        "The student answer payload. Can be string, array, or object depending on question format.",
      ),
    timestamp: z
      .number()
      .int()
      .positive()
      .describe("Client-side UNIX timestamp of when the answer was submitted."),
  })
  .superRefine((value, ctx) => {
    let sizeBytes;
    try {
      sizeBytes = Buffer.byteLength(JSON.stringify(value.answer) ?? "", "utf8");
    } catch {
      sizeBytes = Infinity;
    }
    if (sizeBytes > MAX_ANSWER_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "answer exceeds maximum allowed size",
        path: ["answer"],
      });
    }
  })
  .describe("Payload sent by a student when answering an active question.");

/**
 * Schema for universal teacher broadcasts towards the session room.
 * Typical use cases: changing slides, warning time limits.
 * @type {z.ZodObject<{message: z.ZodString, type: z.ZodEnum<['info', 'warning', 'action', 'end_session']>, timestamp: z.ZodOptional<z.ZodNumber>}>}
 */
export const teacherBroadcastSchema = z
  .object({
    message: z
      .string()
      .min(1)
      .describe("The command or content to be broadcasted to students."),
    type: z
      .enum(["info", "warning", "action", "end_session"])
      .describe(
        "Categorization of the broadcast event for proper frontend handling.",
      ),
    timestamp: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Optional timestamp marking the exact broadcast time."),
  })
  .describe(
    "Command payload triggered by the teacher, targeted to all students in room.",
  );

export const NextSlideSchema = z.object({
  slideIndex: z
    .number()
    .int()
    .min(0)
    .describe("The index of the newly navigated slide."),
});

/**
 * Subscribe de um documento individual de rascunho. O `studentId` é apenas um
 * seletor para o professor; para aluno a identidade vem do token.
 */
export const codeDraftSubscribeSchema = z
  .object({
    activityId: z.string().trim().min(1).max(120),
    studentId: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z.string().trim().min(1).max(120).optional(),
    ),
  })
  .describe("Payload de `code:draft:subscribe`.");
