import { useMemo, useState } from "react";
import { FileText } from "lucide-react";
import type { JoiningReport, Offer, OfferStatus, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useMyMentees } from "../../lib/menteeFollowUpLib";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useAllOffers, useAllJoiningReports } from "../../lib/offersManagementLib";
import { useDrivesById } from "../../lib/graduateBatchLib";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import type { BadgeVariant } from "../../components/ui/Badge";
import { EmptyState } from "../../components/ui/EmptyState";
import { Skeleton } from "../../components/ui/Skeleton";
import { PageHeader } from "../../components/ui/PageHeader";

const OFFER_STATUS_BADGE: Record<OfferStatus, BadgeVariant> = {
  received: "brand",
  verified: "brand",
  accepted: "success",
  declined: "danger",
};

function OfferCard({
  offer,
  student,
  companyName,
  report,
}: {
  offer: Offer;
  student: Student | undefined;
  companyName: string;
  report: JoiningReport | undefined;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-1.5 font-medium text-slate-900">
            {student ? `${student.rollNo} — ${student.name}` : offer.studentId}
            {student?.pgProgram && <Badge variant="neutral">PG</Badge>}
          </p>
          <p className="text-sm text-slate-500">
            {companyName} — {offer.designation} · {offer.ctc} LPA
          </p>
        </div>
        <Badge variant={OFFER_STATUS_BADGE[offer.status]}>{offer.status}</Badge>
      </div>

      {offer.offerLetterUrl && (
        <a
          href={offer.offerLetterUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-sm font-medium text-brand-600 hover:underline"
        >
          View offer letter
        </a>
      )}

      {report && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-sm text-slate-600">
          <span>Joining: {new Date(report.joiningDate).toLocaleDateString()}</span>
          <Badge variant={report.status === "verified" ? "success" : "warning"}>{report.status}</Badge>
          <a href={report.proofUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
            View joining letter / ID card
          </a>
        </div>
      )}
    </Card>
  );
}

/** Read-only — recording/editing an offer, and verifying a joining report,
 * stay coordinator/hod-tier, same split as FacultyMentorDrives.tsx and
 * FacultyMentorInternships.tsx. Scoped to this mentor's own mentees, not
 * the whole department. */
export default function FacultyMentorOffers() {
  const { appUser, firebaseUser } = useAuth();
  const [statusFilter, setStatusFilter] = useState<OfferStatus | "">("");

  const mentees = useMyMentees(appUser, firebaseUser?.uid);
  const students = useStudentsDirectory(appUser);
  const offers = useAllOffers(appUser);
  const joiningReports = useAllJoiningReports(appUser);
  const drivesById = useDrivesById();

  const studentsByUid = useMemo(() => Object.fromEntries((students ?? []).map((s) => [s.uid, s])), [students]);
  const menteeUids = useMemo(() => new Set((mentees ?? []).map((m) => m.studentId)), [mentees]);

  const rows = useMemo(() => {
    if (!offers || !mentees) return null;
    return offers
      .filter((o) => menteeUids.has(o.studentId))
      .filter((o) => !statusFilter || o.status === statusFilter)
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [offers, mentees, menteeUids, statusFilter]);

  return (
    <div>
      <PageHeader
        title="Offers"
        subtitle="Offers recorded for your mentees — read-only, same records your coordinator manages."
        icon={FileText}
        gradient="from-emerald-500 to-teal-600"
      />

      {rows !== null && rows.length > 0 && (
        <div className="mb-4">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as OfferStatus | "")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:w-48"
          >
            <option value="">All statuses</option>
            <option value="received">Received</option>
            <option value="verified">Verified</option>
            <option value="accepted">Accepted</option>
            <option value="declined">Declined</option>
          </select>
        </div>
      )}

      {rows === null && (
        <div className="space-y-3">
          <Skeleton className="h-32" />
        </div>
      )}

      {rows !== null && rows.length === 0 && (
        <EmptyState icon={FileText} title="No offers recorded for your mentees yet" />
      )}

      <div className="space-y-4">
        {rows?.map((o) => (
          <OfferCard
            key={o.offerId}
            offer={o}
            student={studentsByUid[o.studentId]}
            companyName={drivesById?.[o.driveId]?.companyName ?? "Unknown"}
            report={joiningReports[o.offerId]}
          />
        ))}
      </div>
    </div>
  );
}
