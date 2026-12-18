/**
 * A funnel is an ordered list of steps a visit has to take, each either a page
 * (a path, `*` as a wildcard) or a custom event (by name). Client-safe: the
 * settings form and the dashboard both read and print steps with this.
 */
export type FunnelStep = { kind: "page" | "event"; value: string };

export const MIN_STEPS = 2;
export const MAX_STEPS = 8;

/**
 * One step per line. A line starting with `/` is a page and anything else is
 * a goal's name, which is how the two already look everywhere else on the
 * dashboard: pages are paths, goals are names.
 */
export function parseSteps(text: string): FunnelStep[] {
  return text
    .split(/\r?\n/)
    .map((line) => {
      return line.trim().slice(0, 512);
    })
    .filter(Boolean)
    .map((line): FunnelStep => {
      return line.startsWith("/") ? { kind: "page", value: line } : { kind: "event", value: line };
    });
}

export function formatSteps(steps: FunnelStep[]): string {
  return steps
    .map((step) => {
      return step.value;
    })
    .join("\n");
}

/** Why a set of steps cannot be a funnel, or null when it can. */
export function stepsProblem(steps: FunnelStep[]): string | null {
  if (steps.length < MIN_STEPS) {
    return `A funnel needs at least ${MIN_STEPS} steps, one per line.`;
  }

  if (steps.length > MAX_STEPS) {
    return `A funnel can have at most ${MAX_STEPS} steps.`;
  }

  return null;
}

/** How a step reads on the dashboard. */
export function stepLabel(step: FunnelStep) {
  return step.kind === "page" ? `Visited ${step.value}` : `Completed ${step.value}`;
}
