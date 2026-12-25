import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Briefcase,
  Users,
  FileText,
  Bell,
  BookOpen,
  GraduationCap,
  FileBarChart,
  Users2,
  TrendingUp,
  ArrowRight,
  CalendarClock,
  ClipboardCheck,
  Award,
  Building2,
  ListChecks,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ref, onValue } from "firebase/database";
import { db } from "../../firebase/config";
import { DB_NODES } from "@placement-app/types";
import type { AlumniRecord, AppUser, Department, Drive, DriveStatus, DriveType, PlacementStatus, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useAllApplications, useSelectedDriveCountByStudent, effectivePlacementStatus } from "../../lib/applicantsLib";
import { useAllOffers } from "../../lib/offersManagementLib";
import { driveRoleSummary } from "../../lib/driveRolesLib";
import { useAllAlumni } from "../../lib/alumniLib";
import { useAllTrainingBatches, useAllTrainingSessions, departmentsOf } from "../../lib/trainingManagementLib";
import { useMyMentees } from "../../lib/menteeFollowUpLib";
import { MenteeRow } from "./MenteeInfo";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import type { BadgeVariant } from "../../components/ui/Badge";
import { EmptyState } from "../../components/ui/EmptyState";
import { Skeleton } from "../../components/ui/Skeleton";
import { CATEGORICAL, SEQUENTIAL_BLUE } from "../../components/charts/chartTokens";
import { SimpleBarChart } from "../../components/charts/SimpleBarChart";
import { StackedColumnChart } from "../../components/charts/StackedColumnChart";
import { TrendLineChart } from "../../components/charts/TrendLineChart";

const INSTITUTION_ROLES = new Set(["dean", "principal", "cpo", "admin"]);

// Same labels as the sidebar profile in StaffShell.tsx (not shared from
// there — that map is local to that file too) — "Coordinator" reads as
// "Placement Coordinator" in context here, no need to spell it out.
const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  dean: "Dean",
  principal: "Principal",
  cpo: "CPO",
  hod: "HOD",
  coordinator: "Coordinator",
  faculty_mentor: "Faculty Mentor",
};

const DRIVE_TYPE_LABEL: Record<DriveType, string> = {
  full_time: "Full-time",
  internship: "Internship",
  internship_plus_full_time: "Internship + Full-time",
};
const DRIVE_STATUS_BADGE: Record<DriveStatus, BadgeVariant> = {
  upcoming: "brand",
  ongoing: "warning",
  completed: "neutral",
  cancelled: "danger",
};

const QUICK_LINKS: { to: string; label: string; icon: LucideIcon; description: string; gradient: string }[] = [
  { to: "/staff/drives", label: "Drives", icon: Briefcase, description: "Create & manage drives", gradient: "from-blue-500 to-indigo-600" },
  { to: "/staff/students", label: "Students", icon: Users, description: "Directory & verification", gradient: "from-emerald-500 to-teal-600" },
  { to: "/staff/alumni", label: "Alumni", icon: Users2, description: "Passed-out batches archive", gradient: "from-slate-500 to-slate-700" },
  { to: "/staff/offers", label: "Offers", icon: FileText, description: "Record & track offers", gradient: "from-emerald-500 to-teal-600" },
  { to: "/staff/internships", label: "Internships", icon: Building2, description: "3/6/12-month internships", gradient: "from-cyan-500 to-blue-600" },
  { to: "/staff/training", label: "Training", icon: BookOpen, description: "Batches & attendance", gradient: "from-amber-500 to-orange-600" },
  { to: "/staff/mentor-tools", label: "Mentor Tools", icon: GraduationCap, description: "Mock interviews & reviews", gradient: "from-pink-500 to-rose-600" },
  { to: "/staff/reports", label: "Reports", icon: FileBarChart, description: "Master, placement & drive reports", gradient: "from-amber-500 to-orange-600" },
  { to: "/staff/notifications", label: "Notifications", icon: Bell, description: "Send announcements", gradient: "from-sky-500 to-cyan-600" },
];

const PLACEMENT_STATUS_ORDER: PlacementStatus[] = ["not_placed", "placed", "multiple_offers", "opted_higher_studies", "opted_out"];
const PLACEMENT_STATUS_LABEL: Record<PlacementStatus, string> = {
  not_placed: "Not placed",
  placed: "Placed",
  multiple_offers: "Multiple offers",
  opted_higher_studies: "Higher studies",
  opted_out: "Opted out",
};

// "multiple_offers" isn't a real AlumniPlacementStatus value — it's derived
// here from a rollNo having 2+ placed records with a company on them (the
// same multi-offer situation the Alumni page/report already surface). Kept
// as its own segment rather than folded into "placed" so the two questions
// "how many got placed" and "how many had more than one offer" don't need
// separate charts.
const ALUMNI_STATUS_ORDER = ["placed", "multiple_offers", "unplaced", "entrepreneur", "higher_studies"] as const;
const ALUMNI_STATUS_LABEL: Record<(typeof ALUMNI_STATUS_ORDER)[number], string> = {
  placed: "Unique placed",
  multiple_offers: "Multiple offers",
  unplaced: "Unplaced",
  entrepreneur: "Entrepreneur",
  higher_studies: "Higher studies",
};

// The college's 9 real departments — OTHER is a defensive fallback for an
// unrecognized branch name on import (see parseDepartment in
// bulkImportLib.ts), not an actual department to report rollout status for.
const REAL_DEPARTMENTS: Department[] = ["CSE", "ECE", "EEE", "MECH", "CIVIL", "IT", "AI&ML", "AI&DS", "CS&BS"];

