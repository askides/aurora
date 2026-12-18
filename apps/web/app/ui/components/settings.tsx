import { Link, useSearchParams } from "react-router";
import { cn } from "~/ui/lib/utils";
import { Page } from "./page-header";

export type SettingsSection = { id: string; label: string };

/** The section the URL names, or the first one. */
export function useSettingsSection<const T extends readonly SettingsSection[]>(
  sections: T,
): T[number]["id"] {
  const [searchParams] = useSearchParams();
  const asked = searchParams.get("section");

  const found = sections.find((section) => {
    return section.id === asked;
  });

  return (found ?? sections[0]).id;
}

/**
 * A settings screen: one narrow column in the middle of the page, with its
 * sections behind a row of links so each one is short. The section lives in
 * the URL (`?section=members`), so it can be linked to and survives a save.
 */
export function SettingsPage({
  header,
  sections,
  active,
  children,
}: {
  header: React.ReactNode;
  sections: readonly SettingsSection[];
  active: string;
  children: React.ReactNode;
}) {
  return (
    <Page className="mx-auto w-full max-w-2xl gap-5">
      {header}

      <nav aria-label="Settings sections" className="-mb-1 flex gap-1 overflow-x-auto border-b">
        {sections.map((section) => {
          const current = section.id === active;

          return (
            <Link
              key={section.id}
              to={`?section=${section.id}`}
              replace
              preventScrollReset
              aria-current={current ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 px-2.5 py-2 text-sm whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                current
                  ? "border-primary font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {section.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-col gap-4">{children}</div>
    </Page>
  );
}
