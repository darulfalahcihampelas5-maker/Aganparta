import { isAssignmentForClass, isClassMatch, isExamForClass, isPASItem, isPTSItem, isSameNisn } from "./gradeUtils";

export const hasNumericScoreVal = (val: any): boolean =>
  val !== undefined && val !== null && val !== "" && !Number.isNaN(Number(val));

export const isIncompleteExamStub = (f: any): boolean => {
  if (!f) return true;
  const hasSubmittedAnswers = Boolean(
    f.answers?.items && typeof f.answers.items === "object" && Object.keys(f.answers.items).length > 0
  );
  const hasCompletionStamp = Boolean(f.submittedAt || f.gradedAt);
  if (f.status === "melanggar" && !hasSubmittedAnswers && !hasCompletionStamp) {
    return true;
  }
  const rawNum =
    f.nilai !== undefined && f.nilai !== null && f.nilai !== "" ? Number(f.nilai) : Number(f.score);
  return (
    !Number.isNaN(rawNum) &&
    rawNum === 0 &&
    Number(f.violationCount || 0) > 0 &&
    !hasSubmittedAnswers &&
    !f.isRemedial &&
    !f.gradedAt &&
    !f.isManualColumn &&
    f.status !== "selesai"
  );
};

export const pickPreferredGradeRecord = (existing: any, incoming: any): any => {
  if (!existing) return incoming;
  if (!incoming) return existing;
  const exHas = hasNumericScoreVal(existing.nilai ?? existing.score);
  const inHas = hasNumericScoreVal(incoming.nilai ?? incoming.score);
  if (!exHas && inHas) return incoming;
  if (exHas && !inHas) return existing;
  const exTime = new Date(existing.gradedAt || existing.updatedAt || existing.submittedAt || 0).getTime() || 0;
  const inTime = new Date(incoming.gradedAt || incoming.updatedAt || incoming.submittedAt || 0).getTime() || 0;
  return inTime >= exTime ? { ...existing, ...incoming } : existing;
};

export const getUnifiedAbsensiStats = (s: any, absList: any[], targetClass?: string) => {
  let hadir = 0;
  let sakit = 0;
  let izin = 0;
  let alpa = 0;
  let dispen = 0;

  if (!s) {
    return { hadir, sakit, izin, alpa, dispen, total: 0, persentase: 0, nilaiKehadiran: 100 };
  }

  const cls = targetClass || s.kelas || "";
  const relevantAbs = (absList || []).filter((a) => {
    if (!cls) return true;
    return isClassMatch(a.kelasRef || a.kelas || "", cls);
  });

  relevantAbs.forEach((a) => {
    let statusVal: string | null = null;
    if (a.data && typeof a.data === "object") {
      if (s.nisn && a.data[s.nisn] !== undefined) {
        statusVal = String(a.data[s.nisn]);
      } else if (s.nis && a.data[s.nis] !== undefined) {
        statusVal = String(a.data[s.nis]);
      } else if (s.id && a.data[s.id] !== undefined) {
        statusVal = String(a.data[s.id]);
      } else {
        const matchedEntry = Object.entries(a.data).find(
          ([k]) => isSameNisn(k, s.nisn) || isSameNisn(k, s.nis)
        );
        if (matchedEntry && matchedEntry[1] !== undefined) {
          statusVal = String(matchedEntry[1]);
        }
      }
    } else if (
      isSameNisn(a.nisn, s.nisn) ||
      isSameNisn(a.nisn, s.nis) ||
      (s.id && a.studentId === s.id)
    ) {
      statusVal = String(a.status || "");
    }

    if (statusVal) {
      const st = statusVal.trim().toLowerCase();
      if (st === "hadir" || st === "h") hadir++;
      else if (st === "sakit" || st === "s") sakit++;
      else if (st === "izin" || st === "i") izin++;
      else if (st === "alpa" || st === "a") alpa++;
      else if (st === "dispen" || st === "d") dispen++;
    }
  });

  const total = hadir + sakit + izin + alpa + dispen;
  const persentase = total > 0 ? Math.round(((hadir + dispen) / total) * 100) : 0;
  const nilaiKehadiran = total > 0 ? persentase : 100;

  return { hadir, sakit, izin, alpa, dispen, total, persentase, nilaiKehadiran };
};

export const doesSubmissionMatchItem = (sub: any, itemId: string): boolean => {
  if (!sub || !itemId) return false;
  if (String(sub.assignmentId || "") === itemId) return true;
  const sid = String(sub.id || "");
  if (!sid) return false;
  return sid === itemId || sid.endsWith(`_${itemId}`) || sid.endsWith(`-${itemId}`);
};

