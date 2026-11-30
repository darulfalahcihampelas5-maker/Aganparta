import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { doc, collection } from "firebase/firestore";
import {
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  School,
  ShieldCheck,
  User,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import { db } from "../lib/firebase";
import { dbGetDoc, dbGetDocs } from "../lib/supabaseSync";
import { getPersistentCache, setLocalCache } from "../lib/firestoreUtils";
import {
  doesStudentClassMatch,
  extractStudentDisplayName,
  resolveExamTargetClasses,
} from "../lib/googleFormsExport";

interface GateStudent {
  id: string;
  nisn?: string;
  displayName: string;
  kelas: string;
  accessCode?: string;
}

export default function GoogleFormGatePage() {
  const { examId } = useParams<{ examId: string }>();

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [exam, setExam] = useState<any | null>(null);
  const [classesList, setClassesList] = useState<string[]>([]);
  const [students, setStudents] = useState<GateStudent[]>([]);

  const [selectedClass, setSelectedClass] = useState("");
  const [selectedStudentName, setSelectedStudentName] = useState("");
  const [inputToken, setInputToken] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [isVerified, setIsVerified] = useState(false);

  const loadGateData = async (forceRefresh = false) => {
    if (!examId) {
      setLoadError("ID ujian tidak ditemukan pada tautan.");
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError("");
    try {
      const examSnap = await dbGetDoc(doc(db, "exams", examId));
      if (!examSnap.exists()) {
        setLoadError("Ujian tidak ditemukan atau sudah dihapus oleh guru.");
        setIsLoading(false);
        return;
      }

      const examData = { id: examSnap.id, ...examSnap.data() } as any;
      setExam(examData);

      // Load classes (cache-first 12h)
      let clsNames: string[] = [];
      const cachedClasses = !forceRefresh
        ? await getPersistentCache<any[]>("firas_cache_classes", 12 * 60 * 60 * 1000)
        : null;
      if (Array.isArray(cachedClasses) && cachedClasses.length > 0) {
        clsNames = cachedClasses.map((c: any) => String(c?.name || c?.id || c || "").trim()).filter(Boolean);
      } else {
        try {
          const clsSnap = await dbGetDocs(collection(db, "classes"));
          const rawCls = clsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setLocalCache("firas_cache_classes", rawCls);
          clsNames = rawCls.map((c: any) => String(c?.name || c?.id || "").trim()).filter(Boolean);
        } catch (err) {
          console.warn("Gagal memuat daftar kelas:", err);
        }
      }

      // Load students (cache-first 12h)
      let loadedStudents: GateStudent[] = [];
      const cachedStudents = !forceRefresh
        ? await getPersistentCache<any[]>("firas_cache_students", 12 * 60 * 60 * 1000)
        : null;

      if (Array.isArray(cachedStudents) && cachedStudents.length > 0) {
        loadedStudents = cachedStudents
          .map((s: any) => ({
            id: String(s.id || s.nisn || ""),
            nisn: String(s.nisn || s.id || "").trim(),
            displayName: extractStudentDisplayName(s),
            kelas: String(s.kelas || "").trim(),
            accessCode: String(s.accessCode || "").trim(),
          }))
          .filter((s) => s.displayName && s.kelas);
      } else {
        try {
          const stuSnap = await dbGetDocs(collection(db, "studentsByNisn"));
          const rawStuds = stuSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          loadedStudents = rawStuds
            .map((s: any) => ({
              id: String(s.id || s.nisn || ""),
              nisn: String(s.nisn || s.id || "").trim(),
              displayName: extractStudentDisplayName(s),
              kelas: String(s.kelas || "").trim(),
              accessCode: String(s.accessCode || "").trim(),
            }))
            .filter((s) => s.displayName && s.kelas);
          if (rawStuds.length > 0) {
            setLocalCache("firas_cache_students", rawStuds);
          }
        } catch (err) {
          console.warn("Gagal memuat daftar siswa:", err);
        }
      }

      const mergedClassNames = Array.from(
        new Set([...clsNames, ...loadedStudents.map((s) => s.kelas)].filter(Boolean))
      );

      setClassesList(mergedClassNames);
      setStudents(loadedStudents);
    } catch (err: any) {
      setLoadError(err?.message || "Gagal memuat data ujian. Silakan muat ulang halaman.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadGateData(false);
  }, [examId]);

  const targetClasses = useMemo(() => {
    if (!exam) return [];
    const fromTokens =
      exam.googleFormClassTokens && typeof exam.googleFormClassTokens === "object"
        ? Object.keys(exam.googleFormClassTokens).filter(Boolean)
        : [];
    if (fromTokens.length > 0) return fromTokens;
    return resolveExamTargetClasses(exam, classesList);
  }, [exam, classesList]);

  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    const uniqueNames = new Set<string>();
    return students
      .filter((s) => doesStudentClassMatch(s.kelas, selectedClass))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "id"))
      .filter((s) => {
        const key = s.displayName.toLowerCase();
        if (uniqueNames.has(key)) return false;
        uniqueNames.add(key);
        return true;
      });
  }, [students, selectedClass]);

  const expectedClassToken = useMemo(() => {
    if (!exam || !selectedClass) return "";
    const map = exam.googleFormClassTokens || {};
    return String(map[selectedClass] || exam.token || "").trim().toUpperCase();
  }, [exam, selectedClass]);

  const handleClassChange = (cls: string) => {
    setSelectedClass(cls);
    setSelectedStudentName("");
    setInputToken("");
    setVerifyError("");
    setIsVerified(false);
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError("");

    if (!selectedClass) {
      setVerifyError("Silakan pilih Kelas Anda terlebih dahulu.");
      return;
    }
    if (!selectedStudentName.trim()) {
      setVerifyError("Silakan pilih atau isi Nama Lengkap Anda terlebih dahulu.");
      return;
    }
    const cleanInput = inputToken.trim().toUpperCase();
    if (!cleanInput) {
      setVerifyError("Token masuk wajib diisi sebelum membuka soal ujian.");
      return;
    }
    if (!expectedClassToken) {
      setVerifyError("Token untuk kelas ini belum dikonfigurasi oleh guru.");
      return;
    }
    if (cleanInput !== expectedClassToken) {
      setIsVerified(false);
      setVerifyError(
        `Token tidak sesuai untuk Kelas ${selectedClass}. Anda belum diizinkan masuk ke slide soal Google Form.`
      );
      return;
    }

    setIsVerified(true);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-8 max-w-md w-full text-center space-y-3">
          <RefreshCw className="w-8 h-8 text-violet-600 animate-spin mx-auto" />
          <div className="text-sm font-bold text-slate-800">Memuat Gerbang Token Ujian...</div>
          <p className="text-xs text-slate-500">Menyiapkan daftar kelas dan nama siswa SiPinter.</p>
        </div>
      </div>
    );
  }

  if (loadError || !exam) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-rose-200 shadow-xl p-8 max-w-md w-full text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <div className="text-base font-bold text-slate-900">Tautan Ujian Tidak Tersedia</div>
          <p className="text-xs text-slate-600">{loadError || "Data ujian tidak ditemukan."}</p>
          <Link
            to="/"
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Kembali ke Halaman Utama
          </Link>
        </div>
      </div>
    );
  }

  const schoolLabel = exam.googleFormMeta?.schoolName || "SMA Negeri 1 Cililin";
  const semesterLabel = exam.googleFormMeta?.semester || "Ganjil";
  const yearLabel = exam.googleFormMeta?.academicYear || "2026/2027";
  const subjectLabel = exam.subject || "Informatika";
  const formUrl = String(exam.googleFormUrl || "").trim();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-violet-50/40 to-slate-100 py-8 px-4 flex items-center justify-center">
      <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-violet-700 via-purple-700 to-indigo-700 p-6 text-white space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg bg-white/15">
              <ShieldCheck className="w-3.5 h-3.5" />
              Gerbang Token Google Form
            </span>
            <button
              type="button"
              onClick={() => void loadGateData(true)}
              title="Muat ulang daftar siswa terbaru"
              className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
          <h1 className="text-lg font-extrabold leading-snug">
            {exam.googleFormMeta?.customFormTitle || exam.title || "Ujian Pembelajaran"}
          </h1>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-violet-100 font-medium">
            <span>Mapel: {subjectLabel}</span>
            <span>•</span>
            <span>{schoolLabel}</span>
            <span>•</span>
            <span>
              Semester {semesterLabel} ({yearLabel})
            </span>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {!formUrl ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
              Link Google Form belum tersedia untuk ujian ini. Silakan hubungi guru pengampu.
            </div>
          ) : !isVerified ? (
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                Pilih <strong>Kelas</strong>, pilih <strong>Nama Lengkap</strong> Anda, lalu masukkan{" "}
                <strong>Token Masuk</strong> kelas untuk membuka soal ujian Google Form.
              </div>

              {verifyError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{verifyError}</span>
                </div>
              )}

              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 mb-1.5">
                  <School className="w-3.5 h-3.5 text-violet-600" />
                  <span>1. Pilih Kelas Anda</span>
                </label>
                <select
                  value={selectedClass}
                  onChange={(e) => handleClassChange(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 outline-none focus:border-violet-600 focus:ring-2 focus:ring-violet-100 cursor-pointer"
                >
                  <option value="">-- Pilih Kelas --</option>
                  {targetClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 mb-1.5">
                  <User className="w-3.5 h-3.5 text-violet-600" />
                  <span>2. Pilih Nama Siswa (Terdaftar di SiPinter)</span>
                </label>
                {!selectedClass ? (
                  <div className="px-3.5 py-2.5 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-400">
                    Pilih kelas terlebih dahulu untuk menampilkan daftar nama siswa.
                  </div>
                ) : classStudents.length > 0 ? (
                  <select
                    value={selectedStudentName}
                    onChange={(e) => {
                      setSelectedStudentName(e.target.value);
                      setVerifyError("");
                    }}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 outline-none focus:border-violet-600 focus:ring-2 focus:ring-violet-100 cursor-pointer"
                  >
                    <option value="">-- Pilih Nama Anda ({classStudents.length} siswa) --</option>
                    {classStudents.map((stu) => (
                      <option key={`${stu.id}-${stu.displayName}`} value={stu.displayName}>
                        {stu.displayName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={selectedStudentName}
                      onChange={(e) => setSelectedStudentName(e.target.value)}
                      placeholder={`Ketik nama lengkap Anda (Kelas ${selectedClass})`}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 outline-none focus:border-violet-600"
                    />
                    <p className="text-[11px] text-amber-700">
                      Belum ada daftar siswa SiPinter untuk Kelas {selectedClass}. Silakan ketik nama lengkap Anda.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 mb-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-violet-600" />
                  <span>3. Masukkan Token Masuk {selectedClass ? `(Kelas ${selectedClass})` : ""}</span>
                </label>
                <input
                  type="text"
                  value={inputToken}
                  onChange={(e) => {
                    setInputToken(e.target.value.toUpperCase());
                    setVerifyError("");
                  }}
                  placeholder="Contoh: X1AB23"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-violet-300 bg-violet-50/40 focus:bg-white text-sm font-mono font-black tracking-widest text-slate-900 uppercase outline-none focus:border-violet-600 focus:ring-2 focus:ring-violet-100"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-black flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>Verifikasi Token &amp; Buka Soal</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-950 space-y-1">
                  <div className="font-bold text-sm">Token Terverifikasi! Silakan Masuk ke Soal.</div>
                  <p>
                    Nama: <strong>{selectedStudentName}</strong> • Kelas: <strong>{selectedClass}</strong>
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <div>
                  Token Kelas Anda: <span className="font-mono font-black text-slate-900">{expectedClassToken}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Di Google Form nanti, pilih kelas <strong>{selectedClass}</strong>, pilih nama{" "}
                  <strong>{selectedStudentName}</strong>, lalu masukkan token di atas.
                </div>
              </div>

              <a
                href={formUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black flex items-center justify-center gap-2 shadow-lg transition-colors"
              >
                <ClipboardList className="w-4 h-4" />
                <span>Masuk ke Slide Soal Google Form</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setIsVerified(false);
                  setInputToken("");
                }}
                className="w-full py-2 text-xs font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                Ganti Nama / Kelas Lain
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
