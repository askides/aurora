import { CopyIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useFetcher } from "react-router";
import { toast } from "sonner";
import { ROLE_HINTS, ROLE_LABELS, type SiteRole } from "~/features/sites/shared/roles";
import type { MemberRole } from "~/platform/db/schema";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/ui/primitives/alert-dialog";
import { Badge } from "~/ui/primitives/badge";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Input } from "~/ui/primitives/input";

type Person = { firstname: string; lastname: string; email: string };
type Member = Person & { id: string; user_id: string; role: MemberRole };
type Invite = { id: string; label: string; role: MemberRole; expires_at: Date | string };

export type Team = { owner: Person | undefined; members: Member[]; invites: Invite[] };

const SELECT =
  "h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const fullName = (person: Person) => {
  return `${person.firstname} ${person.lastname}`.trim() || person.email;
};

const day = (value: Date | string) => {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(value));
};

function RoleOptions() {
  return (
    <>
      <option value="viewer">{ROLE_LABELS.viewer}</option>
      <option value="admin">{ROLE_LABELS.admin}</option>
    </>
  );
}

function MemberRow({ member, self }: { member: Member; self: boolean }) {
  const fetcher = useFetcher();

  return (
    <li className="flex items-center justify-between gap-3 p-3">
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">
          {fullName(member)}
          {self && <span className="text-muted-foreground"> (you)</span>}
        </div>
        <div className="truncate text-xs text-muted-foreground">{member.email}</div>
      </div>
      <div className="flex items-center gap-1.5">
        <select
          aria-label={`Role of ${fullName(member)}`}
          className={SELECT}
          defaultValue={member.role}
          onChange={(event) => {
            fetcher.submit(
              { intent: "set-role", member: member.id, role: event.currentTarget.value },
              { method: "post" },
            );
          }}
        >
          <RoleOptions />
        </select>
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="remove-member" />
          <input type="hidden" name="member" value={member.id} />
          <Button
            type="submit"
            variant="ghost"
            size="icon-sm"
            aria-label={self ? "Leave this site" : `Remove ${fullName(member)}`}
          >
            <Trash2Icon />
          </Button>
        </fetcher.Form>
      </div>
    </li>
  );
}

function InviteLink({ link }: { link: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <span className="text-xs font-medium">
        Send this link to the person you are inviting. It works once, for seven days, and will not
        be shown again.
      </span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate font-mono text-xs">{link}</code>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Copy invite link"
          onClick={() => {
            navigator.clipboard.writeText(link).then(
              () => {
                return toast.success("Invite link copied");
              },
              () => {
                return toast.error("Clipboard is blocked. Select the link and copy it.");
              },
            );
          }}
        >
          <CopyIcon />
        </Button>
      </div>
    </div>
  );
}

function TransferOwnership({ members, site }: { members: Member[]; site: string }) {
  const [target, setTarget] = useState(members[0]?.id ?? "");
  const fetcher = useFetcher();

  const chosen = members.find((member) => {
    return member.id === target;
  });

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <div className="text-sm font-medium">Transfer ownership</div>
      <p className="text-xs text-muted-foreground">
        Hand {site} to one of its members. You stay on as an admin.
      </p>
      <div className="flex gap-2">
        <select
          aria-label="New owner"
          className={`${SELECT} min-w-0 flex-1`}
          value={target}
          onChange={(event) => {
            return setTarget(event.currentTarget.value);
          }}
        >
          {members.map((member) => {
            return (
              <option key={member.id} value={member.id}>
                {fullName(member)} ({member.email})
              </option>
            );
          })}
        </select>
        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="outline" disabled={!chosen} />}>
            Transfer
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Transfer {site}</AlertDialogTitle>
              <AlertDialogDescription>
                {chosen ? fullName(chosen) : "They"} will own {site} and can delete it. You will
                become an admin, and only they can make you the owner again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <fetcher.Form method="post">
                <input type="hidden" name="intent" value="transfer" />
                <input type="hidden" name="member" value={target} />
                <AlertDialogAction type="submit">Transfer</AlertDialogAction>
              </fetcher.Form>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

/**
 * Who else can open this site, and links to invite more people. Aurora sends
 * no mail, so an invite is a link to pass on yourself.
 */
export function MembersCard({
  team,
  role,
  selfId,
  site,
}: {
  team: Team;
  role: SiteRole;
  selfId: string;
  site: string;
}) {
  const inviter = useFetcher<{ invite?: string; error?: string }>();
  const revoker = useFetcher();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Members</CardTitle>
        <CardDescription>
          Share this site&apos;s dashboard with other people on this Aurora. Viewers see the
          dashboard; admins can also change these settings.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y rounded-lg border">
          {team.owner && (
            <li className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">
                  {fullName(team.owner)}
                  {role === "owner" && <span className="text-muted-foreground"> (you)</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">{team.owner.email}</div>
              </div>
              <Badge variant="secondary">{ROLE_LABELS.owner}</Badge>
            </li>
          )}
          {team.members.map((member) => {
            return <MemberRow key={member.id} member={member} self={member.user_id === selfId} />;
          })}
        </ul>

        {team.invites.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <div className="text-xs font-medium text-muted-foreground">Pending invitations</div>
            <ul className="flex flex-col divide-y rounded-lg border">
              {team.invites.map((invite) => {
                return (
                  <li key={invite.id} className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm">{invite.label}</div>
                      <div className="text-xs text-muted-foreground">
                        {ROLE_LABELS[invite.role]} · expires {day(invite.expires_at)}
                      </div>
                    </div>
                    <revoker.Form method="post">
                      <input type="hidden" name="intent" value="revoke-invite" />
                      <input type="hidden" name="invite" value={invite.id} />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Revoke the invitation for ${invite.label}`}
                      >
                        <Trash2Icon />
                      </Button>
                    </revoker.Form>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {inviter.data?.invite && <InviteLink link={inviter.data.invite} />}

        <inviter.Form method="post" className="flex flex-col gap-1.5">
          <input type="hidden" name="intent" value="create-invite" />
          <div className="flex gap-2">
            <Input
              name="label"
              placeholder="Who it's for, e.g. Ada, marketing"
              aria-label="Who the invitation is for"
              maxLength={100}
              required
            />
            <select name="role" aria-label="Role" className={SELECT} defaultValue="viewer">
              <RoleOptions />
            </select>
            <Button type="submit" variant="outline" disabled={inviter.state !== "idle"}>
              Create invite link
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {ROLE_LABELS.viewer}: {ROLE_HINTS.viewer} {ROLE_LABELS.admin}: {ROLE_HINTS.admin}
          </p>
          {inviter.data?.error && <p className="text-xs text-destructive">{inviter.data.error}</p>}
        </inviter.Form>

        {role === "owner" && team.members.length > 0 && (
          <TransferOwnership members={team.members} site={site} />
        )}
      </CardContent>
    </Card>
  );
}
