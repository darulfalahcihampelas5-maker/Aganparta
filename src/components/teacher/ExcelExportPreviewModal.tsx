import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Search,
  X,
} from "lucide-react";

export type ExcelExportMode = "all" | "complete" | "incomplete";

export interface ExcelPreviewGradeCell {
  evalId: string;
  title: string;
  value: number | "-";
  applicable: boolean;
}

export interface ExcelPreviewStudentRow {
  nisn: string;
  displayName: string;
  kelas: string;
  kelasClean: string;
  presenceScore: number;
  nilaiRapor: number | string;
  nilaiErapor: number | string;
  isTuntas: boolean;
  gradeValues: ExcelPreviewGradeCell[];
  missingCount: number;
  totalApplicable: number;
  isComplete: boolean;
}

export interface ExcelExportPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBackToOptions: () => void;
  initialMode: ExcelExportMode;
  schoolName: string;
  subjectName: string;
  semester?: string;
  kktpScore?: number;
  selectedClassFilter: string;
  evaluations: Array<{ id: string; title: string; type: "assignment" | "exam" }>;
  allRows: ExcelPreviewStudentRow[];
  onConfirmDownload: (mode: ExcelExportMode) => Promise<void> | void;
}

export const ExcelExportPreviewModal: React.FC<ExcelExportPreviewModalProps> = ({
  isOpen,
  onClose,
  onBackToOptions,
  initialMode,
  schoolName,
  subjectName,
  semester = "Ganjil",
  kktpScore = 75,
  selectedClassFilter,
  evaluations,
  allRows,
  onConfirmDownload,
}) => {
  const [activeMode, setActiveMode] = useState<ExcelExportMode>(initialMode);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveMode(initialMode);
      setSearchQuery("");
      setIsDownloading(false);
    }
  }, [isOpen, initialMode]);

  const counts = useMemo(() => {
    const complete = allRows.filter((r) => r.isComplete).length;
    const incomplete = allRows.filter((r) => !r.isComplete).length;
    return {
      all: allRows.length,
      complete,
      incomplete,
    };
  }, [allRows]);

  const modeFilteredRows = useMemo(() => {
    if (activeMode === "complete") {
      return [...allRows]
        .filter((r) => r.isComplete)
        .sort((a, b) =>
          a.displayName.localeCompare(b.displayName, "id", { sensitivity: "base" })
        );
    }
    if (activeMode === "incomplete") {
      return [...allRows]
        .filter((r) => !r.isComplete)
        .sort((a, b) =>
          a.displayName.localeCompare(b.displayName, "id", { sensitivity: "base" })
        );
    }
    return [...allRows].sort((a, b) => {
      const classComp = a.kelas.localeCompare(b.kelas, "id", {
        numeric: true,
        sensitivity: "base",
      });
      if (classComp !== 0) return classComp;
      return a.displayName.localeCompare(b.displayName, "id", {
        sensitivity: "base",
      });
    });
  }, [allRows, activeMode]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return modeFilteredRows;
    return modeFilteredRows.filter(
      (r) =>
        r.displayName.toLowerCase().includes(q) ||
        r.nisn.toLowerCase().includes(q) ||
        r.kelas.toLowerCase().includes(q)
    );
  }, [modeFilteredRows, searchQuery]);

  if (!isOpen) return null;

  const cleanClassLabel =
    selectedClassFilter && selectedClassFilter !== "SEMUA_KELAS"
      ? selectedClassFilter.replace(/^kelas\s*/i, "").trim().toUpperCase()
      : "SEMUA KELAS";

  const isSemesterGenap = String(semester || "").toLowerCase().includes("genap");
  const maxErapor = isSemesterGenap ? 91 : 90;

  const modeTitle =
    activeMode === "complete"
      ? "Nilai Sudah Lengkap"
      : activeMode === "incomplete"
      ? "Nilai Belum Lengkap"
      : "Semua Data Nilai";

  const handleDownloadClick = async () => {
    setIsDownloading(true);
    try {
      await onConfirmDownload(activeMode);
      onClose();
    } finally {
      setIsDownloading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-6xl max-h-[92vh] rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-5 sm:px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#85cc00]/20 text-[#85cc00] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black truncate">
                Preview Ekspor Excel — {modeTitle}
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {schoolName} • Mapel {subjectName} • Kelas {cleanClassLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isDownloading}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            title="Tutup Preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Switcher + Search Toolbar */}
        <div className="px-5 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveMode("complete")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                activeMode === "complete"
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:border-emerald-400 hover:text-emerald-700"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Sudah Lengkap</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                  activeMode === "complete"
                    ? "bg-white/20 text-white"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {counts.complete}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMode("incomplete")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                activeMode === "incomplete"
                  ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:border-rose-400 hover:text-rose-700"
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Belum Lengkap</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                  activeMode === "incomplete"
                    ? "bg-white/20 text-white"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                {counts.incomplete}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMode("all")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                activeMode === "all"
                  ? "bg-slate-900 text-[#85cc00] border-slate-900 shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
              }`}
            >
              <span>Semua Data</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                  activeMode === "all"
                    ? "bg-white/15 text-[#85cc00]"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {counts.all}
              </span>
            </button>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIS, atau kelas..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {/* Spreadsheet Preview Content */}
        <div className="p-4 sm:p-6 overflow-auto flex-1 bg-slate-100/70">
          {/* Mock Excel Document Sheet */}
          <div className="bg-white rounded-2xl border border-slate-300 shadow-sm overflow-hidden">
            {/* Institutional Header matching Excel Export */}
            <div className="px-4 py-4 border-b border-slate-200 text-center space-y-0.5 bg-white">
              <div className="text-sm sm:text-base font-black tracking-wide text-slate-900 uppercase">
                {schoolName.toUpperCase()}
              </div>
              <div className="text-xs sm:text-sm font-bold text-slate-800 uppercase">
                LAPORAN PENILAIAN - {subjectName.toUpperCase()} - {cleanClassLabel} ({modeTitle.toUpperCase()})
              </div>
              <div className="text-[11px] italic text-slate-500">
                Menampilkan {visibleRows.length} dari {modeFilteredRows.length} siswa • Semester {isSemesterGenap ? "Genap" : "Ganjil"} (Maks. Erapor: {maxErapor}) • KKTP: {kktpScore} • Sel merah menandakan nilai masih kosong (-)
              </div>
            </div>

            {visibleRows.length === 0 ? (
              <div className="p-10 text-center space-y-2 bg-white">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  {activeMode === "incomplete" ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                  ) : (
                    <AlertCircle className="w-6 h-6 text-amber-500" />
                  )}
                </div>
                <div className="text-sm font-bold text-slate-800">
                  {searchQuery.trim()
                    ? `Tidak ada siswa yang cocok dengan "${searchQuery}".`
                    : activeMode === "incomplete"
                    ? "Semua siswa sudah memiliki nilai lengkap!"
                    : "Belum ada siswa dengan nilai lengkap pada filter kelas ini."}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Anda dapat berpindah ke tab kategori lain di atas untuk meninjau daftar siswa
                  sebelum mengunduh file Excel.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[54vh]">
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-200 text-slate-900">
                    <tr>
                      <th className="border border-slate-400 px-2.5 py-2.5 text-center font-bold w-10">
                        No
                      </th>
                      <th className="border border-slate-400 px-3 py-2.5 text-center font-bold whitespace-nowrap">
                        NIS
                      </th>
                      <th className="border border-slate-400 px-3 py-2.5 text-left font-bold min-w-[200px]">
                        Nama Lengkap Siswa
                      </th>
                      <th className="border border-slate-400 px-3 py-2.5 text-center font-bold whitespace-nowrap">
                        Kelas
                      </th>
                      <th className="border border-slate-400 px-3 py-2.5 text-center font-bold whitespace-nowrap">
                        Status Kelengkapan
                      </th>
                      <th className="border border-slate-400 px-2.5 py-2.5 text-center font-bold whitespace-nowrap">
                        Kehadiran
                      </th>
                      {evaluations.map((ev) => (
                        <th
                          key={ev.id}
                          className="border border-slate-400 px-2.5 py-2.5 text-center font-bold min-w-[110px] max-w-[150px]"
                        >
                          <div className="line-clamp-2 leading-tight">{ev.title}</div>
                        </th>
                      ))}
                      <th className="border border-slate-400 px-3 py-2.5 text-center font-black whitespace-nowrap bg-slate-300">
                        Nilai Rapor Murni
                      </th>
                      <th className="border border-slate-400 px-3 py-2.5 text-center font-black whitespace-nowrap bg-slate-300">
                        Nilai Erapor
                      </th>
                      <th className="border border-slate-400 px-3 py-2.5 text-center font-black whitespace-nowrap bg-slate-300">
                        Status Ketuntasan
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row, idx) => (
                      <tr
                        key={`${row.nisn}-${idx}`}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="border border-slate-300 px-2.5 py-2 text-center font-mono text-slate-700">
                          {idx + 1}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-slate-700 whitespace-nowrap">
                          {row.nisn || "-"}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-left font-bold text-slate-900 whitespace-nowrap">
                          {row.displayName}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700 whitespace-nowrap">
                          {row.kelasClean || "-"}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center whitespace-nowrap">
                          {row.isComplete ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Lengkap
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <AlertCircle className="w-3 h-3" />
                              Kurang {row.missingCount} nilai
                            </span>
                          )}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-center font-mono font-bold text-slate-900">
                          {row.presenceScore}
                        </td>
                        {row.gradeValues.map((cell) => {
                          const isEmptyDash = cell.value === "-" && cell.applicable;
                          const isNotApplicable = cell.value === "-" && !cell.applicable;
                          return (
                            <td
                              key={`${row.nisn}-${cell.evalId}`}
                              className={`border border-slate-300 px-2.5 py-2 text-center font-mono ${
                                isEmptyDash
                                  ? "bg-[#FFC7CE] text-[#9C0006] font-black"
                                  : isNotApplicable
                                  ? "bg-slate-50 text-slate-400"
                                  : "bg-white text-slate-900 font-semibold"
                              }`}
                              title={
                                isEmptyDash
                                  ? `${row.displayName} belum memiliki nilai untuk ${cell.title}`
                                  : isNotApplicable
                                  ? `Kolom ini bukan target kelas ${row.kelas}`
                                  : `${cell.title}: ${cell.value}`
                              }
                            >
                              {cell.value}
                            </td>
                          );
                        })}
                        <td
                          className={`border border-slate-300 px-3 py-2 text-center font-mono font-black text-sm ${
                            row.nilaiRapor === "-"
                              ? "bg-[#FFC7CE] text-[#9C0006]"
                              : "bg-slate-50 text-slate-900"
                          }`}
                        >
                          {row.nilaiRapor}
                        </td>
                        <td
                          className={`border border-slate-300 px-3 py-2 text-center font-mono font-black text-sm ${
                            row.nilaiErapor === "-"
                              ? "bg-[#FFC7CE] text-[#9C0006]"
                              : "bg-slate-100 text-slate-950"
                          }`}
                        >
                          {row.nilaiErapor}
                        </td>
                        <td
                          className={`border border-slate-300 px-3 py-2 text-center font-bold whitespace-nowrap ${
                            row.isTuntas
                              ? "bg-[#E6F4EA] text-[#137333]"
                              : "bg-[#FFC7CE] text-[#9C0006]"
                          }`}
                        >
                          {row.isTuntas ? "Tuntas" : "Belum Tuntas"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 sm:px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onBackToOptions();
            }}
            disabled={isDownloading}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Pilih Opsi Lain</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isDownloading}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleDownloadClick}
              disabled={isDownloading || modeFilteredRows.length === 0}
              className="px-5 py-2.5 rounded-xl bg-[#85cc00] hover:brightness-105 text-slate-950 text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {isDownloading
                  ? "Menyiapkan Excel..."
                  : `Cetak / Unduh Excel (${modeFilteredRows.length} Siswa)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