export const doesFinalGradeMatchItem = (f: any, itemId: string): boolean => {
  if (!f || !itemId) return false;
  if (String(f.assignmentId || "") === itemId) return true;
  if (String(f.examId || "") === itemId) return true;
  if (String(f.alignmentId || "") === itemId) return true;
  const fid = String(f.id || "");
  if (!fid) return false;
  return fid === itemId || fid.startsWith(`${itemId}_`) || fid.endsWith(`_${itemId}`);
};

export const resolveAssignmentScore = (sub: any, fGrade: any, editedScore?: any): any => {
  if (editedScore !== undefined) return editedScore;
  const subHas = hasNumericScoreVal(sub?.nilai);
  const fgRaw = fGrade?.nilai ?? fGrade?.score;
  const fgHas = hasNumericScoreVal(fgRaw);

  if (subHas && fgHas) {
    const subTime = new Date(sub?.gradedAt || sub?.updatedAt || sub?.submittedAt || 0).getTime() || 0;
    const fgTime = new Date(fGrade?.gradedAt || fGrade?.updatedAt || fGrade?.submittedAt || 0).getTime() || 0;
    if (fgTime > subTime) return fgRaw;
    if (sub?.status === "sudah dinilai" || subTime >= fgTime) return sub.nilai;
    return fgRaw;
  }
  if (subHas && sub?.status === "sudah dinilai") return sub.nilai;
  if (fgHas) return fgRaw;
  if (subHas) return sub.nilai;
  return "";
};

export const resolveExamScore = (fGrade: any, sub: any, editedScore?: any): any => {
  if (editedScore !== undefined) return editedScore;
  const fgRaw = fGrade?.nilai ?? fGrade?.score;
  if (fGrade && !isIncompleteExamStub(fGrade) && hasNumericScoreVal(fgRaw)) {
    return fgRaw;
  }
  if (hasNumericScoreVal(sub?.nilai)) {
    return sub.nilai;
  }
  return "";
};

export interface ComputeRaporParams {
  student: any;
  targetClass?: string;
  assignmentsList: any[];
  examsList: any[];
  submissionsList: any[];
  finalGradesList: any[];
  absensiList: any[];
  rubric: { kehadiran?: number; tugas?: number; uts?: number; uas?: number } | null | undefined;
  deletedColumnIds?: Set<string>;
  editedRekapGrades?: Record<string, any>;
}

export interface UnifiedGradeDisplayItem {
  id: string;
  title: string;
  bab: string;
  subtitle: string;
  type: "Tugas" | "Ujian";
  nilai: number;
  isManual: boolean;
  tanggalMulai: string;
  tanggalSubmit?: string | null;
  tanggal: string;
  rawDate: string;
  categoryItem: any;
}

const formatShortIdDate = (raw: any): string => {
  if (!raw) return "-";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
};

