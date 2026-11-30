import { z } from "zod";

/**
 * Unified parser output contract that all adapters must satisfy.
 * This ensures polymorphic handling across Beamer, PPTX, Org, Reveal, etc.
 */

/**
 * Canonical parser identifiers accepted by the parser adapters.
 */
export const ParserTypeSchema = z
  .enum([
    "markdown",
    "source-code",
    "reveal-html",
    "pptx",
    "odp",
    "beamer",
    "jupyter",
    "tikz",
    "org",
    "csv",
    "image",
    "video",
    "pdf",
  ])
  .describe("Parser adapter identifier selected for each source file.");

export const PptxLayoutElementSchema = z
  .object({
    id: z.string(),
    type: z.enum(["text", "image", "table", "shape"]),
    role: z.enum([
      "title",
      "body",
      "picture",
      "background",
      "table",
      "geometry",
      // Marcado pelo parser quando um textbox continha APENAS um URL http(s)
      // e foi promovido a image element. O asset resolver usa essa tag para
      // saber que a ref veio de intencao explicita de imagem.
      "standalone-url-image",
    ]),
    text: z.string().optional(),
    src: z.string().optional(),
    alt: z.string().optional(),
    geometryType: z.string().optional(),
    rows: z.array(z.array(z.string())).optional(),
    columnAlignments: z.array(z.string().nullable()).optional(),
    bounds: z.object({
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number(),
    }),
    style: z
      .object({
        fontSizePx: z.number().optional(),
        backgroundColor: z.string().optional(),
        fillColor: z.string().optional(),
        strokeColor: z.string().optional(),
        strokeWidthPx: z.number().nullable().optional(),
      })
      .optional(),
  })
  .describe(
    "Absolute-positioned PPTX layout element preserved for faithful rendering.",
  );

export const PptxLayoutSchema = z
  .object({
    slideSize: z
      .object({
        cx: z.number(),
        cy: z.number(),
      })
      .optional(),
    elements: z.array(PptxLayoutElementSchema).optional(),
  })
  .describe(
    "Canonical PPTX layout snapshot preserved from parser normalization.",
  );

export const PptxMetaSchema = z
  .object({
    layoutName: z.string().optional(),
    backgroundColor: z.string().optional(),
    backgroundImage: z.string().optional(),
    backgroundImages: z.array(z.string()).optional(),
    speakerNotes: z.string().optional(),
    layout: PptxLayoutSchema.optional(),
  })
  .describe("PPTX-specific metadata preserved after normalization.");

/**
 * Raw ingestion output from a parser's ingest() phase.
 * Each parser may produce format-specific intermediate representations.
 */
export const IngestionOutputSchema = z
  .object({
    rawContent: z.string().optional().describe("Raw unparsed content"),
    buffer: z.instanceof(Buffer).optional().describe("Binary content buffer"),
    metadata: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Format-specific ingestion metadata"),
  })
  .passthrough()
  .describe("Parser ingest() output with format-specific extensions allowed");

/**
 * Parsed intermediate representation from a parser's parse() phase.
 * Each parser produces format-specific structures that will be normalized.
 */
export const ParsedOutputSchema = z
  .object({
    slides: z
      .array(
        z
          .object({
            title: z.string().optional(),
            content: z.string().optional(),
            type: z.string().optional(),
          })
          .passthrough(),
      )
      .optional()
      .describe("Slides with format-specific fields preserved"),
    metadata: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Format-specific parse metadata"),
  })
  .passthrough()
  .describe("Parser parse() output with format-specific extensions allowed");

/**
 * Normalized output from a parser's normalize() phase.
 * This is the canonical unified format all parsers must produce.
 */
