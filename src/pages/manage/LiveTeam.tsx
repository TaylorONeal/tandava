/**
 * /manage/teachers on a real studio: the owner's team list.
 *
 * Add a person by name and email. They get an invite email, choose a password, and sign in
 * to the Tandava Studio app with that email. All reads and writes go through the
 * `onboarding` edge function, which only answers an active owner.
 */
import { useCallback, useEffect, useId, useState } from "react";
import { ManageLayout } from "@/components/manage/ManageLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { loadOwnerSetup } from "@/lib/hosted/ownerSetup";
import { api } from "@/lib/backend";
import { Link } from "react-router-dom";
import { CalendarClock, History, Loader2, Mail, UserPlus } from "lucide-react";

import { TEAM_ROLES, TEAM_STEPS, assignmentNote, offboardingSummary, statusOf, type TeamEvent, type TeamMember } from "@/lib/team";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", teacher: "Teacher", front_desk: "Front desk", admin: "Admin" };

export default function LiveTeam() {
  const { user } = useAuth();
  const studio = useQuery({
    queryKey: ["team-owner", user?.id],
    enabled: Boolean(user?.id),
    retry: false,
    queryFn: async () => {
      const status = await loadOwnerSetup();
      return { id: status.studioId, name: status.studio?.name };
    },
  });
  if (studio.isLoading) return <ManageLayout><p>Loading your studio…</p></ManageLayout>;
  if (studio.isError || !studio.data?.id) {
    return <ManageLayout><p role="alert">Couldn’t verify studio ownership.</p>
      <Button onClick={() => void studio.refetch()}>Try again</Button></ManageLayout>;
  }
  return <StudioTeam key={studio.data.id} studioId={studio.data.id} name={studio.data.name || "your studio"} />;
}

