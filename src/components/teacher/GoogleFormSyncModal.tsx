import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { doc, writeBatch } from "firebase/firestore";
import { db } from "../../lib/firebase";
import { supabase, isSupabaseConfigured } from "../../lib/supabase";
import {
  isFirebaseQuotaExhausted,
  isSupabaseQuotaError,
  isSupabaseQuotaExhausted,
  setFirebaseQuotaExhausted,
  setSupabaseQuotaExhausted,
} from "../../lib/supabaseSync";
import {
  ensureGoogleWorkspaceToken,
  GOOGLE_FORMS_BODY_SCOPE,
  GOOGLE_FORMS_RESPONSES_SCOPE,
} from "../../lib/googleAuth";
import { extractStudentDisplayName, doesStudentClassMatch } from "../../lib/googleFormsExport";
import {
  FetchGoogleFormResponsesResult,
  fetchGoogleFormResponsesForSync,
  GoogleFormSyncCandidate,
  resolveExamGoogleFormId,
} from "../../lib/googleFormsSync";

export interface GoogleFormSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  examsList: any[];
  studentsList: any[];
  classesList: any[];
  finalGradesList: any[];
  initialExamId?: string;
  initialFormUrlOrId?: string;
  onSyncSuccess: (params: {
    exam: any;
    formId: string;
    savedGrades: any[];
  }) => void;
}