type CoverageStatus = "active" | "staffed_no_students" | "students_no_staff" | "not_started";
const COVERAGE_BADGE: Record<CoverageStatus, BadgeVariant> = {
  active: "success",
  staffed_no_students: "warning",
  students_no_staff: "danger",
  not_started: "neutral",
};
const COVERAGE_LABEL: Record<CoverageStatus, string> = {
  active: "Active",
  staffed_no_students: "Staffed, no students yet",
  students_no_staff: "Students, no staff!",
  not_started: "Not started",
};

function StatTile({ label, value, icon: Icon, gradient }: { label: string; value: string; icon: LucideIcon; gradient: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${gradient}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <p className="text-lg font-semibold text-slate-900">{value}</p>
          <p className="text-xs text-slate-500">{label}</p>
        </div>
      </div>
    </Card>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <Card>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {subtitle && <p className="mb-3 text-xs text-slate-500">{subtitle}</p>}
      {/* No overflow wrapper here — SimpleBarChart/StackedColumnChart/
          TrendLineChart each already scroll their own SVG horizontally when
          it's wider than the card (see those components). Wrapping them in
          a second overflow-x-auto div nested the two scroll containers,
          which showed up as two separate horizontal scrollbars (one just
          inside the card's edge, one at the card's own edge) instead of one. */}
      <div className={subtitle ? "" : "mt-3"}>{children}</div>
    </Card>
  );
}

/** faculty_mentor gets an entirely different dashboard (see
 * FacultyMentorDashboard below), not a filtered version of this one — this
 * component keeps the coordinator/hod/institution department-wide
 * operational view (drives, applications, alumni, training batches), none
 * of which is faculty_mentor's job (see the nav comment in StaffShell.tsx). */