function StudioTeam({ studioId, name }: { studioId: string; name: string }) {
  const { toast } = useToast();
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [history, setHistory] = useState<TeamEvent[]>([]);
  const [turningOff, setTurningOff] = useState<TeamMember | null>(null);
  const [roleChange, setRoleChange] = useState<{ member: TeamMember; role: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await api.invoke<{ staff: TeamMember[] }>("onboarding", { studioId, step: "staff_list" });
    if (error) { setLoadError(error.message); setTeam([]); return; }
    setLoadError(null);
    setTeam(data?.staff ?? []);
    const log = await api.invoke<{ history: TeamEvent[] }>("onboarding", { studioId, step: "staff_history" });
    setHistory(log.data?.history ?? []);
  }, [studioId]);
  useEffect(() => { void load(); }, [load]);

  const act = async (member: TeamMember, step: "staff_set_active" | "staff_set_role" | "staff_resend", data: Record<string, unknown>, done: string) => {
    setBusyId(member.id);
    const { error } = await api.invoke("onboarding", { studioId, step, data: { staffId: member.id, ...data } });
    setBusyId(null);
    if (error) { toast({ title: "That didn't work", description: error.message, variant: "destructive" }); return; }
    toast({ title: done });
    void load();
  };

  return (
    <ManageLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Team</h1>
            <p className="text-sm text-muted-foreground mt-1">Teachers and front desk at {name}.</p>
          </div>
          <Button size="sm" disabled={!team || !!loadError} onClick={() => setOpen(true)}>
            <UserPlus className="h-4 w-4 me-2" />
            Add team member
          </Button>
        </div>

        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-medium mb-2">How your team gets in</p>
            <ol className="list-decimal ps-5 space-y-1 text-sm text-muted-foreground">
              {TEAM_STEPS.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <p className="text-xs text-muted-foreground mt-3">
              No email? Ask them to check spam, or tap Resend invite. The app has no sign-up screen: only people you add here can sign in.
            </p>
          </CardContent>
        </Card>

        {team === null ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading your team</div>
        ) : loadError ? (
          <p role="alert" className="text-sm text-destructive">Couldn't load your team: {loadError}</p>
        ) : (
          <div className="space-y-3">
            {team.map((member) => {
              const status = statusOf(member);
              const isOwner = member.role === "owner";
              return (
                <Card key={member.id} data-testid="team-member">
                  <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{member.name || member.email}</p>
                      <p className="text-sm text-muted-foreground truncate">{member.email}</p>
                      {assignmentNote(member) && (
                        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          {assignmentNote(member)}
                          {member.upcomingClasses === 0 && <Link to="/manage/schedule" className="text-primary hover:underline">Assign in Schedule</Link>}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isOwner || !member.isActive ? (
                        <Badge variant="secondary">{ROLE_LABEL[member.role] ?? member.role}</Badge>
                      ) : (
                        <Select value={member.role} onValueChange={(role) => role !== member.role && setRoleChange({ member, role })}>
                          <SelectTrigger className="h-8 w-[8.5rem]" aria-label={`Role for ${member.name || member.email}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {TEAM_ROLES.filter(([value]) => value !== "sub").map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                      <Badge variant={status === "Active" ? "default" : "outline"}>{status}</Badge>
                      {!isOwner && status === "Invite sent" && (
                        <Button variant="outline" size="sm" disabled={busyId === member.id}
                          onClick={() => act(member, "staff_resend", {}, `Invite sent again to ${member.email}`)}>
                          <Mail className="h-4 w-4 me-1.5" />Resend invite
                        </Button>
                      )}
                      {!isOwner && (
                        <Button variant="ghost" size="sm" disabled={busyId === member.id}
                          onClick={() => member.isActive
                            ? setTurningOff(member)
                            : act(member, "staff_set_active", { active: true }, `${member.name || member.email} is back on the team`)}>
                          {member.isActive ? "Turn off" : "Turn on"}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
            {team.length <= 1 && (
              <p className="text-sm text-muted-foreground">It's just you so far. Add your first teacher or front desk person above.</p>
            )}
          </div>
        )}
      </div>
      {history.length > 0 && (
        <Card className="mt-6">
          <CardContent className="pt-6">
            <p className="text-sm font-medium mb-3 flex items-center gap-2"><History className="h-4 w-4" aria-hidden="true" />Team history</p>
            <ul className="space-y-2" data-testid="team-history">
              {history.map((event) => (
                <li key={event.id} className="text-sm">
                  <span>{event.description}</span>
                  <span className="block text-xs text-muted-foreground">{new Date(event.at).toLocaleString()} · by {event.by || "the owner"}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground mt-3">Every add, role change and removal is recorded here and cannot be edited.</p>
          </CardContent>
        </Card>
      )}

      <Dialog open={turningOff !== null} onOpenChange={(next) => !next && setTurningOff(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Turn off {turningOff?.name || turningOff?.email}?</DialogTitle>
            <DialogDescription>Use this when someone leaves. You can turn them back on later.</DialogDescription>
          </DialogHeader>
          <ul className="list-disc ps-5 space-y-1.5 text-sm text-muted-foreground">
            {turningOff && offboardingSummary(turningOff).map((line) => <li key={line}>{line}</li>)}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTurningOff(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => {
              const member = turningOff!;
              setTurningOff(null);
              void act(member, "staff_set_active", { active: false }, `${member.name || member.email} no longer has access to your studio`);
            }}>Turn off access</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={roleChange !== null} onOpenChange={(next) => !next && setRoleChange(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change role to {TEAM_ROLES.find(([value]) => value === roleChange?.role)?.[1]}?</DialogTitle>
            <DialogDescription>
              {roleChange?.member.name || roleChange?.member.email} will be able to: {TEAM_ROLES.find(([value]) => value === roleChange?.role)?.[2]} The new access applies right away and is recorded in your team history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRoleChange(null)}>Cancel</Button>
            <Button onClick={() => {
              const change = roleChange!;
              setRoleChange(null);
              void act(change.member, "staff_set_role", { role: change.role }, `${change.member.name || change.member.email} is now ${TEAM_ROLES.find(([value]) => value === change.role)?.[1]}`);
            }}>Change role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AddDialog studioId={studioId} open={open} onOpenChange={setOpen} onAdded={load} />
    </ManageLayout>
  );
}

function AddDialog({ studioId, open, onOpenChange, onAdded }: { studioId: string; open: boolean; onOpenChange: (open: boolean) => void; onAdded: () => void }) {
  const { toast } = useToast();
  const nameId = useId(); const emailId = useId(); const roleId = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("teacher");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim())) { setError("Enter a name and a valid email."); return; }
    setSaving(true);
    const { data, error: apiError } = await api.invoke<{ emailed?: number }>("onboarding", {
      studioId, step: "staff_add", data: { staff: [{ name: name.trim(), email: email.trim(), role }] },
    });
    setSaving(false);
    if (apiError) { setError(apiError.message); return; }
    toast({
      title: `${name.trim()} added`,
      description: data?.emailed
        ? `We emailed an invite to ${email.trim()}.`
        : `${email.trim()} already has a Tandava account, so no invite was needed. They sign in with their usual password.`,
    });
    setName(""); setEmail(""); setRole("teacher");
    onOpenChange(false);
    onAdded();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add team member</DialogTitle>
          <DialogDescription>We email them an invite. They choose a password and sign in to the Tandava Studio app.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor={nameId}>Full name</Label>
            <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={emailId}>Email</Label>
            <Input id={emailId} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={roleId}>Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger id={roleId}><SelectValue /></SelectTrigger>
              <SelectContent>
                {TEAM_ROLES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{TEAM_ROLES.find(([value]) => value === role)?.[2]}</p>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin me-2" />}Send invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