export const GoogleFormSyncModal: React.FC<GoogleFormSyncModalProps> = ({
  isOpen,
  onClose,
  examsList,
  studentsList,
  classesList = [],
  finalGradesList,
  initialExamId,
  initialFormUrlOrId,
  onSyncSuccess,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<string>("");
  const [formUrlInput, setFormUrlInput] = useState<string>("");
  const [duplicateStrategy, setDuplicateStrategy] = useState<"latest" | "highest">("latest");
  const [scaleTo100, setScaleTo100] = useState<boolean>(true);
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(true);
  const [searchFilter, setSearchFilter] = useState<string>("");
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>("SEMUA_KELAS");

  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [fetchResult, setFetchResult] = useState<FetchGoogleFormResponsesResult | null>(null);
  const [candidates, setCandidates] = useState<GoogleFormSyncCandidate[]>([]);

  const sortedExams = useMemo(() => {
    return [...(examsList || [])].sort((a, b) => {
      const aHasForm = a?.googleFormUrl || a?.googleFormEditUrl || a?.googleFormId ? 1 : 0;
      const bHasForm = b?.googleFormUrl || b?.googleFormEditUrl || b?.googleFormId ? 1 : 0;
      if (aHasForm !== bHasForm) return bHasForm - aHasForm;
      const aTime = new Date(a?.updatedAt || a?.createdAt || 0).getTime() || 0;
      const bTime = new Date(b?.updatedAt || b?.createdAt || 0).getTime() || 0;
      return bTime - aTime;
    });
  }, [examsList]);

  const selectedExam = useMemo(
    () => sortedExams.find((e) => e.id === selectedExamId) || null,
    [sortedExams, selectedExamId]
  );

  const sortedStudents = useMemo(() => {
    return [...(studentsList || [])]
      .filter((s) => s && String(s.nisn || s.nis || "").trim())
      .map((s) => ({
        nisn: String(s.nisn || s.nis || "").trim(),
        name: extractStudentDisplayName(s) || "Tanpa Nama",
        kelas: String(s.kelas || "").trim(),
      }))
      .sort((a, b) => {
        const clsCmp = a.kelas.localeCompare(b.kelas, "id");
        if (clsCmp !== 0) return clsCmp;
        return a.name.localeCompare(b.name, "id");
      });
  }, [studentsList]);

  // Initialize modal state whenever opened
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setFetchResult(null);
    setCandidates([]);
    setSearchFilter("");
    setSelectedClassFilter("SEMUA_KELAS");

    const defaultExam =
      (initialExamId ? sortedExams.find((e) => e.id === initialExamId) : null) ||
      sortedExams.find((e) => e?.googleFormId || e?.googleFormEditUrl || e?.googleFormUrl) ||
      sortedExams[0] ||
      null;

    setSelectedExamId(defaultExam?.id || "");
    if (initialFormUrlOrId && initialFormUrlOrId.trim()) {
      setFormUrlInput(initialFormUrlOrId.trim());
    } else if (defaultExam) {
      setFormUrlInput(
        String(
          defaultExam.googleFormId ||
            defaultExam.googleFormEditUrl ||
            defaultExam.googleFormUrl ||
            ""
        ).trim()
      );
    } else {
      setFormUrlInput("");
    }
  }, [isOpen, initialExamId, initialFormUrlOrId, sortedExams]);

  const handleSelectExamChange = (newExamId: string) => {
    setSelectedExamId(newExamId);
    setFetchResult(null);
    setCandidates([]);
    setErrorMsg("");
    const ex = sortedExams.find((e) => e.id === newExamId);
    if (ex) {
      setFormUrlInput(
        String(ex.googleFormId || ex.googleFormEditUrl || ex.googleFormUrl || "").trim()
      );
    }
  };

  const resolvedPreviewId = useMemo(() => {
    if (formUrlInput.trim()) {
      return resolveExamGoogleFormId({ googleFormEditUrl: formUrlInput, googleFormUrl: formUrlInput, googleFormId: formUrlInput });
    }
    return resolveExamGoogleFormId(selectedExam);
  }, [formUrlInput, selectedExam]);

  const existingExamGrades = useMemo(() => {
    if (!selectedExam?.id) return [];
    return (finalGradesList || []).filter(
      (g) => g.examId === selectedExam.id || g.assignmentId === selectedExam.id
    );
  }, [finalGradesList, selectedExam]);

  const existingGradeMap = useMemo(() => {
    const map = new Map<string, number>();
    existingExamGrades.forEach((g: any) => {
      const nisn = String(g?.nisn || "").trim();
      const score = g?.nilai ?? g?.score;
      if (nisn && score !== undefined && score !== null && score !== "" && !Number.isNaN(Number(score))) {
        map.set(nisn, Number(score));
      }
    });
    return map;
  }, [existingExamGrades]);

  const handleFetchResponses = async () => {
    if (!selectedExam) {
      setErrorMsg("Pilih Ujian target di Buku Nilai terlebih dahulu.");
      return;
    }
    if (!formUrlInput.trim()) {
      setErrorMsg("Masukkan Link Editor Google Form atau Form ID terlebih dahulu.");
      return;
    }

    setIsFetching(true);
    setErrorMsg("");
    try {
      const { accessToken } = await ensureGoogleWorkspaceToken([
        GOOGLE_FORMS_BODY_SCOPE,
        GOOGLE_FORMS_RESPONSES_SCOPE,
      ]);

      const result = await fetchGoogleFormResponsesForSync({
        formIdInput: formUrlInput.trim(),
        accessToken,
        students: studentsList,
        existingExamGrades,
        duplicateStrategy,
        scaleTo100,
      });

      const initialRows = result.candidates.map((row) => ({
        ...row,
        selected:
          Boolean(row.matchedNisn) &&
          (overwriteExisting || row.existingGradeValue === null),
      }));

      setFetchResult(result);
      setCandidates(initialRows);
    } catch (err: any) {
      console.warn("Gagal mengambil jawaban Google Form:", err);
      setErrorMsg(err?.message || "Gagal mengambil jawaban dari Google Form.");
    } finally {
      setIsFetching(false);
    }
  };

  const handleToggleScale = (useScale100: boolean) => {
    setScaleTo100(useScale100);
    setCandidates((prev) =>
      prev.map((row) => ({
        ...row,
        selectedScore: useScale100
          ? row.normalizedScore
          : Math.min(100, Math.max(0, Math.round(row.rawScore))),
      }))
    );
  };

  const handleToggleOverwrite = (allowOverwrite: boolean) => {
    setOverwriteExisting(allowOverwrite);
    setCandidates((prev) =>
      prev.map((row) => {
        if (!row.matchedNisn) return row;
        if (!allowOverwrite && row.existingGradeValue !== null) {
          return { ...row, selected: false };
        }
        return { ...row, selected: true };
      })
    );
  };

  const handleManualStudentMatch = (rowKey: string, nisn: string) => {
    const stu = sortedStudents.find((s) => s.nisn === nisn);
    setCandidates((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;
        if (!stu) {
          return {
            ...row,
            matchedNisn: "",
            matchedStudentName: "",
            matchedKelas: "",
            matchConfidence: "unmatched",
            existingGradeValue: null,
            selected: false,
          };
        }
        const prevVal = existingGradeMap.has(stu.nisn) ? existingGradeMap.get(stu.nisn)! : null;
        return {
          ...row,
          matchedNisn: stu.nisn,
          matchedStudentName: stu.name,
          matchedKelas: stu.kelas,
          matchConfidence: "manual",
          existingGradeValue: prevVal,
          selected: overwriteExisting || prevVal === null,
        };
      })
    );
  };

  const handleScoreInputChange = (rowKey: string, rawVal: string) => {
    const parsed = rawVal === "" ? 0 : Math.min(100, Math.max(0, Number(rawVal)));
    setCandidates((prev) =>
      prev.map((row) =>
        row.key === rowKey
          ? { ...row, selectedScore: Number.isFinite(parsed) ? parsed : 0 }
          : row
      )
    );
  };

  const filteredCandidates = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const clsFilter = selectedClassFilter;

    return candidates.filter((c) => {
      // 1. Class filter check
      if (clsFilter && clsFilter !== "SEMUA_KELAS") {
        const studentCls = c.matchedKelas || c.responseClass || "";
        if (!doesStudentClassMatch(studentCls, clsFilter)) {
          return false;
        }
      }

      // 2. Search query check
      if (q) {
        const matchName = c.responseName.toLowerCase().includes(q) || c.matchedStudentName.toLowerCase().includes(q);
        const matchClass = c.responseClass.toLowerCase().includes(q) || c.matchedKelas.toLowerCase().includes(q);
        const matchNisn = c.matchedNisn.toLowerCase().includes(q);
        if (!matchName && !matchClass && !matchNisn) return false;
      }

      return true;
    });
  }, [candidates, searchFilter, selectedClassFilter]);

  const selectedReadyRows = useMemo(
    () => candidates.filter((c) => c.selected && Boolean(c.matchedNisn)),
    [candidates]
  );

  const matchedCount = useMemo(
    () => candidates.filter((c) => Boolean(c.matchedNisn)).length,
    [candidates]
  );

  const unmatchedCount = useMemo(
    () => candidates.filter((c) => !c.matchedNisn).length,
    [candidates]
  );

  const handleSaveToBukuNilai = async () => {
    if (!selectedExam || !fetchResult) return;
    if (selectedReadyRows.length === 0) {
      setErrorMsg("Belum ada baris nilai siswa yang terpilih dan cocok dengan data siswa SiPinter.");
      return;
    }

    setIsSaving(true);
    setErrorMsg("");

    try {
      const nowIso = new Date().toISOString();
      const examId = String(selectedExam.id);
      const examTitle = String(selectedExam.title || fetchResult.formTitle || "Ujian Google Form").trim();
      const examBab = String(selectedExam.bab || "Informatika").trim();
      const examStartDate =
        selectedExam.startDate || selectedExam.publishedAt || selectedExam.createdAt || nowIso;

      // Deduplicate by NISN in case teacher manually mapped two rows to the same student
      const byNisn = new Map<string, GoogleFormSyncCandidate>();
      selectedReadyRows.forEach((row) => {
        byNisn.set(row.matchedNisn, row);
      });

      const supaRows: any[] = [];
      const fsPayloads: Array<{ ref: any; data: any }> = [];
      const savedGrades: any[] = [];

      byNisn.forEach((row, nisn) => {
        const fgId = `${examId}_${nisn}`;
        const numericScore = Math.min(100, Math.max(0, Number(row.selectedScore) || 0));
        const answersMeta = {
          source: "google_form",
          formId: fetchResult.formId,
          responseId: row.responseId,
          rawScore: row.rawScore,
          maxScore: row.maxPossiblePoints,
          responseClass: row.responseClass,
          responseName: row.responseName,
          tokenEntered: row.tokenEntered,
        };

        const fgData = {
          id: fgId,
          examId,
          assignmentId: examId,
          nisn,
          studentName: row.matchedStudentName,
          kelas: row.matchedKelas,
          nilai: numericScore,
          score: numericScore,
          title: examTitle,
          examTitle,
          bab: examBab,
          type: "CBT",
          source: "google_form",
          googleFormId: fetchResult.formId,
          googleFormResponseId: row.responseId,
          answers: answersMeta,
          startDate: examStartDate,
          publishedAt: examStartDate,
          submittedAt: row.submittedAt || nowIso,
          gradedAt: nowIso,
          updatedAt: nowIso,
        };

        savedGrades.push(fgData);

        supaRows.push({
          id: fgId,
          exam_id: examId,
          assignment_id: examId,
          nisn,
          student_name: row.matchedStudentName,
          kelas: row.matchedKelas,
          nilai: numericScore,
          score: numericScore,
          submitted_at: row.submittedAt || nowIso,
          violation_count: 0,
          answers: answersMeta,
          is_remedial: false,
          remedial_score: null,
        });

        fsPayloads.push({
          ref: doc(db, "final_grades", fgId),
          data: fgData,
        });
      });

      let supabaseSaved = false;
      const canUseSupabase = Boolean(isSupabaseConfigured && supabase && !isSupabaseQuotaExhausted());

      if (canUseSupabase && supaRows.length > 0) {
        const { error } = await supabase!.from("final_grades").upsert(supaRows);
        if (!error) {
          supabaseSaved = true;
        } else {
          if (isSupabaseQuotaError(error)) setSupabaseQuotaExhausted(true);
          console.warn("Supabase batch Google Form grade sync error:", error);
        }
      }

      if (!isFirebaseQuotaExhausted() && fsPayloads.length > 0) {
        const fsTask = (async () => {
          try {
            for (let i = 0; i < fsPayloads.length; i += 400) {
              const chunk = fsPayloads.slice(i, i + 400);
              const batch = writeBatch(db);
              chunk.forEach(({ ref, data }) => batch.set(ref, data, { merge: true }));
              await batch.commit();
            }
          } catch (err: any) {
            if (err?.message?.includes("Quota") || err?.code === "resource-exhausted") {
              setFirebaseQuotaExhausted(true);
            } else {
              console.warn("Firestore batch Google Form grade sync warning:", err);
            }
          }
        })();

        if (supabaseSaved) {
          void fsTask;
        } else {
          await fsTask;
        }
      }

      onSyncSuccess({
        exam: selectedExam,
        formId: fetchResult.formId,
        savedGrades,
      });
      onClose();
    } catch (err: any) {
      console.warn("Gagal menyimpan nilai Google Form ke Buku Nilai:", err);
      setErrorMsg(err?.message || "Terjadi kesalahan saat menyimpan nilai ke Buku Nilai.");
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-sm">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-700 via-teal-700 to-cyan-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center">
              <RefreshCw className={`w-5 h-5 text-white ${isFetching ? "animate-spin" : ""}`} />
            </div>
            <div>
              <h3 className="font-bold text-base">
                Tarik &amp; Sinkronkan Nilai Google Form ke Buku Nilai
              </h3>
              <p className="text-xs text-emerald-100">
                Ambil skor jawaban kuis Google Form otomatis dan cocokkan ke daftar siswa SiPinter.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isFetching || isSaving}
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/15 text-emerald-100 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Step 1: Select Exam & Google Form Source */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1">
                  1. Pilih Kolom Ujian di Buku Nilai
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => handleSelectExamChange(e.target.value)}
                  disabled={isFetching || isSaving}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
                >
                  {sortedExams.length === 0 && (
                    <option value="">Belum ada ujian dibuat</option>
                  )}
                  {sortedExams.map((ex) => {
                    const hasForm = Boolean(ex.googleFormId || ex.googleFormEditUrl || ex.googleFormUrl);
                    return (
                      <option key={ex.id} value={ex.id}>
                        {hasForm ? "[Ada G-Form] " : ""}
                        {ex.title} ({ex.kelasRef || "Semua Kelas"})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600">
                    2. Link Editor / ID Google Form
                  </label>
                  {formUrlInput.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(formUrlInput.trim());
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                      title="Salin Link Editor / ID Google Form"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Salin Link</span>
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={formUrlInput}
                    onChange={(e) => setFormUrlInput(e.target.value)}
                    disabled={isFetching || isSaving}
                    placeholder="https://docs.google.com/forms/d/.../edit atau Form ID"
                    className="w-full px-3 py-2 pr-16 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
                  />
                  {formUrlInput.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(formUrlInput.trim());
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer"
                    >
                      Salin
                    </button>
                  )}
                </div>
              </div>
            </div>

            {resolvedPreviewId.isPublishedResponderUrl && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
                <strong>Perhatian:</strong> Link yang terisi adalah tautan pengisian siswa (
                <code>/forms/d/e/...</code>). Silakan buka form tersebut sebagai pembuat lalu salin
                tautan <strong>Editor</strong> (yang berakhiran <code>/edit</code>) dan tempelkan pada
                kolom di atas.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Jika Siswa Submit &gt; 1 Kali
                </label>
                <select
                  value={duplicateStrategy}
                  onChange={(e) => setDuplicateStrategy(e.target.value as "latest" | "highest")}
                  disabled={isFetching || isSaving}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="latest">Ambil Submit Terakhir</option>
                  <option value="highest">Ambil Nilai Tertinggi</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Skala Nilai ke Buku Nilai
                </label>
                <select
                  value={scaleTo100 ? "scale100" : "raw"}
                  onChange={(e) => handleToggleScale(e.target.value === "scale100")}
                  disabled={isFetching || isSaving}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="scale100">Konversi Otomatis Skala 0–100</option>
                  <option value="raw">Gunakan Skor Asli Google Form</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleFetchResponses}
                disabled={isFetching || isSaving || !selectedExam}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
                <span>{isFetching ? "Mengambil Jawaban..." : "Ambil Jawaban Form"}</span>
              </button>
            </div>
          </div>

          {/* Step 2: Preview & Matching Table */}
          {fetchResult && (
            <div className="space-y-3">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Total Respons Masuk
                  </div>
                  <div className="text-lg font-black text-slate-900 mt-0.5">
                    {fetchResult.totalRawResponses}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                    Cocok Data SiPinter
                  </div>
                  <div className="text-lg font-black text-emerald-800 mt-0.5">{matchedCount}</div>
                </div>
                <div
                  className={`p-3 rounded-2xl border ${
                    unmatchedCount > 0
                      ? "bg-amber-50 border-amber-200"
                      : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <div
                    className={`text-[10px] font-black uppercase tracking-wider ${
                      unmatchedCount > 0 ? "text-amber-700" : "text-slate-400"
                    }`}
                  >
                    Perlu Pilih Manual
                  </div>
                  <div
                    className={`text-lg font-black mt-0.5 ${
                      unmatchedCount > 0 ? "text-amber-800" : "text-slate-900"
                    }`}
                  >
                    {unmatchedCount}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200">
                  <div className="text-[10px] font-black uppercase tracking-wider text-indigo-700">
                    Skor Maks Form
                  </div>
                  <div className="text-lg font-black text-indigo-900 mt-0.5">
                    {fetchResult.maxPossiblePoints}{" "}
                    <span className="text-[11px] font-bold text-indigo-600">
                      ({fetchResult.examQuestionCount} soal)
                    </span>
                  </div>
                </div>
              </div>

              {fetchResult.totalRawResponses === 0 ? (
                <div className="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
                  <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-bold text-slate-800">
                    Belum Ada Siswa yang Mengirim Jawaban di Google Form Ini
                  </div>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Pastikan siswa sudah menekan tombol Kirim (Submit) pada Google Form &ldquo;
                    {fetchResult.formTitle}&rdquo;, lalu klik &ldquo;Ambil Jawaban Form&rdquo; lagi.
                  </p>
                </div>
              ) : (
                <>
                  {/* Toolbar & Class Filter */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={overwriteExisting}
                          onChange={(e) => handleToggleOverwrite(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span>Timpa nilai yang sudah ada di Buku Nilai</span>
                      </label>

                      {/* Class Filter Dropdown */}
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-500">Kelas:</span>
                        <select
                          value={selectedClassFilter}
                          onChange={(e) => setSelectedClassFilter(e.target.value)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-500 cursor-pointer"
                        >
                          <option value="SEMUA_KELAS">Semua Kelas</option>
                          {classesList.map((c, idx) => (
                            <option key={`sync-cls-${c.id || c.name || idx}-${idx}`} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="relative w-full sm:w-60">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        placeholder="Cari nama siswa..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Preview Table */}
                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="max-h-72 overflow-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-black tracking-wider sticky top-0 z-10">
                          <tr>
                            <th className="p-2.5 w-8 text-center">
                              <input
                                type="checkbox"
                                checked={
                                  filteredCandidates.some((c) => Boolean(c.matchedNisn)) &&
                                  filteredCandidates
                                    .filter((c) => Boolean(c.matchedNisn))
                                    .every((c) => c.selected)
                                }
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  const visibleKeys = new Set(filteredCandidates.map((c) => c.key));
                                  setCandidates((prev) =>
                                    prev.map((row) =>
                                      visibleKeys.has(row.key) && row.matchedNisn
                                        ? { ...row, selected: checked }
                                        : row
                                    )
                                  );
                                }}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600"
                              />
                            </th>
                            <th className="p-2.5">Data dari Google Form</th>
                            <th className="p-2.5">Siswa di SiPinter (Buku Nilai)</th>
                            <th className="p-2.5 text-center">Skor Form</th>
                            <th className="p-2.5 text-center">Nilai Masuk</th>
                            <th className="p-2.5 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {filteredCandidates.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="p-6 text-center text-slate-400 text-xs">
                                Tidak ada data respons yang cocok dengan filter kelas &ldquo;
                                {selectedClassFilter}&rdquo;.
                              </td>
                            </tr>
                          ) : (
                            filteredCandidates.map((row) => (
                              <tr
                                key={row.key}
                                className={
                                  !row.matchedNisn
                                    ? "bg-amber-50/60"
                                    : row.selected
                                    ? "bg-white hover:bg-slate-50"
                                    : "bg-slate-50/70 opacity-60"
                                }
                              >
                                <td className="p-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    disabled={!row.matchedNisn}
                                    checked={row.selected}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setCandidates((prev) =>
                                        prev.map((c) =>
                                          c.key === row.key ? { ...c, selected: checked } : c
                                        )
                                      );
                                    }}
                                    className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 disabled:opacity-40"
                                  />
                                </td>
                                <td className="p-2.5">
                                  <div className="font-bold text-slate-900">
                                    {row.responseName || "(Tanpa Nama)"}
                                  </div>
                                  <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                                    {row.responseClass && (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-700">
                                        {row.responseClass}
                                      </span>
                                    )}
                                    {row.respondentEmail && <span>{row.respondentEmail}</span>}
                                    {row.submissionCount > 1 && (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                                        {row.submissionCount}x submit
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2.5">
                                  {row.matchConfidence !== "unmatched" && row.matchConfidence !== "manual" ? (
                                    <div className="flex items-center justify-between gap-2">
                                      <div>
                                        <div className="font-bold text-emerald-800 flex items-center gap-1">
                                          <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                          <span>{row.matchedStudentName}</span>
                                        </div>
                                        <div className="text-[10px] text-slate-500">
                                          {row.matchedKelas} • NISN {row.matchedNisn}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleManualStudentMatch(row.key, "")}
                                        className="text-[10px] text-slate-400 hover:text-slate-700 underline shrink-0 cursor-pointer"
                                      >
                                        Ubah
                                      </button>
                                    </div>
                                  ) : (
                                    <select
                                      value={row.matchedNisn}
                                      onChange={(e) => handleManualStudentMatch(row.key, e.target.value)}
                                      className="w-full max-w-[230px] px-2 py-1.5 rounded-lg border border-amber-300 bg-white text-[11px] font-semibold text-slate-800"
                                    >
                                      <option value="">-- Pilih Siswa SiPinter --</option>
                                      {sortedStudents
                                        .filter((stu) => {
                                          if (selectedClassFilter === "SEMUA_KELAS") return true;
                                          return doesStudentClassMatch(stu.kelas, selectedClassFilter);
                                        })
                                        .map((stu) => (
                                          <option key={stu.nisn} value={stu.nisn}>
                                            {stu.kelas ? `[${stu.kelas}] ` : ""}
                                            {stu.name} ({stu.nisn})
                                          </option>
                                        ))}
                                    </select>
                                  )}
                                </td>
                                <td className="p-2.5 text-center font-mono text-slate-600">
                                  {row.rawScore}
                                  {row.maxPossiblePoints > 0 ? `/${row.maxPossiblePoints}` : ""}
                                </td>
                                <td className="p-2.5 text-center">
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={row.selectedScore}
                                    disabled={!row.matchedNisn}
                                    onChange={(e) => handleScoreInputChange(row.key, e.target.value)}
                                    className="w-16 h-7 text-center font-mono font-black text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600 focus:bg-white disabled:opacity-50"
                                  />
                                </td>
                                <td className="p-2.5 text-center">
                                  {!row.matchedNisn ? (
                                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                      Pilih Siswa
                                    </span>
                                  ) : row.existingGradeValue !== null ? (
                                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">
                                      Update (Lama: {row.existingGradeValue})
                                    </span>
                                  ) : (
                                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                      Nilai Baru
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {!fetchResult && (
            <div className="p-5 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 text-xs text-emerald-900 flex items-start gap-3">
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">Cara Sinkronisasi Otomatis Google Form ke Buku Nilai:</div>
                <p className="text-emerald-800/90 leading-relaxed">
                  Klik <strong>Ambil Jawaban Form</strong> untuk membaca hasil kuis Google Form Anda,
                  memeriksa kecocokan Kelas &amp; Nama Siswa SiPinter, dan meninjau skor sebelum
                  disimpan ke tabel Buku Nilai.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {selectedExam?.googleFormEditUrl && (
              <a
                href={selectedExam.googleFormEditUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Editor Form</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isFetching || isSaving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              Tutup
            </button>
            {fetchResult && fetchResult.totalRawResponses > 0 && (
              <button
                type="button"
                disabled={isSaving || selectedReadyRows.length === 0}
                onClick={handleSaveToBukuNilai}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan ke Buku Nilai...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Konfirmasi &amp; Simpan {selectedReadyRows.length} Nilai ke Buku Nilai</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