export function computeStudentRaporSummary(params: ComputeRaporParams) {
  const {
    student,
    targetClass: explicitClass,
    assignmentsList,
    examsList,
    submissionsList,
    finalGradesList,
    absensiList,
    rubric,
    deletedColumnIds,
    editedRekapGrades,
  } = params;

  const targetClass =
    explicitClass && explicitClass !== "SEMUA_KELAS" ? explicitClass : student?.kelas || "";

  const absensi = getUnifiedAbsensiStats(student, absensiList, targetClass);
  const nilaiKehadiran = absensi.nilaiKehadiran;

  if (!student) {
    return {
      absensi,
      nilaiKehadiran,
      avgTugas: 0,
      avgTugasRaw: 0,
      nilaiUts: 0,
      nilaiUas: 0,
      finalScore: 0,
      gradeItems: [] as UnifiedGradeDisplayItem[],
    };
  }

  const stuNisn = String(student.nisn || student.nis || "").trim();
  const stuSubs = (submissionsList || []).filter(
    (s) =>
      isSameNisn(s.nisn, student.nisn) ||
      isSameNisn(s.nis, student.nisn) ||
      isSameNisn(s.nisn, student.nis) ||
      isSameNisn(s.nis, student.nis) ||
      !s.nisn
  );

  const stuGrades = (finalGradesList || []).filter(
    (f) =>
      isSameNisn(f.nisn, student.nisn) ||
      isSameNisn(f.nis, student.nisn) ||
      isSameNisn(f.nisn, student.nis) ||
      isSameNisn(f.nis, student.nis)
  );

  const tugasVals: number[] = [];
  let nilaiUts = 0;
  let nilaiUas = 0;
  const matchedColumnIds = new Set<string>();
  const matchedGradeRecordIds = new Set<string>();
  const gradeItems: UnifiedGradeDisplayItem[] = [];

  // 1. Class Assignments
  (assignmentsList || [])
    .filter((a) => !deletedColumnIds?.has(a.id) && isAssignmentForClass(a, targetClass))
    .forEach((a) => {
      matchedColumnIds.add(String(a.id));
      const sub = stuSubs.find((s) => doesSubmissionMatchItem(s, String(a.id)));
      let fGrade: any = null;
      stuGrades.forEach((f) => {
        if (doesFinalGradeMatchItem(f, String(a.id))) {
          if (f.id) matchedGradeRecordIds.add(String(f.id));
          fGrade = pickPreferredGradeRecord(fGrade, f);
        }
      });

      const cellKey = `${a.id}_${stuNisn}`;
      const editedVal =
        editedRekapGrades && editedRekapGrades[cellKey] !== undefined
          ? editedRekapGrades[cellKey]
          : undefined;
      const resolvedVal = resolveAssignmentScore(sub, fGrade, editedVal);

      if (hasNumericScoreVal(resolvedVal)) {
        const num = Number(resolvedVal);
        if (isPTSItem(a)) nilaiUts = num;
        else if (isPASItem(a)) nilaiUas = num;
        else tugasVals.push(num);

        const startDateRaw =
          a.startDate || a.publishedAt || a.createdAt || fGrade?.startDate || fGrade?.publishedAt;
        const submitDateRaw = sub?.submittedAt;
        const formattedStart = formatShortIdDate(startDateRaw);
        const formattedSubmit = submitDateRaw ? formatShortIdDate(submitDateRaw) : null;

        gradeItems.push({
          id: a.id,
          title: a.materi || a.title || "Tugas",
          bab: a.bab || fGrade?.bab || "Informatika",
          subtitle: a.description || "Tugas Mandiri/Kelompok",
          type: "Tugas",
          nilai: num,
          isManual: Boolean(a.isManualColumn || fGrade?.isManualColumn || !submitDateRaw),
          tanggalMulai: formattedStart,
          tanggalSubmit: formattedSubmit,
          tanggal: formattedSubmit && formattedSubmit !== "-" ? formattedSubmit : formattedStart,
          rawDate: startDateRaw || submitDateRaw || fGrade?.gradedAt || "",
          categoryItem: a,
        });
      } else {
        if (isPTSItem(a)) nilaiUts = 0;
        else if (isPASItem(a)) nilaiUas = 0;
        else tugasVals.push(0);
      }
    });

  // 2. Class Exams / CBT
  (examsList || [])
    .filter((e) => !deletedColumnIds?.has(e.id) && isExamForClass(e, targetClass))
    .forEach((e) => {
      matchedColumnIds.add(String(e.id));
      let fGrade: any = null;
      stuGrades.forEach((f) => {
        if (doesFinalGradeMatchItem(f, String(e.id))) {
          if (f.id) matchedGradeRecordIds.add(String(f.id));
          fGrade = pickPreferredGradeRecord(fGrade, f);
        }
      });
      const sub = stuSubs.find((s) => doesSubmissionMatchItem(s, String(e.id)));

      const cellKey = `${e.id}_${stuNisn}`;
      const editedVal =
        editedRekapGrades && editedRekapGrades[cellKey] !== undefined
          ? editedRekapGrades[cellKey]
          : undefined;
      const resolvedVal = resolveExamScore(fGrade, sub, editedVal);

      if (hasNumericScoreVal(resolvedVal)) {
        const num = Number(resolvedVal);
        if (isPTSItem(e)) nilaiUts = num;
        else if (isPASItem(e)) nilaiUas = num;
        else tugasVals.push(num);

        const startDateRaw =
          e.startDate ||
          e.publishedAt ||
          e.createdAt ||
          fGrade?.submittedAt ||
          fGrade?.gradedAt ||
          fGrade?.startDate;
        const formattedStart = formatShortIdDate(startDateRaw);

        gradeItems.push({
          id: e.id,
          title: e.title || e.materi || fGrade?.title || "Ujian CBT",
          bab: e.bab || fGrade?.bab || "Informatika",
          subtitle: "Ujian / Evaluasi",
          type: "Ujian",
          nilai: num,
          isManual: Boolean(e.isManualColumn || fGrade?.isManualColumn || e.isManual),
          tanggalMulai: formattedStart,
          tanggal: formattedStart,
          rawDate: startDateRaw || fGrade?.gradedAt || "",
          categoryItem: e,
        });
      } else {
        if (isPTSItem(e)) nilaiUts = 0;
        else if (isPASItem(e)) nilaiUas = 0;
        else tugasVals.push(0);
      }
    });

  // 3. Standalone / Recovered grades in finalGradesList not tied to above class metadata (and not deleted)
  const standaloneByColId = new Map<string, any>();
  stuGrades.forEach((f) => {
    if (isIncompleteExamStub(f)) return;
    const rawId = String(f.id || "");
    const docPrefix = rawId.includes("_") ? rawId.substring(0, rawId.lastIndexOf("_")) : "";
    const colId = String(f.assignmentId || f.examId || f.alignmentId || docPrefix || rawId).trim();
    if (!colId) return;
    if (deletedColumnIds?.has(colId)) return;
    if (matchedColumnIds.has(colId) || (rawId && matchedGradeRecordIds.has(rawId))) return;

    // If this grade explicitly references a deleted or non-class assignment/exam metadata, skip
    const anyAsg = (assignmentsList || []).find((a) => String(a.id) === colId);
    const anyExam = (examsList || []).find((e) => String(e.id) === colId);
    if (anyAsg && !isAssignmentForClass(anyAsg, targetClass)) return;
    if (anyExam && !isExamForClass(anyExam, targetClass)) return;

    const rawScore = f.nilai ?? f.score;
    if (!hasNumericScoreVal(rawScore)) return;

    standaloneByColId.set(colId, pickPreferredGradeRecord(standaloneByColId.get(colId), f));
  });

  standaloneByColId.forEach((f, colId) => {
    const cellKey = `${colId}_${stuNisn}`;
    const editedVal =
      editedRekapGrades && editedRekapGrades[cellKey] !== undefined
        ? editedRekapGrades[cellKey]
        : undefined;
    const resolvedVal = editedVal !== undefined ? editedVal : (f.nilai ?? f.score);
    if (!hasNumericScoreVal(resolvedVal)) return;

    const num = Number(resolvedVal);
    if (isPTSItem(f)) nilaiUts = num;
    else if (isPASItem(f)) nilaiUas = num;
    else tugasVals.push(num);

    const isExam = Boolean(
      colId.startsWith("EXM-") ||
        colId.startsWith("ujian-") ||
        f.type === "CBT" ||
        f.type === "exam" ||
        f.examId ||
        /cbt|ujian|pretes|postes|pretest|posttest/i.test(f.title || f.examTitle || "")
    );
    const startDateRaw = f.startDate || f.publishedAt || f.gradedAt || f.submittedAt;
    const formattedStart = formatShortIdDate(startDateRaw);

    gradeItems.push({
      id: colId,
      title: f.title || f.materi || f.examTitle || (isExam ? "Ujian Online" : "Tugas / Penilaian"),
      bab: f.bab || "Informatika",
      subtitle: isExam ? "Ujian / Evaluasi" : f.description || "Tugas / Penilaian",
      type: isExam ? "Ujian" : "Tugas",
      nilai: num,
      isManual: true,
      tanggalMulai: formattedStart,
      tanggal: formattedStart,
      rawDate: startDateRaw || "",
      categoryItem: f,
    });
  });

  gradeItems.sort((a, b) => {
    if (!a.rawDate) return 1;
    if (!b.rawDate) return -1;
    return new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime();
  });

  const avgTugasRaw =
    tugasVals.length > 0 ? tugasVals.reduce((sum, v) => sum + v, 0) / tugasVals.length : 0;

  const rKehadiran = Number(rubric?.kehadiran ?? 20);
  const rTugas = Number(rubric?.tugas ?? 50);
  const rUts = Number(rubric?.uts ?? 10);
  const rUas = Number(rubric?.uas ?? 20);

  const finalScore = Math.round(
    nilaiKehadiran * (rKehadiran / 100) +
      avgTugasRaw * (rTugas / 100) +
      nilaiUts * (rUts / 100) +
      nilaiUas * (rUas / 100)
  );

  return {
    absensi,
    nilaiKehadiran,
    avgTugas: Math.round(avgTugasRaw),
    avgTugasRaw,
    nilaiUts: Math.round(nilaiUts),
    nilaiUas: Math.round(nilaiUas),
    finalScore,
    gradeItems,
  };
}
