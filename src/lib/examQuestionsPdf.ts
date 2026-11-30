import { getDriveImageUrl } from "./driveUtils";

export interface ExamQuestionPdfInput {
  type?: string;
  text?: string;
  options?: string[];
  correctIndex?: number;
  correctAnswerText?: string;
  explanation?: string;
  pembahasan?: string;
  indikator?: string;
  lingkupMateri?: string;
  levelKognitif?: string;
  imageUrl?: string;
}

export interface GenerateExamQuestionsPdfParams {
  exam: {
    id?: string;
    title?: string;
    subject?: string;
    bab?: string;
    tema?: string;
    materi?: string;
    kelasRef?: string;
    targetClasses?: string[];
    duration?: number;
    kkm?: number;
    token?: string;
    description?: string;
    questions?: ExamQuestionPdfInput[];
  };
  userSettings?: {
    subjectName?: string;
    academicYear?: string;
    semester?: string;
    principalName?: string;
    principalNip?: string;
    teacherName?: string;
    teacherNip?: string;
  };
}

async function addKopSuratHeader(doc: any, pageWidth: number, margin = 40): Promise<number> {
  try {
    const { KOP_SURAT_BASE64 } = await import("../kopSuratBase64");
    const targetWidth = pageWidth - margin * 2;
    const targetHeight = targetWidth * (341 / 1450);
    doc.addImage(KOP_SURAT_BASE64, "PNG", margin, 20, targetWidth, targetHeight);
    return 20 + targetHeight + 14;
  } catch (e) {
    console.warn("Kop Surat fallback triggered:", e);
    doc.setFont("Helvetica", "bold");
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11);
    doc.text("PEMERINTAH DAERAH PROVINSI JAWA BARAT", pageWidth / 2, 42, { align: "center" });
    doc.setFontSize(12);
    doc.text("DINAS PENDIDIKAN", pageWidth / 2, 56, { align: "center" });
    doc.setFontSize(10);
    doc.text("CABANG DINAS PENDIDIKAN WILAYAH VI", pageWidth / 2, 69, { align: "center" });
    doc.setFontSize(15);
    doc.text("SMA NEGERI 1 CILILIN", pageWidth / 2, 86, { align: "center" });

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text("Jl. Raya Cililin No. 39, Kec. Cililin, Kabupaten Bandung Barat 40562", pageWidth / 2, 98, { align: "center" });
    doc.setFont("Helvetica", "italic");
    doc.text("Website: https://www.sman1cililin.sch.id | Email: sman1cln@yahoo.co.id", pageWidth / 2, 109, { align: "center" });

    doc.setLineWidth(2.0);
    doc.setDrawColor(0, 0, 0);
    doc.line(margin, 122, pageWidth - margin, 122);
    doc.setLineWidth(0.5);
    doc.line(margin, 126, pageWidth - margin, 126);
    return 146;
  }
}

function getQuestionTypeLabel(q: ExamQuestionPdfInput): string {
  const qType = q.type || (Array.isArray(q.options) && q.options.length > 0 ? "multiple_choice" : "essay");
  if (qType === "short_answer") return "Isian Singkat";
  if (qType === "essay") return "Esai / Uraian";
  return "Pilihan Ganda";
}

function sanitizePdfText(raw: string): string {
  return String(raw || "")
    .replace(/\r\n/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "-")
    .trim();
}

function buildFallbackExplanation(q: ExamQuestionPdfInput, correctAnswerLabel: string): string {
  const explicit = sanitizePdfText(q.explanation || q.pembahasan || "");
  if (explicit) return explicit;

  const indicator = sanitizePdfText(q.indikator || "");
  const scope = sanitizePdfText(q.lingkupMateri || "");
  if (correctAnswerLabel) {
    if (indicator) {
      return `Jawaban yang benar adalah ${correctAnswerLabel}. Pembahasan ini mengukur capaian kompetensi: ${indicator}`;
    }
    if (scope) {
      return `Jawaban yang tepat adalah ${correctAnswerLabel} karena paling sesuai dengan konsep pada materi ${scope}.`;
    }
    return `Jawaban yang benar adalah ${correctAnswerLabel} sesuai dengan konsep materi yang diujikan pada butir soal ini.`;
  }
  return indicator || "Penjelasan mengacu pada rubrik penilaian dan materi pokok terkait.";
}

