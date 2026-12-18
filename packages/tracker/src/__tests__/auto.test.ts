import { describe, expect, it } from "vitest";
import { autoOptions, classifyLink, DOWNLOAD, formLabel, OUTBOUND } from "../auto";

const here = { href: "https://site.example/blog/post", hostname: "site.example" };

describe("classifyLink", () => {
  const all = { outbound: true, downloads: ["pdf"], forms: false };

  it("calls a file a download even when it is hosted elsewhere", () => {
    expect(classifyLink("https://cdn.example/a/b.pdf?sig=1", here, all)).toEqual([
      DOWNLOAD,
      { url: "https://cdn.example/a/b.pdf" },
    ]);
  });

  it("ignores links that stay on the site, or are not web links at all", () => {
    expect(classifyLink("/pricing", here, all)).toBeNull();
    expect(classifyLink("mailto:hi@site.example", here, all)).toBeNull();
    expect(classifyLink("javascript:void(0)", here, all)).toBeNull();
    expect(classifyLink("http://[bad", here, all)).toBeNull();
  });

  it("only reports the kinds it was switched on for", () => {
    const none = { outbound: false, downloads: null, forms: false };

    expect(classifyLink("https://elsewhere.example/", here, none)).toBeNull();
    expect(classifyLink("https://elsewhere.example/", here, all)?.[0]).toBe(OUTBOUND);
  });
});

describe("autoOptions", () => {
  it("reads each switch off its own attribute", () => {
    const script = document.createElement("script");

    expect(autoOptions(script)).toEqual({ outbound: false, downloads: null, forms: false });

    script.setAttribute("aurora-downloads", "");
    script.setAttribute("aurora-forms", "");

    const options = autoOptions(script);

    expect(options.forms).toBe(true);
    expect(options.downloads).toContain("pdf");
  });
});

describe("formLabel", () => {
  it("prefers the form's id or name, then where it posts", () => {
    const form = document.createElement("form");

    form.setAttribute("action", "/subscribe?x=1");
    expect(formLabel(form, here.href)).toBe("/subscribe");

    form.setAttribute("name", "signup");
    expect(formLabel(form, here.href)).toBe("signup");
  });
});
