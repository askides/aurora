import type { Props } from "./types";

/**
 * Events the script can report by itself, each switched on by an attribute on
 * its own tag — nothing here runs unless the site asked for it:
 *
 *   <script src=".../tracker.js" aurora-id="…" aurora-outbound aurora-downloads
 *           aurora-forms></script>
 *
 * - `aurora-outbound`: a click on a link to another site.
 * - `aurora-downloads`: a click on a link to a file. The attribute's value can
 *   name more extensions, comma-separated (`aurora-downloads="sketch,fig"`).
 * - `aurora-forms`: a form being submitted.
 * - `aurora-404`: put on the tag of the site's not-found page, it reports one
 *   `404` event per view of it.
 *
 * Every one of them is an ordinary custom event, so it lands in Goals with the
 * same counts, filters and props as one the site sends itself.
 */

export const OUTBOUND = "Outbound link";
export const DOWNLOAD = "File download";
export const FORM = "Form submit";
export const NOT_FOUND = "404";

// One string rather than an array literal: it minifies to a third of the size.
export const DOWNLOAD_EXTENSIONS =
  "pdf zip gz tgz rar 7z dmg pkg exe msi deb rpm apk csv xls xlsx doc docx ppt pptx odt txt epub mp3 mp4 mov wav".split(
    " ",
  );

export type AutoOptions = {
  outbound: boolean;
  downloads: string[] | null;
  forms: boolean;
};

/** Which automatic events this tag asked for. */
export const autoOptions = (script: Element): AutoOptions => {
  const downloads = script.getAttribute("aurora-downloads");

  return {
    outbound: script.hasAttribute("aurora-outbound"),
    downloads:
      downloads === null
        ? null
        : [
            ...DOWNLOAD_EXTENSIONS,
            ...downloads
              .split(",")
              .map((ext) => {
                return ext.trim().replace(/^\./, "").toLowerCase();
              })
              .filter(Boolean),
          ],
    forms: script.hasAttribute("aurora-forms"),
  };
};

/**
 * A link's address with its query and fragment cut off. Those are where a
 * download token, a signed URL or a tracking id on somebody else's site lives,
 * and the dashboard only needs to say which link was followed.
 */
export const linkTarget = (href: string, base: string): URL | null => {
  try {
    const url = new URL(href, base);

    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};

const bare = (url: URL) => {
  return `${url.origin}${url.pathname}`;
};

const extensionOf = (url: URL) => {
  const last = url.pathname.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");

  return dot > 0 ? last.slice(dot + 1).toLowerCase() : "";
};

/**
 * What one click on a link should report, if anything. A download wins over
 * outbound, so a PDF hosted on a CDN is a download rather than a departure.
 */
export const classifyLink = (
  href: string,
  location: { href: string; hostname: string },
  options: AutoOptions,
): [string, Props] | null => {
  const url = linkTarget(href, location.href);

  if (!url) {
    return null;
  }

  if (options.downloads && options.downloads.includes(extensionOf(url))) {
    return [DOWNLOAD, { url: bare(url) }];
  }

  if (options.outbound && url.hostname !== location.hostname) {
    return [OUTBOUND, { url: bare(url) }];
  }

  return null;
};

/** The form's own name for itself, or where it posts to. */
export const formLabel = (form: HTMLFormElement, base: string): string => {
  const named = form.getAttribute("id") || form.getAttribute("name");

  if (named) {
    return named;
  }

  const action = linkTarget(form.getAttribute("action") || base, base);

  return action ? action.pathname : "form";
};

/**
 * Registers the listeners the options ask for. Capture phase, so a page that
 * stops propagation cannot hide the click; passive, so this can never delay
 * the navigation it is reporting.
 *
 * Middle clicks arrive as `auxclick`, not `click`, and open a link just as
 * surely, so both are read.
 */
export const listen = (
  options: AutoOptions,
  report: (name: string, props: Props) => void,
  wrap: <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => void,
) => {
  if (options.outbound || options.downloads) {
    const onLink = wrap((event: MouseEvent) => {
      if (event.type === "auxclick" && event.button !== 1) {
        return;
      }

      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]") as HTMLAnchorElement | null;

      if (!link) {
        return;
      }

      const found = classifyLink(link.getAttribute("href") ?? "", location, options);

      if (found) {
        report(found[0], found[1]);
      }
    });

    document.addEventListener("click", onLink, { capture: true, passive: true });
    document.addEventListener("auxclick", onLink, { capture: true, passive: true });
  }

  if (options.forms) {
    document.addEventListener(
      "submit",
      wrap((event: SubmitEvent) => {
        const form = event.target as HTMLFormElement | null;

        if (form && form.tagName === "FORM") {
          report(FORM, { form: formLabel(form, location.href) });
        }
      }),
      { capture: true, passive: true },
    );
  }
};
