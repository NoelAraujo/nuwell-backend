import { z } from "zod";

export const SlideDataSchema = z.object({
  id: z.string().uuid().or(z.string().min(1, "ID is required")),
  index: z.number().int().min(0, "Index must be positive"),
  type: z.enum(["content", "quiz", "poll", "qa", "media"]).default("content"),
  params: z
    .record(z.any())
    .optional()
    .describe("Additional parameters for the slide content and behavior"),
  // Add other frontend-matching properties here as the interface evolves
});

export const UpdateSlideSchema = z.object({
  body: SlideDataSchema.partial(),
  params: z.object({
    id: z.string(),
  }),
});
