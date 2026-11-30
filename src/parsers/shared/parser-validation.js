import { NormalizedParserOutputSchema } from "../../contracts/parser-output.contract.js";

/**
 * ParserValidationService: Enforces the unified parser output contract.
 *
 * Ensures that all parser adapters (Beamer, PPTX, Org, Reveal, etc.)
 * return data that satisfies the NormalizedParserOutputSchema.
 *
 * This is critical for polymorphic handling and frontend type safety.
 */
class ParserValidationService {
  /**
   * Validates a normalized parser output against the unified contract.
   *
   * @param {Object} output - Parser normalize() output to validate
   * @param {string} parserType - Parser identifier for error context
   * @returns {Object} Validation result with { success, data, error }
   */
  validateNormalizedOutput(output, parserType = "unknown") {
    try {
      const parsed = NormalizedParserOutputSchema.parse(output);
      return {
        success: true,
        data: parsed,
        error: null,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: {
          parserType,
          message: err.message,
          issues: err.issues || err.errors || [],
          rawError: err,
        },
      };
    }
  }

  /**
   * Validates a batch of parser outputs (multiple slides from one parser).
   * Returns detailed diagnostics for each slide.
   *
   * @param {Array<Object>} outputs - Array of parser outputs
   * @param {string} parserType - Parser identifier for error context
   * @returns {Object} Batch validation result
   */
  validateBatch(outputs, parserType = "unknown") {
    const results = [];
    let hasErrors = false;

    for (let i = 0; i < outputs.length; i++) {
      const result = this.validateNormalizedOutput(outputs[i], parserType);
      results.push({
        index: i,
        ...result,
      });
      if (!result.success) {
        hasErrors = true;
      }
    }

    return {
      parserType,
      totalCount: outputs.length,
      validCount: results.filter((r) => r.success).length,
      invalidCount: results.filter((r) => !r.success).length,
      hasErrors,
      results,
    };
  }

  /**
   * Ensures a slide has all required fields for presentation building.
   * Returns a normalized slide object safe to pass downstream.
   *
   * @param {Object} slide - Parser-provided slide
   * @param {number} slideIndex - Position in parsed source
   * @param {string} parserType - Parser type for default values
   * @returns {Object} Normalized slide with all required fields
   */
  normalizeSlide(slide, slideIndex = 0, parserType = "unknown") {
    const normalized = {
      // Core required fields
      type: slide.type || parserType,
      title: slide.title || `Slide ${slideIndex + 1}`,
      content: slide.content || "",
      isSubtopic: slide.isSubtopic ?? false,
      order: slide.order ?? slideIndex,

      // Optional HTML rendering
      ...(slide.htmlContent && { htmlContent: slide.htmlContent }),

      // Asset tracking
      linkedAssetIds: slide.linkedAssetIds ?? [],

      // Format-specific metadata (preserved pass-through)
      ...(slide.beamerMeta && { beamerMeta: slide.beamerMeta }),
      ...(slide.pptxMeta && { pptxMeta: slide.pptxMeta }),
      ...(slide.orgMeta && { orgMeta: slide.orgMeta }),
      ...(slide.revealMeta && { revealMeta: slide.revealMeta }),

      // Activity support
      ...(slide.quiz && { quiz: slide.quiz }),
      ...(slide.openResponse && { openResponse: slide.openResponse }),
      ...(slide.clock && { clock: slide.clock }),
      ...(slide.figure && { figure: slide.figure }),
      ...(slide.mathPlotMetadata && {
        mathPlotMetadata: slide.mathPlotMetadata,
      }),
      ...(slide.inlineActivities && {
        inlineActivities: slide.inlineActivities,
      }),
    };

    return normalized;
  }

  /**
   * Wraps a parser's normalize() method to enforce validation.
   * Returns the normalized output only if validation passes.
   *
   * @param {Object} parser - Parser adapter instance
   * @param {Object} context - normalize() context { parsed, file, settings }
   * @returns {Promise<Object>} Validated normalized output or throws
   */
  async validateNormalizePhase(parser, context) {
    // Call the parser's normalize method
    const output = await parser.normalize(context);

    // Validate against the unified schema
    const validation = this.validateNormalizedOutput(output, parser.parserType);
    if (!validation.success) {
      const err = new Error(
        `[${parser.parserType}] Normalized output violates UnifiedSlideObject contract: ${validation.error.message}`,
      );
      err.validationError = validation.error;
      throw err;
    }

    return validation.data;
  }

  /**
   * Creates a diagnostic message for validation failure.
   *
   * @param {Object} validation - Validation result from validateNormalizedOutput()
   * @returns {Object} Diagnostic object suitable for ParseDiagnosticSchema
   */
  createDiagnostic(validation) {
    return {
      severity: "error",
      code: "PARSER_VALIDATION_FAILED",
      message: `Parser ${validation.error.parserType} output does not match unified contract: ${validation.error.message}`,
      details: {
        parserType: validation.error.parserType,
        issues: validation.error.issues,
      },
    };
  }
}

export default new ParserValidationService();