function CoordinatorDashboard() {
  const { appUser } = useAuth();
  const quickLinks = QUICK_LINKS;
  const isInstitution = !!appUser && INSTITUTION_ROLES.has(appUser.role);
  const myDept = appUser && "department" in appUser ? appUser.department : undefined;

  const allStudents = useStudentsDirectory(appUser);
  const allAlumni = useAllAlumni();
  const [drives, setDrives] = useState<Drive[] | null>(null);
  const allApplications = useAllApplications(appUser);
  const allOffers = useAllOffers(appUser);
  const allBatches = useAllTrainingBatches();
  const sessions = useAllTrainingSessions();

  // Institution-only — rollout status across all 9 departments, the thing
  // an admin/CPO actually needs once this stops being a single-department
  // (CSE) tool: which departments have no HOD/coordinator yet (so nobody
  // can even bulk-import their roster), and which have students but
  // nobody assigned to them. /users root read is institution-only (see
  // database.rules.json) — ManageStaff.tsx further narrows its own edit UI
  // to admin/cpo, but reading the full list for a dashboard summary is
  // fine for all 4 institution roles.
  const [allStaff, setAllStaff] = useState<AppUser[] | null>(null);
  useEffect(() => {
    if (!isInstitution) return;
    return onValue(ref(db, DB_NODES.users), (snap) => {
      const val = snap.val() as Record<string, AppUser> | null;
      setAllStaff(val ? Object.values(val).filter((u) => u.role !== "student") : []);
    });
  }, [isInstitution]);

  const [batchFilter, setBatchFilter] = useState<number | "">("");
  // Collapsed by default — same reasoning as every other "whole roster"
  // table on this app (TrainingReport's Summary, FacultyMentorDashboard's
  // mentee list): useful to drill into, not something to read every visit.
  const [coverageExpanded, setCoverageExpanded] = useState(false);

  // Alumni never belong on a "current students" dashboard — see the
  // Graduate a Batch feature. Batch years offered here come from the
  // remaining active roster only, same reasoning as Students.tsx.
  const activeStudents = useMemo(() => (allStudents ?? []).filter((s) => !s.isAlumni), [allStudents]);
  const batchYears = useMemo(
    () => Array.from(new Set(activeStudents.map((s) => s.batchYear))).sort((a, b) => a - b),
    [activeStudents]
  );

  const students = useMemo(
    () => (allStudents === null ? null : activeStudents.filter((s) => !batchFilter || s.batchYear === batchFilter)),
    [allStudents, activeStudents, batchFilter]
  );

  // Applications/offers don't carry batchYear directly — cross-reference via
  // the (already batch-filtered) students list so "Applicants"/"Offers"
  // stay in sync with whichever batch the Students/Placed tiles reflect.
  const scopedStudentUids = useMemo(() => (students ? new Set(students.map((s) => s.uid)) : null), [students]);
  const applications = useMemo(
    () => (allApplications === null || scopedStudentUids === null ? allApplications : allApplications.filter((a) => scopedStudentUids.has(a.studentId))),
    [allApplications, scopedStudentUids]
  );
  const offers = useMemo(
    () => (allOffers === null || scopedStudentUids === null ? allOffers : allOffers.filter((o) => scopedStudentUids.has(o.studentId))),
    [allOffers, scopedStudentUids]
  );

  useEffect(() => {
    return onValue(ref(db, DB_NODES.drives), (snap) => {
      const val = snap.val() as Record<string, Drive> | null;
      setDrives(val ? Object.values(val) : []);
    });
  }, []);

  // Drives are readable staff-wide with no department restriction (students
  // need to browse them too — see database.rules.json), so "which drives are
  // actually relevant to my department" has to be filtered client-side: open
  // to everyone (empty eligibility.departments) or explicitly includes mine.
  const scopedDrives = useMemo(() => {
    if (!drives) return null;
    if (isInstitution || !myDept) return drives;
    return drives.filter((d) => (d.eligibility.departments ?? []).length === 0 || d.eligibility.departments.includes(myDept));
  }, [drives, isInstitution, myDept]);

  const upcomingDrives = useMemo(() => {
    if (!scopedDrives) return null;
    return scopedDrives
      .filter((d) => d.status === "upcoming" || d.status === "ongoing")
      .sort((a, b) => a.driveDate - b.driveDate)
      .slice(0, 6);
  }, [scopedDrives]);

  const alumni = useMemo(() => {
    if (!allAlumni) return null;
    if (isInstitution || !myDept) return allAlumni;
    return allAlumni.filter((a) => a.department === myDept);
  }, [allAlumni, isInstitution, myDept]);

  const scopedBatches = useMemo(() => {
    if (!allBatches) return null;
    if (isInstitution || !myDept) return allBatches;
    return allBatches.filter((b) => departmentsOf(b).includes(myDept));
  }, [allBatches, isInstitution, myDept]);

  const upcomingSessions = useMemo(() => {
    if (!scopedBatches || !sessions) return null;
    const batchIds = new Set(scopedBatches.map((b) => b.batchId));
    const batchById = new Map(scopedBatches.map((b) => [b.batchId, b]));
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const weekAhead = Date.now() + 7 * 24 * 60 * 60 * 1000;
    return sessions
      .filter((s) => batchIds.has(s.batchId) && s.date >= dayAgo && s.date <= weekAhead)
      .sort((a, b) => a.date - b.date)
      .slice(0, 6)
      .map((s) => ({ session: s, batch: batchById.get(s.batchId) }));
  }, [scopedBatches, sessions]);

  const activeDrives = scopedDrives?.filter((d) => d.status === "upcoming" || d.status === "ongoing").length;

  // Student.placementStatus only flips to "placed" when the student
  // themselves accepts the offer (see offerActions.ts) — a student a
  // coordinator has already marked "selected" for a drive is a real
  // placement regardless of whether they've logged in to click accept yet,
  // so every placement-rate number below counts distinct drives a student
  // was actually selected for instead of waiting on that field. Manual
  // "opted for higher studies"/"opted out" calls still come from
  // placementStatus — there's no application-side signal for either.
  const selectedDriveCountByStudent = useMemo(() => {
    if (!applications) return null;
    const byStudent = new Map<string, Set<string>>();
    for (const a of applications) {
      if (a.status !== "selected") continue;
      if (!byStudent.has(a.studentId)) byStudent.set(a.studentId, new Set());
      byStudent.get(a.studentId)!.add(a.driveId);
    }
    const counts = new Map<string, number>();
    for (const [uid, driveIds] of byStudent) counts.set(uid, driveIds.size);
    return counts;
  }, [applications]);

  const placedCount = students && selectedDriveCountByStudent
    ? students.filter((s) => (selectedDriveCountByStudent.get(s.uid) ?? 0) > 0).length
    : undefined;
  const placementRate =
    students && students.length > 0 && placedCount != null ? Math.round((placedCount / students.length) * 100) : null;

  const byDepartment = useMemo(() => {
    if (!students) return null;
    const counts = new Map<Department, number>();
    for (const s of students) counts.set(s.department, (counts.get(s.department) ?? 0) + 1);
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([dept, count]) => ({ key: dept, label: dept, value: count }));
  }, [students]);

  // Not scoped to the batch filter above — rollout status is a whole-
  // department question ("has anyone set this department up at all"),
  // not "how's this one batch doing."
  const departmentCoverage = useMemo(() => {
    if (!isInstitution || !allStaff || !allStudents) return null;
    return REAL_DEPARTMENTS.map((dept) => {
      const staffInDept = allStaff.filter((u) => "department" in u && u.department === dept);
      const hodCount = staffInDept.filter((u) => u.role === "hod").length;
      const coordinatorCount = staffInDept.filter((u) => u.role === "coordinator").length;
      const mentorCount = staffInDept.filter((u) => u.role === "faculty_mentor").length;
      const studentCount = allStudents.filter((s) => s.department === dept && !s.isAlumni).length;
      const hasLeadership = hodCount > 0 || coordinatorCount > 0;
      const status: CoverageStatus =
        hasLeadership && studentCount > 0
          ? "active"
          : hasLeadership
            ? "staffed_no_students"
            : studentCount > 0
              ? "students_no_staff"
              : "not_started";
      return { dept, studentCount, hodCount, coordinatorCount, mentorCount, status };
    });
  }, [isInstitution, allStaff, allStudents]);

  // Headcount by department (byDepartment, below) says how many students
  // are where — it doesn't say how they're doing. An admin comparing
  // departments needs the rate, not just the raw count.
  const placementRateByDept = useMemo(() => {
    if (!isInstitution || !students || !selectedDriveCountByStudent) return null;
    const byDept = new Map<Department, { total: number; placed: number }>();
    for (const s of students) {
      const entry = byDept.get(s.department) ?? { total: 0, placed: 0 };
      entry.total++;
      if ((selectedDriveCountByStudent.get(s.uid) ?? 0) > 0) entry.placed++;
      byDept.set(s.department, entry);
    }
    return Array.from(byDept.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .map(([dept, { total, placed }]) => ({
        key: dept,
        label: dept,
        value: total > 0 ? Math.round((placed / total) * 100) : 0,
      }));
  }, [isInstitution, students, selectedDriveCountByStudent]);

  // Same selected-drive-count basis as placedCount/placementRateByDept above
  // — "placed"/"multiple offers" come from how many drives a student was
  // actually selected for, not the self-service placementStatus field.
  // "Opted for higher studies"/"opted out" have no application-side signal
  // at all, so those two still come straight from placementStatus.
  const placementShare = useMemo(() => {
    if (!students || !selectedDriveCountByStudent) return null;
    const counts: Record<PlacementStatus, number> = {
      not_placed: 0,
      placed: 0,
      multiple_offers: 0,
      opted_higher_studies: 0,
      opted_out: 0,
    };
    for (const s of students) {
      if (s.placementStatus === "opted_higher_studies" || s.placementStatus === "opted_out") {
        counts[s.placementStatus]++;
        continue;
      }
      const selectedDrives = selectedDriveCountByStudent.get(s.uid) ?? 0;
      counts[selectedDrives === 0 ? "not_placed" : selectedDrives === 1 ? "placed" : "multiple_offers"]++;
    }
    return PLACEMENT_STATUS_ORDER.map((status, i) => ({
      key: status,
      label: PLACEMENT_STATUS_LABEL[status],
      value: counts[status],
      color: CATEGORICAL[i],
    }));
  }, [students, selectedDriveCountByStudent]);

  const applicationsTrend = useMemo(() => {
    if (!applications) return null;
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const buckets = [];
    for (let i = 7; i >= 0; i--) {
      const weekStart = now - i * weekMs;
      const weekEnd = weekStart + weekMs;
      const count = applications.filter((a) => a.appliedAt >= weekStart && a.appliedAt < weekEnd).length;
      buckets.push({
        key: String(i),
        label: new Date(weekStart).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        value: count,
      });
    }
    return buckets;
  }, [applications]);

  // Top recruiters by offer count, current batch/department scope — same
  // "top N" convention as the Alumni Report's recruiting-companies list,
  // so this doesn't grow into an unreadable, ever-widening bar chart as
  // more drives run over time.
  const offersByCompany = useMemo(() => {
    if (!offers || !drives) return null;
    const driveById = new Map(drives.map((d) => [d.driveId, d]));
    const counts = new Map<string, number>();
    for (const o of offers) {
      const company = driveById.get(o.driveId)?.companyName ?? "Unknown";
      counts.set(company, (counts.get(company) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([company, count]) => ({ key: company, label: company, value: count }));
  }, [offers, drives]);

  const alumniLegend = ALUMNI_STATUS_ORDER.map((status, i) => ({
    key: status,
    label: ALUMNI_STATUS_LABEL[status],
    color: CATEGORICAL[i],
  }));

  // AlumniRecord has no uid — rollNo is the only real identity a person has
  // (same fact the Alumni page/report both had to account for). This used
  // to count raw records per batchYear+status, so a rollNo entered as one
  // row per offer (multiple offers, same person) got counted once per row
  // — inflating "Placed" past the real number of people. Deduped to one
  // person per rollNo here too, and a person with 2+ placed offers goes to
  // "Multiple offers" instead of double-counting "Placed".
  const alumniByYear = useMemo(() => {
    if (!alumni) return null;
    const years = Array.from(new Set(alumni.map((a) => a.batchYear))).sort((a, b) => a - b);
    return years.map((year) => {
      const byRollNo = new Map<string, typeof alumni>();
      for (const a of alumni) {
        if (a.batchYear !== year) continue;
        if (!byRollNo.has(a.rollNo)) byRollNo.set(a.rollNo, []);
        byRollNo.get(a.rollNo)!.push(a);
      }
      const counts: Record<(typeof ALUMNI_STATUS_ORDER)[number], number> = {
        placed: 0,
        multiple_offers: 0,
        unplaced: 0,
        entrepreneur: 0,
        higher_studies: 0,
      };
      for (const records of byRollNo.values()) {
        const canonical = records.reduce((best, r) => (r.updatedAt > best.updatedAt ? r : best), records[0]);
        const offerCount = records.filter((r) => r.placementStatus === "placed" && r.companyName).length;
        const category = canonical.placementStatus === "placed" && offerCount >= 2 ? "multiple_offers" : canonical.placementStatus;
        counts[category]++;
      }
      return {
        key: String(year),
        label: String(year),
        segments: ALUMNI_STATUS_ORDER.map((status, i) => ({
          key: status,
          label: ALUMNI_STATUS_LABEL[status],
          value: counts[status],
          color: CATEGORICAL[i],
        })),
      };
    });
  }, [alumni]);

  // Same dedup-by-rollNo + "total offers" definition as the Alumni page's
  // own stats (see Alumni.tsx) — kept identical on purpose so this number
  // and that page's never disagree. "placed" here is unique people;
  // totalOffers deliberately counts one row per offer (not deduped), so
  // someone with offers at two companies counts twice there, same as on
  // the Alumni page.
  const alumniStats = useMemo(() => {
    if (!alumni) return null;
    const byRollNo = new Map<string, AlumniRecord>();
    for (const a of alumni) {
      const existing = byRollNo.get(a.rollNo);
      if (!existing || a.updatedAt > existing.updatedAt) byRollNo.set(a.rollNo, a);
    }
    const deduped = Array.from(byRollNo.values());
    return {
      total: deduped.length,
      placed: deduped.filter((a) => a.placementStatus === "placed").length,
      unplaced: deduped.filter((a) => a.placementStatus === "unplaced").length,
      entrepreneur: deduped.filter((a) => a.placementStatus === "entrepreneur").length,
      higherStudies: deduped.filter((a) => a.placementStatus === "higher_studies").length,
    };
  }, [alumni]);

  const alumniTotalOffers = useMemo(() => {
    if (!alumni) return null;
    return alumni.filter((a) => a.placementStatus === "placed" && a.companyName?.trim()).length;
  }, [alumni]);

  // % placed-or-multiple-offers per passed-out batch, derived from the
  // segment counts already computed above for the outcomes chart — the
  // alumni-side equivalent of "Placement rate by department" below, so a
  // batch's outcome mix (the stacked chart) and its headline rate (this
  // one) are read together instead of the rate living nowhere.
  const alumniPlacementRateByYear = useMemo(() => {
    if (!alumniByYear) return null;
    return alumniByYear.map((col) => {
      const total = col.segments.reduce((sum, s) => sum + s.value, 0);
      const placed =
        (col.segments.find((s) => s.key === "placed")?.value ?? 0) + (col.segments.find((s) => s.key === "multiple_offers")?.value ?? 0);
      return { key: col.key, label: col.label, value: total > 0 ? Math.round((placed / total) * 100) : 0 };
    });
  }, [alumniByYear]);

  // The headline number that answers "how many offers has this institution
  // ever gotten its students" without silently shrinking every time a batch
  // graduates — allOffers is current students across every batch (not the
  // batch-filtered `offers` above), plus every placed alumni offer. Not
  // scoped to the batch filter — "all-time" means all-time regardless of
  // which batch is selected above.
  const allTimeOffersCount = useMemo(() => {
    if (allOffers == null || alumniTotalOffers == null) return null;
    return allOffers.length + alumniTotalOffers;
  }, [allOffers, alumniTotalOffers]);

  // Same merge for the recruiter breakdown — a company that hired heavily
  // from an already-graduated batch shouldn't look like it never recruited
  // here just because its offers live in the Alumni archive now.
  const offersByCompanyAllTime = useMemo(() => {
    if (!allOffers || !drives || !alumni) return null;
    const driveById = new Map(drives.map((d) => [d.driveId, d]));
    const counts = new Map<string, number>();
    for (const o of allOffers) {
      const company = driveById.get(o.driveId)?.companyName ?? "Unknown";
      counts.set(company, (counts.get(company) ?? 0) + 1);
    }
    for (const a of alumni) {
      const company = a.placementStatus === "placed" ? a.companyName?.trim() : undefined;
      if (!company) continue;
      counts.set(company, (counts.get(company) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([company, count]) => ({ key: company, label: company, value: count }));
  }, [allOffers, drives, alumni]);

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-brand-600 via-indigo-600 to-purple-600 px-5 py-4 text-white shadow-md shadow-brand-200">
        <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
        {/* Two lines on the left (name kept off the department line so a
            long name can't crowd it out), department pushed to the right —
            everything the same size, no line bigger/bolder than another.
            Role suffix skipped when the account's own name already says it
            (many coordinator accounts are literally named "Placement
            Coordinator" rather than a person's name) — otherwise this
            printed "Placement Coordinator · Coordinator". */}
        <div className="relative flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div>
            <p className="text-base text-white/80">Welcome back</p>
            <p className="text-base text-white">
              {appUser?.name}
              {appUser &&
              ROLE_LABEL[appUser.role] &&
              !appUser.name?.toLowerCase().includes(ROLE_LABEL[appUser.role].toLowerCase())
                ? ` · ${ROLE_LABEL[appUser.role]}`
                : ""}
            </p>
          </div>
          <p className="text-base text-white/80">
            {appUser && "department" in appUser && appUser.department
              ? `${appUser.department} department`
              : "Institution-wide access"}
          </p>
        </div>
      </div>

      {/* "Current students" labeled explicitly, not just "All batches" —
          every number/chart under this heading excludes alumni, and that
          distinction is the whole point once a batch graduates and its
          offers move to the Alumni archive section further down. */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Current students — {batchFilter ? `Batch ${batchFilter}` : "All batches"}
        </h2>
        {batchYears.length > 0 && (
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value ? Number(e.target.value) : "")}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          >
            <option value="">All batches</option>
            {batchYears.map((y) => (
              <option key={y} value={y}>
                Batch {y}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="Students" value={students != null ? String(students.length) : "…"} icon={Users} gradient="from-emerald-500 to-teal-600" />
        <StatTile label="Active drives" value={activeDrives != null ? String(activeDrives) : "…"} icon={Briefcase} gradient="from-blue-500 to-indigo-600" />
        <StatTile label="Applicants" value={applications != null ? String(applications.length) : "…"} icon={FileText} gradient="from-sky-500 to-cyan-600" />
        <StatTile label="Offers (current)" value={offers != null ? String(offers.length) : "…"} icon={Award} gradient="from-pink-500 to-rose-600" />
        <StatTile label="Placement rate" value={placementRate != null ? `${placementRate}%` : "…"} icon={TrendingUp} gradient="from-amber-500 to-orange-600" />
      </div>

      {isInstitution && departmentCoverage && (
        <>
          <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">Department rollout</h2>
          <Card>
            <button
              type="button"
              onClick={() => setCoverageExpanded((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                {REAL_DEPARTMENTS.length} department(s)
                {(() => {
                  const flagged = departmentCoverage.filter((r) => r.status === "students_no_staff").length;
                  return flagged > 0 && <Badge variant="danger">{flagged} need staff</Badge>;
                })()}
              </span>
              {coverageExpanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>
            {coverageExpanded && (
              <>
                <p className="mb-3 mt-3 text-xs text-slate-500">
                  Whole-department status, not scoped to the batch filter above — set up a missing department's HOD/
                  coordinator/mentors via{" "}
                  <Link to="/staff/manage-staff" className="text-brand-700 underline">
                    Manage Staff
                  </Link>
                  , then bulk-import its roster via{" "}
                  <Link to="/staff/bulk-import-students" className="text-brand-700 underline">
                    Bulk Import Students
                  </Link>
                  .
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                        <th className="py-2 pr-4">Department</th>
                        <th className="py-2 pr-4">Students</th>
                        <th className="py-2 pr-4">HOD</th>
                        <th className="py-2 pr-4">Coordinator</th>
                        <th className="py-2 pr-4">Mentors</th>
                        <th className="py-2 pr-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {departmentCoverage.map((row) => (
                        <tr key={row.dept}>
                          <td className="py-2 pr-4 font-medium text-slate-800">{row.dept}</td>
                          <td className="py-2 pr-4 text-slate-600">{row.studentCount}</td>
                          <td className="py-2 pr-4 text-slate-600">{row.hodCount}</td>
                          <td className="py-2 pr-4 text-slate-600">{row.coordinatorCount}</td>
                          <td className="py-2 pr-4 text-slate-600">{row.mentorCount}</td>
                          <td className="py-2 pr-4">
                            <span className="inline-flex items-center gap-1.5">
                              {row.status === "students_no_staff" && <AlertTriangle className="h-3.5 w-3.5 text-red-500" />}
                              <Badge variant={COVERAGE_BADGE[row.status]}>{COVERAGE_LABEL[row.status]}</Badge>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </>
      )}

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">Current students overview</h2>
      {/* xl, not lg — these charts size themselves off the data (see the
          ChartCard comment) and a two-up grid at lg's ~1024px was too
          narrow for most of them not to need the scroll-within-card
          fallback; xl gives each card enough room that it usually doesn't. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ChartCard title="Students by department" subtitle="Current students in your scope.">
          {byDepartment ? <SimpleBarChart data={byDepartment} hue={SEQUENTIAL_BLUE} /> : <p className="py-8 text-center text-sm text-slate-400">Loading…</p>}
        </ChartCard>

        {isInstitution && (
          <ChartCard title="Placement rate by department" subtitle="% placed or multiple offers, current batch scope — not just headcount.">
            {placementRateByDept ? (
              placementRateByDept.length > 0 ? (
                <SimpleBarChart data={placementRateByDept} hue={SEQUENTIAL_BLUE} valueSuffix="%" />
              ) : (
                <p className="py-8 text-center text-sm text-slate-400">No students in this scope yet.</p>
              )
            ) : (
              <p className="py-8 text-center text-sm text-slate-400">Loading…</p>
            )}
          </ChartCard>
        )}

        <ChartCard title="Placement status" subtitle="Current students by outcome — placed/multiple offers from selected applications, not offer acceptance.">
          {placementShare ? <SimpleBarChart data={placementShare} hue={SEQUENTIAL_BLUE} /> : <p className="py-8 text-center text-sm text-slate-400">Loading…</p>}
        </ChartCard>

        <ChartCard title="Applications, last 8 weeks" subtitle="Weekly volume across all drives.">
          {applicationsTrend ? <TrendLineChart data={applicationsTrend} /> : <p className="py-8 text-center text-sm text-slate-400">Loading…</p>}
        </ChartCard>

        {/* Full width, not sharing the 2-up grid — a top-10 company bar
            chart needs the room; squeezed into half the grid it got
            cramped once there were more than 5-6 recruiters. */}
        <div className="xl:col-span-2">
          <ChartCard title="Top companies by offers (current)" subtitle="Current students/batch scope only — not alumni. Top 10 recruiters by offer count.">
            {offersByCompany ? (
              offersByCompany.length > 0 ? (
                <SimpleBarChart data={offersByCompany} hue={SEQUENTIAL_BLUE} />
              ) : (
                <p className="py-8 text-center text-sm text-slate-400">No offers recorded yet.</p>
              )
            ) : (
              <p className="py-8 text-center text-sm text-slate-400">Loading…</p>
            )}
          </ChartCard>
        </div>
      </div>

      {/* Its own section, clearly separated from the current-student numbers
          above — this is a different dataset (the Alumni archive, not the
          Offer records) and was previously sandwiched between two
          current-student charts with nothing distinguishing it, which is
          exactly what made "alumni vs current batch" confusing. Not scoped
          to the batch filter above — alumni batches aren't in that list. */}
      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">Alumni archive — passed-out batches</h2>
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="Alumni" value={alumniStats != null ? String(alumniStats.total) : "…"} icon={Users2} gradient="from-slate-500 to-slate-700" />
        <StatTile label="Unique placed" value={alumniStats != null ? String(alumniStats.placed) : "…"} icon={Award} gradient="from-pink-500 to-rose-600" />
        <StatTile label="Total offers" value={alumniTotalOffers != null ? String(alumniTotalOffers) : "…"} icon={FileText} gradient="from-sky-500 to-cyan-600" />
        <StatTile label="Entrepreneur" value={alumniStats != null ? String(alumniStats.entrepreneur) : "…"} icon={Briefcase} gradient="from-blue-500 to-indigo-600" />
        <StatTile label="Higher studies" value={alumniStats != null ? String(alumniStats.higherStudies) : "…"} icon={GraduationCap} gradient="from-amber-500 to-orange-600" />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ChartCard title="Alumni outcomes by batch" subtitle="From the Alumni archive — passed-out batches.">
          {alumniByYear ? (
            alumniByYear.length > 0 ? (
              <StackedColumnChart columns={alumniByYear} legend={alumniLegend} />
            ) : (
              <p className="py-8 text-center text-sm text-slate-400">
                No alumni records yet —{" "}
                <Link to="/staff/alumni" className="text-brand-700 underline">
                  add some
                </Link>
                .
              </p>
            )
          ) : (
            <p className="py-8 text-center text-sm text-slate-400">Loading…</p>
          )}
        </ChartCard>

        <ChartCard title="Alumni placement rate by batch" subtitle="% unique placed or multiple offers, per passed-out batch year.">
          {alumniPlacementRateByYear ? (
            alumniPlacementRateByYear.length > 0 ? (
              <SimpleBarChart data={alumniPlacementRateByYear} hue={SEQUENTIAL_BLUE} valueSuffix="%" />
            ) : (
              <p className="py-8 text-center text-sm text-slate-400">No alumni records yet.</p>
            )
          ) : (
            <p className="py-8 text-center text-sm text-slate-400">Loading…</p>
          )}
        </ChartCard>
      </div>

      {/* The number that doesn't drop every time a batch graduates — current
          students' offers plus every placed alumni offer, combined. */}
      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">All-time — current + alumni combined</h2>
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="Total offers (all-time)" value={allTimeOffersCount != null ? String(allTimeOffersCount) : "…"} icon={Award} gradient="from-pink-500 to-rose-600" />
      </div>
      <div className="grid grid-cols-1 gap-4">
        <ChartCard title="Top companies by offers (all-time)" subtitle="Current students + alumni combined — top 10 recruiters by offer count.">
          {offersByCompanyAllTime ? (
            offersByCompanyAllTime.length > 0 ? (
              <SimpleBarChart data={offersByCompanyAllTime} hue={SEQUENTIAL_BLUE} />
            ) : (
              <p className="py-8 text-center text-sm text-slate-400">No offers recorded yet.</p>
            )
          ) : (
            <p className="py-8 text-center text-sm text-slate-400">Loading…</p>
          )}
        </ChartCard>
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">
        {isInstitution || !myDept ? "What's happening" : `What's happening in ${myDept}`}
      </h2>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Briefcase className="h-4 w-4 text-brand-600" />
            Upcoming & ongoing drives
          </h3>
          <p className="mb-3 text-xs text-slate-500">
            {isInstitution || !myDept ? "Across every department." : "Open to your department (or open to all)."}
          </p>
          {upcomingDrives === null ? (
            <p className="py-6 text-center text-sm text-slate-400">Loading…</p>
          ) : upcomingDrives.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No upcoming or ongoing drives right now.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingDrives.map((d) => (
                <li key={d.driveId} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800">{d.companyName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {driveRoleSummary(d)} · {DRIVE_TYPE_LABEL[d.type]} · {new Date(d.driveDate).toLocaleDateString()}
                    </p>
                  </div>
                  <Badge variant={DRIVE_STATUS_BADGE[d.status]}>{d.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CalendarClock className="h-4 w-4 text-brand-600" />
            Training this week
          </h3>
          <p className="mb-3 text-xs text-slate-500">
            {isInstitution || !myDept ? "Sessions across every batch." : "Sessions in your department's batches."}
          </p>
          {upcomingSessions === null ? (
            <p className="py-6 text-center text-sm text-slate-400">Loading…</p>
          ) : upcomingSessions.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No sessions in the next 7 days.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingSessions.map(({ session, batch }) => (
                <li key={session.sessionId} className="py-2 text-sm">
                  <p className="font-medium text-slate-800">{session.topic}</p>
                  <p className="text-xs text-slate-500">
                    {batch?.name ?? session.batchId} · {new Date(session.date).toLocaleDateString()} · {session.startTime}–{session.endTime}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">Quick links</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {quickLinks.map(({ to, label, icon: Icon, description, gradient }) => (
          <Link key={to} to={to}>
            <Card className="flex items-center gap-3 p-4 transition-all hover:-translate-y-0.5 hover:shadow-md">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${gradient}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{label}</p>
                <p className="truncate text-xs text-slate-500">{description}</p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

// Every item on FACULTY_MENTOR_NAV_ITEMS (StaffShell.tsx) besides Dashboard
// itself — a mentor's whole menu is short enough that there's no reason to
// leave any of it off the dashboard's quick-access grid.
const FACULTY_MENTOR_QUICK_LINKS: { to: string; label: string; icon: LucideIcon; description: string; gradient: string }[] = [
  { to: "/staff/mentee-info", label: "Mentee Info", icon: Users, description: "Full profile for each mentee", gradient: "from-emerald-500 to-teal-600" },
  { to: "/staff/mentee-drive-status", label: "Mentee Drive Status", icon: ListChecks, description: "Every drive each mentee has applied to", gradient: "from-fuchsia-500 to-pink-600" },
  { to: "/staff/mentor-drives", label: "Drives", icon: Briefcase, description: "Every drive, read-only", gradient: "from-blue-500 to-indigo-600" },
  { to: "/staff/mentor-internships", label: "Internships", icon: Building2, description: "Your mentees' recorded internships", gradient: "from-cyan-500 to-blue-600" },
  { to: "/staff/mentor-training", label: "Training", icon: BookOpen, description: "What's running, and your mentees' attendance", gradient: "from-amber-500 to-orange-600" },
  { to: "/staff/mentor-tools", label: "Mentor Tools", icon: GraduationCap, description: "Follow-ups, mock interviews, reviews", gradient: "from-pink-500 to-rose-600" },
  { to: "/staff/mock-evaluations", label: "Mock Interview Modules", icon: ClipboardCheck, description: "Log or review mock interview evaluations", gradient: "from-indigo-500 to-purple-600" },
  { to: "/staff/mentor-reports", label: "Reports", icon: FileBarChart, description: "Mentee-scoped reports", gradient: "from-lime-500 to-green-600" },
  { to: "/staff/mock-evaluations", label: "Mock Interview Modules", icon: ClipboardCheck, description: "Daily evaluations for a company drive", gradient: "from-indigo-500 to-purple-600" },
];

/** faculty_mentor's whole job is ~10-12 assigned mentees — this dashboard is
 * built entirely from that roster (mentorMapping), not department-wide
 * drives/applications/alumni/training data the way CoordinatorDashboard is.
 * See the nav comment in StaffShell.tsx for the fuller reasoning. */
function FacultyMentorDashboard() {
  const { appUser, firebaseUser } = useAuth();
  const mentees = useMyMentees(appUser, firebaseUser?.uid);
  const rawStudents = useStudentsDirectory(appUser);
  const selectedDriveCountByStudent = useSelectedDriveCountByStudent(appUser);
  // placementStatus overridden with the effective value (see
  // effectivePlacementStatus's doc comment) once, here — stats.placed and
  // MenteeRow's badge below just read s.placementStatus normally and get
  // the corrected value for free.
  const students = useMemo(() => {
    if (!rawStudents || !selectedDriveCountByStudent) return null;
    return rawStudents.map((s) => ({ ...s, placementStatus: effectivePlacementStatus(s, selectedDriveCountByStudent.get(s.uid) ?? 0) }));
  }, [rawStudents, selectedDriveCountByStudent]);

  const studentsByUid = useMemo(() => Object.fromEntries((students ?? []).map((s) => [s.uid, s])), [students]);

  const menteeStudents = useMemo(() => {
    if (!mentees) return [];
    return mentees
      .map((m) => studentsByUid[m.studentId])
      .filter((s): s is Student => s !== undefined)
      .sort((a, b) => a.rollNo.localeCompare(b.rollNo));
  }, [mentees, studentsByUid]);

  const loading = mentees === null || students === null;

  // A mentor's mentees aren't necessarily all one batch (e.g. 2027 finals
  // and 2028 3rd-years both assigned to the same mentor) — see the same
  // reasoning on the Mentee Info batch filter.
  const byBatch = useMemo(() => {
    const counts = new Map<number, number>();
    for (const s of menteeStudents) counts.set(s.batchYear, (counts.get(s.batchYear) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  }, [menteeStudents]);

  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const visibleMentees = useMemo(
    () => (batchFilter ? menteeStudents.filter((s) => s.batchYear === batchFilter) : menteeStudents),
    [menteeStudents, batchFilter]
  );

  // Scoped to the batch filter, like everything else on this page — the
  // stat tiles above the roster used to always read the FULL unfiltered
  // menteeStudents list, so picking a batch changed the roster below but
  // left "My mentees"/"Verified"/"Placed"/"Top CGPA" exactly the same.
  const stats = useMemo(() => {
    if (loading) return null;
    const total = visibleMentees.length;
    const verified = visibleMentees.filter((s) => s.verifiedByFaculty).length;
    const placed = visibleMentees.filter((s) => s.placementStatus === "placed" || s.placementStatus === "multiple_offers").length;
    const topCgpa = total > 0 ? Math.max(...visibleMentees.map((s) => s.cgpa)) : 0;
    return { total, verified, placed, topCgpa };
  }, [visibleMentees, loading]);
  // Collapsed by default — listing every mentee (even with each row itself
  // collapsed) still pushed Quick Links well down the page. A mentor lands
  // on stat tiles + quick links first, and opens the roster when they
  // actually want it.
  const [menteesExpanded, setMenteesExpanded] = useState(false);

  // Named, not just the "Verified" stat tile's count — a mentor asking "who
  // do I need to follow up with" can't act on a number alone. Scoped to the
  // same batch filter as the list below it. Requested-but-not-verified
  // mentees sort first — they've already said "please check this," so
  // that's the more actionable half of the list.
  const unverifiedMentees = useMemo(
    () =>
      visibleMentees
        .filter((s) => !s.verifiedByFaculty)
        .sort((a, b) => (b.verificationRequestedAt ?? 0) - (a.verificationRequestedAt ?? 0)),
    [visibleMentees]
  );

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 via-indigo-600 to-purple-600 p-6 text-white shadow-lg shadow-brand-200 sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-48 w-48 rounded-full bg-purple-400/20 blur-2xl" />
        <div className="relative">
          <p className="text-sm font-medium text-white/80">Welcome back</p>
          <h1 className="mt-1 text-2xl font-semibold">{appUser?.name}</h1>
          <p className="mt-2 text-sm text-white/70">
            {appUser && "department" in appUser && appUser.department ? `${appUser.department} department` : ""}
          </p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <StatTile label="My mentees" value={stats ? String(stats.total) : "…"} icon={Users} gradient="from-emerald-500 to-teal-600" />
          {byBatch.length > 0 && (
            <p className="mt-1.5 px-1 text-xs text-slate-500">
              {byBatch.map(([year, count]) => `Batch ${year}: ${count}`).join(" · ")}
            </p>
          )}
        </div>
        <StatTile label="Verified" value={stats ? String(stats.verified) : "…"} icon={GraduationCap} gradient="from-blue-500 to-indigo-600" />
        <StatTile label="Placed" value={stats ? String(stats.placed) : "…"} icon={TrendingUp} gradient="from-amber-500 to-orange-600" />
        <StatTile label="Top CGPA" value={stats ? String(stats.topCgpa) : "…"} icon={FileBarChart} gradient="from-sky-500 to-cyan-600" />
      </div>

      <div className="mb-3 mt-8 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMenteesExpanded((v) => !v)}
          className="flex items-center gap-2 text-left"
        >
          {menteesExpanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            My mentees ({batchFilter ? `${visibleMentees.length} of ${menteeStudents.length}` : menteeStudents.length})
          </h2>
          {!menteesExpanded && !loading && unverifiedMentees.length > 0 && (
            <Badge variant="warning">{unverifiedMentees.length} not verified</Badge>
          )}
        </button>
        {byBatch.length > 1 && (
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value ? Number(e.target.value) : "")}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          >
            <option value="">All batches</option>
            {byBatch.map(([year]) => (
              <option key={year} value={year}>
                Batch {year}
              </option>
            ))}
          </select>
        )}
      </div>
      {menteesExpanded && (
        <>
          {!loading && unverifiedMentees.length > 0 && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Profile not verified ({unverifiedMentees.length}):{" "}
              {unverifiedMentees
                .map((s) => `${s.rollNo} — ${s.name}${s.verificationRequestedAt ? " (requested)" : ""}`)
                .join(", ")}
            </p>
          )}
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : menteeStudents.length === 0 ? (
            <EmptyState icon={Users} title="No mentees assigned to you yet" />
          ) : visibleMentees.length === 0 ? (
            <Card className="text-sm text-slate-400">No mentees in batch {batchFilter}.</Card>
          ) : (
            <div className="space-y-3">
              {visibleMentees.map((s) => (
                <MenteeRow key={s.studentId} student={s} />
              ))}
            </div>
          )}
        </>
      )}

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">Quick links</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FACULTY_MENTOR_QUICK_LINKS.map(({ to, label, icon: Icon, description, gradient }) => (
          <Link key={to} to={to}>
            <Card className="flex items-center gap-3 p-4 transition-all hover:-translate-y-0.5 hover:shadow-md">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${gradient}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{label}</p>
                <p className="truncate text-xs text-slate-500">{description}</p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function StaffDashboard() {
  const { appUser } = useAuth();
  if (appUser?.role === "faculty_mentor") return <FacultyMentorDashboard />;
  return <CoordinatorDashboard />;
}
