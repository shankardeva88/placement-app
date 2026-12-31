import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { BookOpen, ChevronDown, ChevronUp, KeyRound } from "lucide-react";
import type { AttendanceStatus, SkillTrack, TrainingBatch } from "@placement-app/types";
import { useAuth } from "../auth/AuthContext";
import { useMyTraining, useMyAssessments } from "../lib/trainingLib";
import type { AssessmentWithScore, SessionWithAttendance } from "../lib/trainingLib";
import { selfCheckIn } from "../lib/checkInLib";
import { useToast } from "../components/ui/Toast";
import { Card } from "../components/ui/Card";
import { Badge } from "../components/ui/Badge";
import type { BadgeVariant } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/Skeleton";
import { PageHeader } from "../components/ui/PageHeader";
import { TrendLineChart } from "../components/charts/TrendLineChart";

const ATTENDANCE_BADGE: Record<AttendanceStatus, BadgeVariant> = {
  present: "success",
  absent: "danger",
  late: "warning",
};

type BatchStatus = "ongoing" | "completed";

const BATCH_STATUS_BADGE: Record<BatchStatus, BadgeVariant> = {
  ongoing: "warning",
  completed: "success",
};

/** Same derivation as the staff-side Training page (that batch has no
 * status field of its own either) — a batch with no sessions yet counts
 * as "ongoing" (about to start, not finished); otherwise it's "completed"
 * once every session's date has passed, judged against the start of today
 * so a session scheduled for later today still counts as ongoing. */
function getBatchStatus(sessions: { session: { date: number } }[]): BatchStatus {
  if (sessions.length === 0) return "ongoing";
  const latest = Math.max(...sessions.map((s) => s.session.date));
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  return latest < todayStart.getTime() ? "completed" : "ongoing";
}

function CheckInAction({ sessionId }: { sessionId: string }) {
  const { firebaseUser, student } = useAuth();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !student) return;
    setSubmitting(true);
    setError(false);
    try {
      await selfCheckIn(sessionId, code.trim().toUpperCase(), firebaseUser.uid, student.department);
      showToast("Checked in!");
      setOpen(false);
    } catch {
      setError(true);
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:text-brand-800"
      >
        <KeyRound className="h-3.5 w-3.5" />
        Enter code
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
      <input
        type="text"
        autoFocus
        placeholder="CODE"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="w-24 rounded-md border border-slate-300 px-2 py-1 text-xs uppercase tracking-widest focus:border-brand-500 focus:outline-none"
      />
      <Button type="submit" loading={submitting} className="!px-2 !py-1 text-xs">
        Go
      </Button>
      {error && <span className="text-xs text-red-600">Invalid or expired</span>}
    </form>
  );
}

// One dot per session (not per day — a day can hold more than one, and
// each is its own attendance record) so this stays exactly as granular as
// the day-wise matrix coordinators/mentors already see, just condensed
// into something glanceable without expanding the card. Only ever called
// with an already-held session (TrainingBatchCard filters out future ones
// before this point) — the >now branch is just a defensive fallback, not
// a case this card actually shows. Grey means held but never marked.
function dayStripColor(session: SessionWithAttendance["session"], attendance: SessionWithAttendance["attendance"]): string {
  if (session.date > Date.now()) return "bg-slate-200";
  if (!attendance) return "bg-slate-300";
  if (attendance.status === "present") return "bg-emerald-500";
  if (attendance.status === "late") return "bg-amber-500";
  return "bg-red-500";
}

