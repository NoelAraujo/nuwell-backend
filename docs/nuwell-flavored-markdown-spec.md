# Nuwell Flavored Markdown (NFM) Specification

This document defines the canonical unified AST (Abstract Syntax Tree) and canonical markdown dialect used by the Nuwell Backend. All parser adapters (Markdown, Beamer, PPTX, Org, Reveal HTML) must emit content conforming to this specification to ensure polymorphic downstream processing.

## 1. Unified Slide Object Contract

At the highest level, the parser normalization pipeline produces an array of unified slides matching the `NormalizedParserOutputSchema` in `src/contracts/parser-output.contract.js`.

### 1.1 Essential Structure

```typescript
{
  type: string;             // Renderer type: 'markdown', 'beamer', 'pptx', etc.
  title: string;            // Slide title or heading
  content: string;          // Normalized Nuwell Flavored Markdown or sanitized HTML
  order: number;            // 0-indexed position within source
  isSubtopic: boolean;      // Maps to reveal.js vertical slides (e.g. Markdown `---` vs `----`)
  linkedAssetIds: string[]; // UUIDs of assets resolved via AssetRegistryService
}
```

### 1.2 Format-Specific Metadata

While content is normalized to Markdown/HTML, structural semantics that dictate rendering logic are preserved via `*Meta` fields:

- **`beamerMeta`**: Preserves `\section{}`, `\subsection{}`, and `\title{}` metadata.
- **`pptxMeta`**: Preserves exact absolute layout geometry, slide background colors, layout types, and speaker notes.
- **`orgMeta`**: Preserves org heading levels, `TODO` keywords, tags, and priorities.
- **`revealMeta`**: Preserves slide-level classes and data attributes (`data-background`, `data-transition`).

By keeping this metadata orthogonal to `content`, rendering logic is decoupled from text parsing.

---

## 2. Nuwell Interactive Directives

The NFM dialect extends basic Markdown with the `:::` block directive syntax to declare interactive widgets natively supported by the backend pipeline (`src/parsers/structured-blocks.js`).

### 2.1 Quiz (`:::quiz`)

A multiple-choice question. Options starting with `(x)` or `[x]` are marked correct.

```markdown
:::quiz
What is the primary function of the PresentationBuilder?
( ) To handle socket connections
(x) To orchestrate the parser adapter lifecycle
( ) To run PostgreSQL queries
:::
```

### 2.2 Open Response (`:::open-response`)

A free-text or file-upload prompt.

```markdown
:::open-response
Describe the advantages of the Adapter pattern used for Nuwell parsers.
:::
```

### 2.3 Clock / Timer (`:::clock`)

An interactive timer or countdown block.

```markdown
:::clock mode=timer
05:00
:::
```

_Supported modes: `timer`, `activity`, `break`, `countdown`, `focus`._

### 2.4 Figure (`:::figure`)

An augmented image block supporting captions.

```markdown
:::figure
src: assets/diagram.png
caption: Nuwell Parser Architecture
:::
```

### 2.5 LaTeX TikZ (`:::tikz`)

A block for rendering raw embedded TikZ code into SVGs or interactive types.

```markdown
:::tikz
\begin{tikzpicture}
\draw (0,0) circle (1);
\end{tikzpicture}
:::
```

_Note: Using `mode=typing` forces it to an interactive typing exercise._

### 2.6 Presentation Header (`:::header`)

Frontmatter block for top-level metadata definition.

```markdown
:::header
Title: Advanced Parser Patterns
Name: John Doe
Institution: Nuwell University
:::
```

---

## 3. Implementation Guidelines

1. **Extraction**: The parser normalization pipeline owns the extraction of these directives via `parseStructuredBlocks()`. Frontend applications SHOULD NOT re-parse markdown to discover interactive blocks; they rely on the `quiz`, `openResponse`, `clock`, etc. fields populated on the unified slide object.
2. **Normalization**: Non-markdown parsers (e.g. Org or Beamer) MUST emit NFM directives if they wish to create interactive widgets, or emit the equivalent JSON payloads if extending `NormalizedParserOutputSchema` natively.
3. **Asset Governance**: Every embedded image (including inside widgets) MUST be mapped against the `AssetRegistryService` to prevent dead links.

## 4. Semantic Boundary Policy (Content vs Metadata)

To prevent duplication and guarantee uniform behavior, the backend strictly defines where semantics should reside:

### 4.1 What Belongs in Markdown-like Content:

- **Visual Formatting**: Bold, italic, strikethrough, inline code, syntax-highlighted code blocks.
- **Narrative Flow**: Lists (ordered/unordered), blockquotes, horizontal rules (`---`).
- **Inline Math**: Math formulas meant to flow inline with the narrative structure.
- **Unstructured Embeds**: Non-interactive diagrams or floating media where placement is relative to text flow, rather than an absolute canvas position.

### 4.2 What Belongs in Structured Metadata (Zod Contracts):

- **Interactive Widgets**: Quizzes, open-response prompts, and clocks MUST NOT be rendered blindly by a Markdown HTML renderer. Instead, the backend extracts them and places them inside the `quiz: {}`, `openResponse: {}`, etc., slide properties.
- **Slide Hierarchies**: Nested structures (`\section` in Beamer, `* Heading` levels in Org, Reveal HTML wrappers) belong in the Slide Object `beamerMeta.section` or `orgMeta.level`. Not as raw `<h1>` tags scattered in the markdown.
- **Absolute Positioning**: Coordinates (like those from PPTX) MUST be stored in `pptxMeta.layout` explicitly because generic Markdown has no native concept of geometric constraints.
- **Global Settings**: Presentation title, global author data, and theme configurations belong on the overarching presentation wrapper or first-slide metadata, not prepended to every slide's content.

## 5. Responsibility Boundary for `content` vs `htmlContent`

The unified slide object exposes both a canonical source string (`content`) and
a derived rendering artefact (`htmlContent`). The boundary is intentional:

- **Adapter/Parser responsibility**: emit `content` as canonical NFM (or
  sanitized HTML for native-HTML slides). Adapters are the single source of
  truth for the source string.
- **Builder responsibility**: derive `htmlContent` from `content` during the
  compilation pipeline (`SlideCompilationPipeline.renderMarkdownSlidesToHtml`).
  The builder is the only place where markdown is sanitized, math is wrapped,
  and asset URLs are rewritten into the rendered HTML.
- **Legacy `htmlContent` from parsers**: accepted for backwards compatibility
  with older batch payloads. The builder does not overwrite it. When the parser
  also supplied a non-empty `content` alongside the legacy HTML, the builder
  emits a `W_MARKDOWN_HTML_DIVERGENCE` warning diagnostic so the discrepancy
  is observable without changing the on-the-wire contract.