const NormalizedParserSlideSchema = z
  .object({
    type: z
      .string()
      .min(1)
      .describe(
        "Target renderer type. When `markdown`, adapters must emit canonical markdown and leave final HTML derivation to the renderer.",
      ),
    title: z.string().min(0).describe("Slide title or heading"),
    content: z
      .string()
      .describe(
        "Canonical slide content emitted by parser normalization. Use markdown when type is `markdown`; otherwise preserve the renderer-native payload format.",
      ),
    isSubtopic: z
      .boolean()
      .default(false)
      .describe("Marks slides that render as subtopics"),
    htmlContent: z
      .string()
      .optional()
      .describe(
        "Native HTML emitted directly by specialized non-markdown renderers. Parser adapters must not populate this for `markdown` slides.",
      ),
    order: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .describe("Slide ordering within source"),
    linkedAssetIds: z
      .array(z.string().uuid())
      .default([])
      .describe("Asset IDs referenced in this slide"),

    // Format-specific metadata preserved through normalization
    beamerMeta: z
      .object({
        section: z.string().optional(),
        subsection: z.string().optional(),
        tocSectionSlug: z.string().optional(),
        tocSubsectionSlug: z.string().optional(),
        // Presentation-level frontmatter (\title, \author, \institute, \date)
        presentationTitle: z.string().optional(),
        author: z.string().optional(),
        institute: z.string().optional(),
        date: z.string().optional(),
      })
      .optional()
      .describe("Beamer-specific metadata"),

    pptxMeta: PptxMetaSchema.optional().describe("PPTX-specific metadata"),

    orgMeta: z
      .object({
        level: z.number().int().nonnegative().optional(),
        tags: z.array(z.string()).optional(),
        /** Org TODO/DONE/CANCELED keyword on the heading, if present. */
        todoKeyword: z.string().optional(),
        /** Org priority cookie: "A", "B", "C", etc. */
        priority: z.string().optional(),
      })
      .optional()
      .describe("Org-mode-specific metadata"),

    revealMeta: z
      .object({
        slideClass: z.string().optional(),
        dataAttributes: z.record(z.string(), z.unknown()).optional(),
      })
      .optional()
      .describe("Reveal HTML-specific metadata"),

    // Activity and interactive content support
    quiz: z
      .object({
        question: z.string(),
        questionHtml: z.string().optional(),
        options: z.array(
          z.object({
            id: z.string(),
            text: z.string(),
            correct: z.boolean().optional(),
          }),
        ),
      })
      .optional(),

    openResponse: z
      .object({
        prompt: z.string(),
        promptHtml: z.string().optional(),
        inputType: z.enum(["text", "file"]).optional(),
        maxLength: z.number().int().positive().optional(),
      })
      .optional(),

    clock: z
      .object({
        duration: z.number().int().nonnegative(),
        title: z.string().optional(),
        mode: z
          .enum(["timer", "activity", "break", "countdown", "focus"])
          .optional(),
        note: z.string().optional(),
        kicker: z.string().optional(),
        bullets: z.array(z.string()).optional(),
      })
      .optional(),

    figure: z
      .object({
        src: z.string(),
        alt: z.string().optional(),
        caption: z.string().optional(),
        source: z.string().optional(),
      })
      .optional(),

    mathPlotMetadata: z
      .array(z.record(z.string(), z.unknown()))
      .optional()
      .describe("Math interaction metadata for equation actions"),

    inlineActivities: z
      .array(z.unknown())
      .optional()
      .describe("Inline live activities"),
  })
  .passthrough()
  .superRefine((slide, ctx) => {
    if (
      slide.type === "markdown" &&
      typeof slide.htmlContent === "string" &&
      slide.htmlContent.length > 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["htmlContent"],
        message:
          "Markdown parser output must not include htmlContent; the renderer derives it after normalization.",
      });
    }
  });

export const NormalizedParserOutputSchema = z
  .object({
    parserVersion: z
      .string()
      .default("2.0.0")
      .describe("Semantic version of the parser output contract"),
    title: z
      .string()
      .min(1)
      .describe("Presentation title from source metadata or filename"),
    slides: z
      .array(NormalizedParserSlideSchema)
      .describe(
        "Normalized slides matching canonical UnifiedSlideObject shape with parser-owned content and optional native HTML for specialized renderers only",
      ),

    coverMetadata: z
      .object({
        title: z.string().optional(),
        professorName: z.string().optional(),
        institutionName: z.string().optional(),
        professorEmail: z.string().optional(),
      })
      .optional()
      .describe(
        "Presentation cover metadata extracted from a `:::header` directive, if present.",
      ),

    linkedAssets: z
      .array(
        z.object({
          assetId: z.string().uuid().optional(),
          name: z.string().min(1).optional(),
          origin: z
            .enum([
              "batch-upload",
              "lesson-asset",
              "remote",
              "embedded",
              "generated",
            ])
            .optional(),
          resolvedUrl: z.string().optional(),
          mimeType: z.string().optional().describe("Asset MIME type"),
          sizeBytes: z
            .number()
            .int()
            .nonnegative()
            .optional()
            .describe("Asset size in bytes"),
        }),
      )
      .default([])
      .describe("Assets collected during normalization"),

    diagnostics: z
      .array(
        z.object({
          severity: z.enum(["info", "warning", "error"]),
          code: z.string().min(1),
          message: z.string().min(1),
          hint: z.string().optional(),
          line: z.number().int().positive().optional(),
          col: z.number().int().positive().optional(),
          sourceStart: z.number().int().nonnegative().optional(),
          sourceEnd: z.number().int().nonnegative().optional(),
        }),
      )
      .default([])
      .describe("Diagnostics emitted during normalization"),
  })
  .describe("Canonical unified output from parser normalize() phase");

/**
 * Parser adapter lifecycle contract.
 * All parser adapters must implement this interface.
 */
export const ParserAdapterContractSchema = z
  .object({
    parserType: ParserTypeSchema.describe("Unique parser identifier"),
    probe: z.function().describe("Returns true if adapter handles this file"),
    ingest: z.function().describe("Loads and stages file content"),
    parse: z
      .function()
      .describe("Parses ingested content to intermediate format"),
    normalize: z
      .function()
      .describe("Normalizes parsed output to unified schema"),
    collectAssets: z
      .function()
      .optional()
      .describe("Collects asset references from parsed output"),
    emitDiagnostics: z
      .function()
      .optional()
      .describe("Emits diagnostics for parse phases"),
  })
  .passthrough()
  .describe("Parser adapter lifecycle contract");
