import { Outlet } from "react-router";
import { requireUser } from "~/features/auth/server/session.server";
import { getUserWebsites } from "~/features/sites/server/queries.server";
import { AppShell } from "~/shell/app-shell";
import type { Route } from "./+types/layout";

/**
 * Auth gate for the whole authenticated area. Replaces the client-side
 * <AuthenticatedRoute> wrapper — unauthenticated requests never reach the
 * child loaders, and no user data is sent to the browser before the check.
 *
 * The website list is loaded here because the shell's switcher and breadcrumb
 * need it on every screen; child routes would each have to refetch it.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const websites = await getUserWebsites(user.id);

  return { user, websites };
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const { user, websites } = loaderData;

  return (
    <AppShell user={user} websites={websites}>
      <Outlet />
    </AppShell>
  );
}
