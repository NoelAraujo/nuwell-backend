import { describe, it, expect } from "vitest";
import {
  resolveVideoEmbed,
  isEmbeddableVideoUrl,
  buildVideoEmbedHtml,
} from "../parsers/formats/shared/video-embed.js";

describe("video-embed resolver", () => {
  it("reconhece YouTube watch, você.be, shorts, live e music", () => {
    const ids = [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?t=30",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/live/dQw4w9WgXcQ",
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://m.youtube.com/embed/dQw4w9WgXcQ",
      "youtube.com/watch?v=dQw4w9WgXcQ",
    ];
    for (const url of ids) {
      const r = resolveVideoEmbed(url);
      expect(r, url).toBeTruthy();
      expect(r.provider).toBe("youtube");
      expect(r.videoId).toBe("dQw4w9WgXcQ");
      // Sempre usa youtube-nocookie (LGPD).
      expect(r.playerUrl).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
      expect(r.thumbnailUrl).toContain(
        "i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      );
    }
  });

  it("reconhece Vimeo pelo id numérico", () => {
    for (const url of [
      "https://vimeo.com/76979871",
      "https://player.vimeo.com/video/76979871",
      "https://vimeo.com/video/76979871",
    ]) {
      const r = resolveVideoEmbed(url);
      expect(r, url).toBeTruthy();
      expect(r.provider).toBe("vimeo");
      expect(r.videoId).toBe("76979871");
      expect(r.thumbnailUrl).toBe("");
    }
  });

  it("reconhece Dailymotion e dai.ly", () => {
    const r = resolveVideoEmbed("https://www.dailymotion.com/video/x8k1z2a");
    expect(r).toBeTruthy();
    expect(r.provider).toBe("dailymotion");
    expect(r.playerUrl).toBe("https://www.dailymotion.com/embed/video/x8k1z2a");
    const r2 = resolveVideoEmbed("https://dai.ly/x8k1z2a");
    expect(r2?.playerUrl).toBe(
      "https://www.dailymotion.com/embed/video/x8k1z2a",
    );
  });

  it("rejeita URLs que nao sao embed de video", () => {
    expect(isEmbeddableVideoUrl("https://example.com/cat.gif")).toBe(false);
    expect(isEmbeddableVideoUrl("https://open.spotify.com/track/123")).toBe(
      false,
    );
    expect(isEmbeddableVideoUrl("https://www.youtube.com/watch")).toBe(false);
    expect(isEmbeddableVideoUrl("https://www.youtube.com/watch?v=short")).toBe(
      false,
    );
    expect(isEmbeddableVideoUrl("not a url")).toBe(false);
  });

  it("buildVideoEmbedHtml escapa atributos", () => {
    const embed = resolveVideoEmbed("https://youtu.be/dQw4w9WgXcQ");
    const html = buildVideoEmbedHtml(embed);
    expect(html).toContain(
      'data-embed-src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0"',
    );
    expect(html).toContain('data-embed-url="https://youtu.be/dQw4w9WgXcQ"');
    expect(html).not.toContain("\\n");
    expect(html).not.toContain("<iframe");
  });
});