function TrainingBatchCard({
  batch,
  sessions,
  assessments,
}: {
  batch: TrainingBatch;
  sessions: SessionWithAttendance[];
  assessments: AssessmentWithScore[];
}) {
  // Collapsed by default — same fix as Offers/Drives/Internships: a
  // student in several training batches (or one batch with a long session
  // history) had every session list open at once. Session count stays
  // visible in the header even collapsed, and a pending check-in gets its
  // own badge so a student doesn't have to expand every batch just to see
  // whether they still need to check in somewhere.
  const [expanded, setExpanded] = useState(false);
  // Only sessions that have actually happened — a scheduled-but-not-yet-run
  // session has no attendance to show, and a future session's natural
  // "unmarked" state used to look identical to a missed check-in on an
  // already-held one (the day strip and "Check-in pending" badge both
  // counted it). Everything in this card past this point works off
  // heldSessions, not the full (past + future) `sessions` prop.
  const heldSessions = useMemo(() => sessions.filter((s) => s.session.date <= Date.now()), [sessions]);
  const pendingCheckIn = heldSessions.some((s) => !s.attendance);
  const status = useMemo(() => getBatchStatus(sessions), [sessions]);
  const sortedSessions = useMemo(() => heldSessions.slice().sort((a, b) => a.session.date - b.session.date), [heldSessions]);

  // Same calculation as the coordinator/mentor Training Reports: only
  // sessions that have already happened count toward the total (upcoming
  // ones would make the percentage look artificially low), and late counts
  // as attended.
  const { heldCount, attendedCount, attendancePct } = useMemo(() => {
    const attended = heldSessions.filter((s) => s.attendance?.status === "present" || s.attendance?.status === "late").length;
    return {
      heldCount: heldSessions.length,
      attendedCount: attended,
      attendancePct: heldSessions.length > 0 ? Math.round((attended / heldSessions.length) * 100) : null,
    };
  }, [heldSessions]);

  // Same date filter as the coordinator-side batch view — jump straight to
  // one day instead of scrolling a multi-day training's full session list.
  const [dateFilter, setDateFilter] = useState("");
  const dateKey = (ts: number) => new Date(ts).toDateString();
  // Most recent date first in the dropdown — sessions itself stays
  // ascending (the natural reading order once expanded below), so this
  // sorts its own copy rather than relying on insertion order.
  const dateOptions = useMemo(() => {
    const firstSeenAt = new Map<string, number>();
    for (const s of heldSessions) {
      const key = dateKey(s.session.date);
      if (!firstSeenAt.has(key)) firstSeenAt.set(key, s.session.date);
    }
    return Array.from(firstSeenAt.keys()).sort((a, b) => firstSeenAt.get(b)! - firstSeenAt.get(a)!);
  }, [heldSessions]);
  const visibleSessions = useMemo(
    () => (dateFilter ? heldSessions.filter((s) => dateKey(s.session.date) === dateFilter) : heldSessions),
    [heldSessions, dateFilter]
  );

  // Grouped by calendar day instead of one flat list — a multi-day training
  // (say 10 straight days of morning/evening sessions) repeated the same
  // date on every row and made it hard to tell at a glance which sessions
  // belonged to which day.
  const sessionsByDate = useMemo(() => {
    const sorted = visibleSessions.slice().sort((a, b) => a.session.date - b.session.date);
    const groups: { dateKey: string; date: number; sessions: SessionWithAttendance[] }[] = [];
    for (const s of sorted) {
      const key = dateKey(s.session.date);
      const last = groups[groups.length - 1];
      if (last && last.dateKey === key) last.sessions.push(s);
      else groups.push({ dateKey: key, date: s.session.date, sessions: [s] });
    }
    return groups;
  }, [visibleSessions]);

  // Oldest-to-newest, scored assessments only — same convention as the
  // SGPA trend chart on Mentor Tools. Nothing to plot for one that hasn't
  // been scored yet, and an absence isn't a score of zero to plot either.
  const assessmentTrendPoints = useMemo(
    () =>
      assessments
        .filter((a) => a.score != null && !a.score.absent)
        .slice()
        .sort((a, b) => a.assessment.date - b.assessment.date)
        .map((a) => ({
          key: a.assessment.assessmentId,
          label: new Date(a.assessment.date).toLocaleDateString(undefined, { day: "numeric", month: "short" }),
          value: Math.round((a.score!.score / a.assessment.maxScore) * 100),
        })),
    [assessments]
  );

  return (
    <Card>
      <button type="button" onClick={() => setExpanded((v) => !v)} className="flex w-full items-start justify-between gap-4 text-left">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{batch.name}</h3>
          <p className="text-sm capitalize text-slate-500">{batch.skillTrack.replace("_", " ")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={BATCH_STATUS_BADGE[status]}>{status}</Badge>
          <Badge variant="neutral">
            {heldSessions.length} session{heldSessions.length === 1 ? "" : "s"}
          </Badge>
          {attendancePct !== null && (
            <Badge variant={attendancePct >= 75 ? "warning" : "danger"}>
              {attendedCount}/{heldCount} ({attendancePct}%)
            </Badge>
          )}
          {pendingCheckIn && <Badge variant="warning">Check-in pending</Badge>}
          {expanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </div>
      </button>

      {expanded && sortedSessions.length > 0 && (
        <div className="mt-3 flex flex-wrap items-end gap-x-2 gap-y-2">
          {sortedSessions.map(({ session, attendance }) => (
            <div
              key={session.sessionId}
              className="flex flex-col items-center gap-1"
              title={`${new Date(session.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })} — ${
                session.date > Date.now() ? "upcoming" : attendance ? attendance.status : "not marked"
              }`}
            >
              <span className="text-[10px] leading-none text-slate-400">
                {new Date(session.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
              </span>
              <span className={`h-2.5 w-2.5 rounded-full ${dayStripColor(session, attendance)}`} />
            </div>
          ))}
        </div>
      )}

      {expanded && assessments.length > 0 && (
        <div className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assessments</h4>
          {assessmentTrendPoints.length >= 2 && (
            <div className="mt-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Score trend</p>
              <TrendLineChart data={assessmentTrendPoints} height={160} />
            </div>
          )}
          <ul className="mt-1 divide-y divide-slate-100">
            {assessments.map(({ assessment, score }) => (
              <li key={assessment.assessmentId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-slate-800">{assessment.name}</p>
                  <p className="text-xs text-slate-500">{new Date(assessment.date).toLocaleDateString()}</p>
                </div>
                {score?.absent ? (
                  <Badge variant="danger">Absent</Badge>
                ) : score ? (
                  <Badge variant={score.score / assessment.maxScore >= 0.75 ? "success" : score.score / assessment.maxScore >= 0.5 ? "warning" : "danger"}>
                    {Math.round((score.score / assessment.maxScore) * 100)}%
                  </Badge>
                ) : (
                  <Badge variant="neutral">Not yet scored</Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {expanded &&
        (heldSessions.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            {sessions.length > 0 ? "No sessions held yet — check back once the first one happens." : "No sessions scheduled yet."}
          </p>
        ) : (
          <div className={assessments.length > 0 ? "mt-4 border-t border-slate-200 pt-4" : "mt-4"}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sessions</h4>
            {dateOptions.length > 1 && (
              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value="">All dates ({heldSessions.length} sessions)</option>
                {dateOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
            {sessionsByDate.map((group) => (
              <div key={group.dateKey} className="mt-4">
                <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {new Date(group.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}
                </h5>
                <ul className="mt-1 divide-y divide-slate-100">
                  {group.sessions.map(({ session, attendance }) => (
                    <li key={session.sessionId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div>
                        <p className="font-medium text-slate-800">{session.topic}</p>
                        <p className="text-xs text-slate-500">
                          {session.startTime}–{session.endTime} · {session.mode}
                        </p>
                      </div>
                      {attendance ? (
                        <Badge variant={ATTENDANCE_BADGE[attendance.status]}>{attendance.status}</Badge>
                      ) : (
                        <CheckInAction sessionId={session.sessionId} />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
    </Card>
  );
}

export default function Training() {
  const { student } = useAuth();
  const batches = useMyTraining(student?.uid);
  const assessments = useMyAssessments(student?.uid);
  const [statusFilter, setStatusFilter] = useState<BatchStatus | "">("");
  const [skillTrackFilter, setSkillTrackFilter] = useState<SkillTrack | "">("");

  // Every batch assigned so far — ongoing and long-finished ones alike —
  // used to show up in one flat list with no way to narrow it down, same
  // "ongoing" status badge every batch now gets, just with a filter on top.
  const batchesWithStatus = useMemo(
    () => (batches ?? []).map((b) => ({ ...b, status: getBatchStatus(b.sessions) })),
    [batches]
  );

  // Only the skill tracks/statuses actually present — hides the dropdown
  // entirely for a student whose every batch is e.g. still ongoing, same
  // convention as every other "only show if it'd narrow something" filter
  // in this app.
  const skillTrackOptions = useMemo(
    () => Array.from(new Set(batchesWithStatus.map((b) => b.batch.skillTrack))).sort((a, b) => a.localeCompare(b)),
    [batchesWithStatus]
  );
  const statusOptions = useMemo(
    () => Array.from(new Set(batchesWithStatus.map((b) => b.status))).sort((a, b) => a.localeCompare(b)),
    [batchesWithStatus]
  );

  const filteredBatches = useMemo(
    () =>
      batchesWithStatus.filter(
        (b) => (!statusFilter || b.status === statusFilter) && (!skillTrackFilter || b.batch.skillTrack === skillTrackFilter)
      ),
    [batchesWithStatus, statusFilter, skillTrackFilter]
  );

  return (
    <div>
      <PageHeader
        title="Training"
        subtitle={
          batches && filteredBatches.length !== batches.length
            ? `${filteredBatches.length} of ${batches.length} batch(es) shown`
            : "Your assigned batches, sessions, and attendance."
        }
        icon={BookOpen}
        gradient="from-amber-500 to-orange-600"
      />

      {batches === null && <Skeleton className="h-40" />}

      {batches !== null && batches.length === 0 && (
        <EmptyState icon={BookOpen} title="No training batches assigned yet" />
      )}

      {batches !== null && batches.length > 0 && (statusOptions.length > 1 || skillTrackOptions.length > 1) && (
        <div className="mb-4 flex flex-wrap gap-3">
          {statusOptions.length > 1 && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as BatchStatus | "")}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="">All statuses</option>
              {statusOptions.map((s) => (
                <option key={s} value={s}>
                  {s === "ongoing" ? "Ongoing" : "Completed"}
                </option>
              ))}
            </select>
          )}
          {skillTrackOptions.length > 1 && (
            <select
              value={skillTrackFilter}
              onChange={(e) => setSkillTrackFilter(e.target.value as SkillTrack | "")}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm capitalize focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="">All skill tracks</option>
              {skillTrackOptions.map((t) => (
                <option key={t} value={t} className="capitalize">
                  {t.replace("_", " ")}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {batches !== null && batches.length > 0 && filteredBatches.length === 0 && (
        <EmptyState icon={BookOpen} title="No batches match this filter" />
      )}

      <div className="space-y-4">
        {filteredBatches.map(({ batch, sessions }) => (
          <TrainingBatchCard
            key={batch.batchId}
            batch={batch}
            sessions={sessions}
            assessments={(assessments ?? []).filter((a) => a.assessment.batchId === batch.batchId)}
          />
        ))}
      </div>
    </div>
  );
}
