import { describe, expect, it } from "vitest";
import { embedOptions, embedSnippet } from "../embed";

describe("embedSnippet", () => {
  it("frames the public dashboard and trusts only this origin to resize it", () => {
    const html = embedSnippet("https://stats.example.com", "w1", 'Shop "A" <B>');

    expect(html).toContain(
      'src="https://stats.example.com/websites/w1/s/analytics?embed=true&theme=light"',
    );
    expect(html).toContain('title="Shop &#34;A&#34; &#60;B&#62; analytics"');
    expect(html).toContain('e.origin!=="https://stats.example.com"');
    expect(html).toContain("f.contentWindow===e.source");
  });
});

describe("embedOptions", () => {
  it("is off unless asked, and transparency only applies to an embed", () => {
    expect(embedOptions(new URLSearchParams(""))).toEqual({ embed: false, transparent: false });
    expect(embedOptions(new URLSearchParams("embed=true"))).toEqual({
      embed: true,
      transparent: false,
    });
    expect(embedOptions(new URLSearchParams("background=transparent"))).toEqual({
      embed: false,
      transparent: false,
    });
    expect(embedOptions(new URLSearchParams("embed=true&background=transparent"))).toEqual({
      embed: true,
      transparent: true,
    });
  });
});
