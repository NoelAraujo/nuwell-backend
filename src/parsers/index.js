import { BlockParserRegistry } from "./registry.js";
import { TRIGGER as figureTrigger, parseFigureBlock } from "./blocks/figure.js";
import { TRIGGER as quizTrigger, parseQuizBlock } from "./blocks/quiz.js";
import {
  TRIGGER as openResponseTrigger,
  parseOpenResponseBlock,
} from "./blocks/open-response.js";
import { TRIGGER as clockTrigger, parseClockBlock } from "./blocks/clock.js";
import { TRIGGER as poolTrigger, parsePoolBlock } from "./blocks/pool.js";

/**
 * Shared registry of block parsers available to markdown and lesson parsing flows.
 */
export const blockParserRegistry = new BlockParserRegistry()
  .register(figureTrigger, parseFigureBlock)
  .register(quizTrigger, parseQuizBlock)
  .register(poolTrigger, parsePoolBlock)
  .register(openResponseTrigger, parseOpenResponseBlock)
  .register(clockTrigger, parseClockBlock);
