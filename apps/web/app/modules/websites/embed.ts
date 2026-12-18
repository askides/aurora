/**
 * The HTML that embeds a public dashboard in another site: an iframe in
 * embed mode, and a few lines that grow it to the dashboard's height. The
 * listener only trusts messages from this instance's origin and only resizes
 * the frame that sent them.
 */
export function embedSnippet(origin: string, wid: string, name: string) {
  const src = `${origin}/websites/${wid}/s/analytics?embed=true&theme=light`;

  const title = name.replace(/[&<>"']/g, (char) => {
    return `&#${char.charCodeAt(0)};`;
  });

  return [
    `<iframe data-aurora-embed src="${src}" title="${title} analytics" loading="lazy" style="width:100%;height:1600px;border:0"></iframe>`,
    `<script>addEventListener("message",function(e){if(e.origin!==${JSON.stringify(origin)}||!e.data||e.data.type!=="aurora:height")return;document.querySelectorAll("iframe[data-aurora-embed]").forEach(function(f){if(f.contentWindow===e.source)f.style.height=e.data.height+"px"})})</script>`,
  ].join("\n");
}

export type EmbedOptions = { embed: boolean; transparent: boolean };

/** `?embed=true` drops the page chrome; `&background=transparent` its fill. */
export function embedOptions(params: URLSearchParams): EmbedOptions {
  const embed = params.get("embed") === "true";

  return { embed, transparent: embed && params.get("background") === "transparent" };
}
