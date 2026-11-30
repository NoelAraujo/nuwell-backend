import { describe, it, expect } from "vitest";
import { replaceVideoDirectivesSync } from "./video-directive.js";

describe("Video Directive Parser", () => {
  describe("replaceVideoDirectivesSync", () => {
    it("parses simple video directive with source", () => {
      const input = `Text before
:::video source=video.mp4
:::
Text after`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("md-video");
      expect(result).toContain("video.mp4");
      expect(result).toContain("Text before");
      expect(result).toContain("Text after");
    });

    it("extracts source from header attribute", () => {
      const input = `:::video source="https://example.com/video.mp4"
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("https://example.com/video.mp4");
    });

    it("extracts source from body line", () => {
      const input = `:::video
source: video.mp4
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("video.mp4");
    });

    it("detects video URL by file extension", () => {
      const input = `:::video
https://example.com/movie.webm
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("movie.webm");
    });

    it("supports various video formats", () => {
      const formats = ["mp4", "webm", "ogg", "mov", "m4v"];
      formats.forEach((fmt) => {
        const input = `:::video
video.${fmt}
:::`;
        const result = replaceVideoDirectivesSync(input);
        expect(result).toContain(`video.${fmt}`);
      });
    });

    it("includes poster attribute when provided", () => {
      const input = `:::video source=video.mp4 poster=poster.jpg
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain('poster="poster.jpg"');
    });

    it("adds video caption from body", () => {
      const input = `:::video source=video.mp4
This is the video caption
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("md-video-caption");
      expect(result).toContain("This is the video caption");
    });

    it("handles multi-line captions", () => {
      const input = `:::video source=video.mp4
First line of caption
Second line of caption
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("First line of caption");
      expect(result).toContain("Second line of caption");
    });

    it("ignores empty lines in caption", () => {
      const input = `:::video source=video.mp4

Caption text

:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("Caption text");
    });

    it("handles quoted values in header", () => {
      const input = `:::video source="video.mp4" poster='poster.jpg'
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("video.mp4");
      expect(result).toContain("poster.jpg");
    });

    it("supports localasset:// protocol", () => {
      const input = `:::video source=localasset://video/myvideo.mp4
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("localasset://video/myvideo.mp4");
    });

    it("supports absolute paths", () => {
      const input = `:::video source=/videos/myvideo.mp4
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("/videos/myvideo.mp4");
    });

    it("handles relative paths", () => {
      const input = `:::video source=videos/myvideo.mp4
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("videos/myvideo.mp4");
    });

    it("escapes HTML in caption", () => {
      const input = `:::video source=video.mp4
Caption with <script>alert('xss')</script>
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("&lt;script&gt;");
      expect(result).not.toContain("<script>");
    });

    it("escapes HTML in source URL", () => {
      const input = `:::video source="video.mp4?param=<img src=x>"
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("&lt;img");
    });

    it("adds controls, preload, and playsinline attributes", () => {
      const input = `:::video source=video.mp4
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("controls");
      expect(result).toContain('preload="metadata"');
      expect(result).toContain("playsinline");
    });

    it("ignores missing source gracefully", () => {
      const input = `:::video
This is not a video URL
:::`;
      const result = replaceVideoDirectivesSync(input);
      expect(result).toContain("md-video-wrap");
      expect(result).toContain("A diretiva :::video precisa de");
    });
  });
});