async function resolveImageDataUrl(rawUrl?: string): Promise<{ dataUrl: string; format: "PNG" | "JPEG"; width: number; height: number } | null> {
  if (!rawUrl || !rawUrl.trim()) return null;
  const url = rawUrl.trim();
  const resolved = url.startsWith("data:image/") ? url : getDriveImageUrl(url);

  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Image load timeout")), 4500);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Image failed to load"));
      };
      img.src = resolved;
    });

    const w = loaded.naturalWidth || loaded.width;
    const h = loaded.naturalHeight || loaded.height;
    if (!w || !h) return null;

    if (resolved.startsWith("data:image/png")) {
      return { dataUrl: resolved, format: "PNG", width: w, height: h };
    }
    if (resolved.startsWith("data:image/jpeg") || resolved.startsWith("data:image/jpg")) {
      return { dataUrl: resolved, format: "JPEG", width: w, height: h };
    }

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(loaded, 0, 0);
    return {
      dataUrl: canvas.toDataURL("image/jpeg", 0.85),
      format: "JPEG",
      width: w,
      height: h,
    };
  } catch {
    return null;
  }
}

export async function generateExamQuestionsPdf({
  exam,
  userSettings,
}: GenerateExamQuestionsPdfParams): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const { default: autoTable } = (await import("jspdf-autotable")) as any;

  // F4 portrait in points
  const doc = new jsPDF("p", "pt", [609.45, 935.43]);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 48;

  let currentY = await addKopSuratHeader(doc, pageWidth, margin);

  const subjectName = exam.subject || userSettings?.subjectName || "Informatika";
  const academicYear = userSettings?.academicYear || "2026/2027";
  const semester = userSettings?.semester || "Ganjil";
  const teacherName = userSettings?.teacherName || "Agan Parta, S.Kom.";
  const teacherNip = userSettings?.teacherNip || "-";
  const principalName = userSettings?.principalName || "Dr. H. Contoh Kepala, M.Pd.";
  const principalNip = userSettings?.principalNip || "-";

  const questions = Array.isArray(exam.questions) ? exam.questions : [];
  const rawExamTitle = sanitizePdfText(exam.title || "Evaluasi Pembelajaran");
  const examTema = sanitizePdfText(exam.tema || "Penilaian / Ujian");
  const examBab = sanitizePdfText(exam.bab || exam.materi || "-");
  const kelasLabel =
    exam.kelasRef === "SEMUA_KELAS"
      ? "Semua Kelas X"
      : sanitizePdfText(exam.kelasRef || (Array.isArray(exam.targetClasses) ? exam.targetClasses.join(", ") : "Kelas X"));
  const durationMinutes = Math.max(1, Math.round((Number(exam.duration) || 1800) / 60));
  const kkm = Number(exam.kkm) || 75;
  const todayFormatted = new Date().toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // Title Block
  doc.setFont("Helvetica", "bold");
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.text("NASKAH SOAL, KUNCI JAWABAN & PEMBAHASAN", pageWidth / 2, currentY + 4, { align: "center" });

  doc.setFontSize(10.5);
  doc.setTextColor(51, 65, 85);
  const wrappedTitle = doc.splitTextToSize(rawExamTitle.toUpperCase(), contentWidth);
  doc.text(wrappedTitle, pageWidth / 2, currentY + 19, { align: "center" });
  currentY += 22 + wrappedTitle.length * 12;

  const identityBody: string[][] = [
    ["Satuan Pendidikan", ": SMA Negeri 1 Cililin", "Tahun Ajaran / Smt", `: ${academicYear} (${semester})`],
    ["Mata Pelajaran", `: ${subjectName}`, "Jenis / Token", `: ${examTema}${exam.token ? ` (${exam.token})` : ""}`],
    ["Bab / Materi", `: ${examBab}`, "Jumlah / Durasi", `: ${questions.length} Soal / ${durationMinutes} Menit`],
    ["Kelas Sasaran", `: ${kelasLabel}`, "KKM / Tanggal", `: ${kkm} / ${todayFormatted}`],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin },
    theme: "plain",
    styles: {
      font: "Helvetica",
      fontSize: 8.5,
      cellPadding: { top: 2.5, bottom: 2.5, left: 4, right: 4 },
      textColor: [30, 41, 59],
    },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 98 },
      1: { cellWidth: 162 },
      2: { fontStyle: "bold", cellWidth: 102 },
      3: { cellWidth: "auto" },
    },
    body: identityBody,
  });

  currentY = (doc as any).lastAutoTable.finalY + 8;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1);
  doc.line(margin, currentY, pageWidth - margin, currentY);
  currentY += 14;

  const ensurePageSpace = (neededHeight: number) => {
    if (currentY + neededHeight > bottomLimit) {
      doc.addPage();
      currentY = 44;
    }
  };

  if (questions.length === 0) {
    doc.setFont("Helvetica", "italic");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text("Belum ada butir soal pada ujian ini.", margin, currentY + 16);
    currentY += 40;
  } else {
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const qType = q.type || (Array.isArray(q.options) && q.options.length > 0 ? "multiple_choice" : "essay");
      const qTypeLabel = getQuestionTypeLabel(q);
      const qText = sanitizePdfText(q.text || `Soal Nomor ${i + 1}`);
      const options = qType === "multiple_choice" && Array.isArray(q.options) ? q.options.map((o) => sanitizePdfText(o)) : [];
      const correctIdx = typeof q.correctIndex === "number" ? q.correctIndex : 0;
      const correctLetter = String.fromCharCode(65 + Math.max(0, correctIdx));

      const correctAnswerDisplay =
        qType === "multiple_choice"
          ? options[correctIdx]
            ? `${correctLetter}. ${options[correctIdx]}`
            : `Pilihan ${correctLetter}`
          : sanitizePdfText(q.correctAnswerText || "")
              .split("|")
              .map((s) => s.trim())
              .filter(Boolean)
              .join(" / ") || "(Belum diisi)";

      const explanationText = buildFallbackExplanation(q, correctAnswerDisplay);
      const embeddedImg = q.imageUrl ? await resolveImageDataUrl(q.imageUrl) : null;

      // Measure wrapped lines so we can avoid splitting a short question across page break
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(9.5);
      const questionLines = doc.splitTextToSize(qText, contentWidth - 20);

      const optionLineSets = options.map((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        const prefix = optIdx === correctIdx ? `${letter}. ${opt}  [KUNCI]` : `${letter}. ${opt}`;
        return {
          optIdx,
          isCorrect: optIdx === correctIdx,
          lines: doc.splitTextToSize(prefix, contentWidth - 36),
        };
      });

      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8.8);
      const answerLines = doc.splitTextToSize(`Jawaban Benar: ${correctAnswerDisplay}`, contentWidth - 28);

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(8.6);
      const explanationLines = doc.splitTextToSize(`Penjelasan: ${explanationText}`, contentWidth - 28);

      const imgBlockHeight = embeddedImg
        ? Math.min(130, Math.max(55, (Math.min(220, contentWidth - 30) * embeddedImg.height) / embeddedImg.width)) + 10
        : 0;

      const estimatedBlockHeight =
        22 +
        questionLines.length * 12.5 +
        imgBlockHeight +
        optionLineSets.reduce((acc, item) => acc + item.lines.length * 11.5 + 3, 0) +
        (answerLines.length * 11.5 + 14) +
        (explanationLines.length * 11.5 + 14) +
        18;

      if (estimatedBlockHeight < bottomLimit - 60) {
        ensurePageSpace(estimatedBlockHeight);
      } else {
        ensurePageSpace(75);
      }

      // Question Number Pill + Metadata
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(margin, currentY, 64, 16, 4, 4, "F");
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(255, 255, 255);
      doc.text(`SOAL NO. ${i + 1}`, margin + 32, currentY + 11, { align: "center" });

      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      const metaTags = [qTypeLabel, q.levelKognitif ? sanitizePdfText(q.levelKognitif) : ""].filter(Boolean).join("  •  ");
      doc.text(metaTags, margin + 74, currentY + 11);
      currentY += 23;

      // Question Text
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      for (const line of questionLines) {
        ensurePageSpace(14);
        doc.text(line, margin + 6, currentY);
        currentY += 12.5;
      }
      currentY += 4;

      // Optional Image
      if (embeddedImg) {
        const maxImgW = Math.min(240, contentWidth - 30);
        let drawW = maxImgW;
        let drawH = (drawW * embeddedImg.height) / embeddedImg.width;
        if (drawH > 130) {
          drawH = 130;
          drawW = (drawH * embeddedImg.width) / embeddedImg.height;
        }
        ensurePageSpace(drawH + 10);
        try {
          doc.addImage(embeddedImg.dataUrl, embeddedImg.format, margin + 10, currentY, drawW, drawH);
          currentY += drawH + 8;
        } catch {
          // Skip invalid embedded image gracefully
        }
      }

      // Multiple Choice Options
      if (optionLineSets.length > 0) {
        for (const optSet of optionLineSets) {
          ensurePageSpace(optSet.lines.length * 11.5 + 4);
          doc.setFont("Helvetica", optSet.isCorrect ? "bold" : "normal");
          doc.setFontSize(9);
          doc.setTextColor(optSet.isCorrect ? 5 : 30, optSet.isCorrect ? 122 : 41, optSet.isCorrect ? 85 : 59);
          for (const line of optSet.lines) {
            doc.text(line, margin + 16, currentY);
            currentY += 11.5;
          }
          currentY += 2;
        }
        currentY += 3;
      }

      // Jawaban Benar Box
      const ansBoxHeight = answerLines.length * 11.5 + 12;
      ensurePageSpace(ansBoxHeight + 6);
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(16, 185, 129);
      doc.setLineWidth(0.7);
      doc.roundedRect(margin + 6, currentY, contentWidth - 12, ansBoxHeight, 4, 4, "FD");

      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8.8);
      doc.setTextColor(6, 95, 70);
      let boxTextY = currentY + 13;
      for (const line of answerLines) {
        doc.text(line, margin + 14, boxTextY);
        boxTextY += 11.5;
      }
      currentY += ansBoxHeight + 5;

      // Penjelasan / Pembahasan Box
      const expBoxHeight = explanationLines.length * 11.5 + 12;
      ensurePageSpace(expBoxHeight + 12);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.6);
      doc.roundedRect(margin + 6, currentY, contentWidth - 12, expBoxHeight, 4, 4, "FD");
      doc.setFillColor(59, 130, 246);
      doc.rect(margin + 6, currentY, 3.5, expBoxHeight, "F");

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(8.6);
      doc.setTextColor(30, 41, 59);
      let expY = currentY + 13;
      for (const line of explanationLines) {
        doc.text(line, margin + 16, expY);
        expY += 11.5;
      }
      currentY += expBoxHeight + 12;

      // Divider between questions
      if (i < questions.length - 1) {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.5);
        doc.line(margin, currentY - 4, pageWidth - margin, currentY - 4);
        currentY += 6;
      }
    }
  }

  // Signature Section on last page
  let sigY = currentY + 18;
  if (sigY + 105 > pageHeight - 36) {
    doc.addPage();
    sigY = 56;
  }

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);

  doc.text("Mengetahui,", margin, sigY);
  doc.text("Kepala SMA Negeri 1 Cililin", margin, sigY + 13);

  doc.text(`Cililin, ${todayFormatted}`, 375, sigY);
  doc.text(`Guru Mata Pelajaran ${subjectName},`, 375, sigY + 13);

  doc.setFont("Helvetica", "bold");
  doc.text(principalName, margin, sigY + 68);
  doc.text(teacherName, 375, sigY + 68);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(`NIP. ${principalNip}`, margin, sigY + 81);
  doc.text(`NIP. ${teacherNip}`, 375, sigY + 81);

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SMA Negeri 1 Cililin • Naskah Soal, Kunci Jawaban & Pembahasan (${subjectName})`,
      margin,
      pageHeight - 20
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, pageHeight - 20, { align: "right" });
  }

  const safeFilename = rawExamTitle
    .replace(/[^a-zA-Z0-9\s_-]/g, "")
    .trim()
    .replace(/\s+/g, "_");
  doc.save(`Soal_Jawaban_Pembahasan_${safeFilename || "Ujian"}.pdf`);
}
