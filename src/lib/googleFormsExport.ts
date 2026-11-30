export interface GoogleFormExportQuestion {
  type?: string;
  text?: string;
  options?: string[];
  correctIndex?: number;
  correctAnswerText?: string;
  explanation?: string;
  pembahasan?: string;
}

export interface ExportExamToGoogleFormParams {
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
    questions?: GoogleFormExportQuestion[];
  };
  accessToken: string;
  availableClasses?: string[];
  targetClasses?: string[];
  classTokens?: Record<string, string>;
  studentsByClass?: Record<string, string[]>;
  includeFeedbackInQuiz?: boolean;
  customFormTitle?: string;
  schoolName?: string;
  semester?: string;
  academicYear?: string;
  teacherName?: string;
}

export interface ExportExamToGoogleFormResult {
  formId: string;
  title: string;
  responderUri: string;
  editUrl: string;
  gateUrl?: string;
  totalQuestions: number;
  identityClasses: string[];
  classTokens: Record<string, string>;
  classStudentCounts: Record<string, number>;
}

function cleanSingleLine(val: string): string {
  return String(val || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractStudentDisplayName(stu: any): string {
  if (!stu) return "";
  return cleanSingleLine(
    stu.displayName ||
      stu.studentName ||
      stu.name ||
      stu.nama ||
      stu.namaLengkap ||
      stu.fullName ||
      ""
  );
}

function normalizeClassTokenKey(raw: string): string {
  let norm = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^(kelas|tingkat|rombel|jenjang)\s*/i, "");

  norm = norm.replace(/^fase\s*e/i, "10");
  norm = norm.replace(/^fase\s*f/i, "11");
  norm = norm.replace(/^xii/i, "12");
  norm = norm.replace(/^xi/i, "11");
  norm = norm.replace(/^x(?![a-z]*i)/i, "10");

  return norm.replace(/[\s\-_.]+/g, "");
}

export function doesStudentClassMatch(studentClass: string, targetClass: string): boolean {
  const sClean = cleanSingleLine(studentClass);
  const tClean = cleanSingleLine(targetClass);
  if (!sClean || !tClean) return false;

  const sNorm = normalizeClassTokenKey(sClean);
  const tNorm = normalizeClassTokenKey(tClean);
  if (!sNorm || !tNorm) return false;

  if (sNorm === tNorm) return true;

  // Allow generic grade label (e.g. "X" / "10" / "Fase E") to match "X-1", "10A", etc.
  if ((tNorm === "10" || tNorm === "fasee" || tNorm === "fasee10") && sNorm.startsWith("10")) return true;
  if ((tNorm === "11" || tNorm === "fasef" || tNorm === "fasef11") && sNorm.startsWith("11")) return true;
  if ((tNorm === "12" || tNorm === "fasef12") && sNorm.startsWith("12")) return true;

  return false;
}

export function buildGoogleFormTokenValidationScript(
  formId: string,
  classTokens: Record<string, string>
): string {
  const tokenMap: Record<string, string> = {};
  Object.entries(classTokens || {}).forEach(([cls, tok]) => {
    const cleanCls = cleanSingleLine(cls);
    const cleanTok = cleanSingleLine(tok).toUpperCase();
    if (cleanCls && cleanTok) {
      tokenMap[`Token Masuk Ujian — Kelas ${cleanCls}`] = cleanTok;
    }
  });
  const tokenMapJson = JSON.stringify(tokenMap, null, 2);
  const safeId = String(formId || "").replace(/[^a-zA-Z0-9_-]/g, "");

  return `function kunciTokenGoogleForm() {
  var form = FormApp.openById("${safeId}");
  var tokenMap = ${tokenMapJson};
  var items = form.getItems(FormApp.ItemType.TEXT);
  var lockedCount = 0;
  for (var i = 0; i < items.length; i++) {
    var textItem = items[i].asTextItem();
    var expected = tokenMap[textItem.getTitle()];
    if (expected) {
      var escaped = expected.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
      var rule = FormApp.createTextValidation()
        .requireTextMatchesPattern("(?i)^\\\\s*" + escaped + "\\\\s*$")
        .setHelpText("Token salah! Silakan masukkan token kelas Anda dengan benar untuk masuk ke slide soal.")
        .build();
      textItem.setValidation(rule);
      textItem.setRequired(true);
      lockedCount++;
    }
  }
  Logger.log("Berhasil mengunci " + lockedCount + " kolom token kelas.");
}`;
}

export function buildDefaultGoogleFormTitle(
  exam: ExportExamToGoogleFormParams["exam"] | null | undefined,
  meta?: {
    subjectName?: string;
    schoolName?: string;
    semester?: string;
    academicYear?: string;
  }
): string {
  const baseTitle = cleanSingleLine(exam?.title || "Ujian Pembelajaran") || "Ujian Pembelajaran";
  const subjectName = cleanSingleLine(exam?.subject || meta?.subjectName || "Informatika");
  const schoolName = cleanSingleLine(meta?.schoolName || "SMA Negeri 1 Cililin");
  const semester = cleanSingleLine(meta?.semester || "Ganjil");
  const academicYear = cleanSingleLine(meta?.academicYear || "2026/2027");

  const suffixParts = [
    subjectName ? `Mapel ${subjectName}` : "",
    schoolName,
    semester ? `Semester ${semester}` : "",
    academicYear ? `Tahun Pelajaran ${academicYear}` : "",
  ].filter(Boolean);

  return `${baseTitle} — ${suffixParts.join(" • ")}`;
}

export function resolveExamTargetClasses(
  exam: ExportExamToGoogleFormParams["exam"] | null | undefined,
  availableClasses: string[] = []
): string[] {
  const fromAvailable = (availableClasses || []).map((c) => cleanSingleLine(c)).filter(Boolean);
  if (!exam) return Array.from(new Set(fromAvailable));

  const rawTargets = Array.isArray(exam.targetClasses) ? exam.targetClasses : [];
  const expanded: string[] = [];

  for (const item of rawTargets) {
    const clean = cleanSingleLine(item);
    if (!clean) continue;
    if (clean.toUpperCase() === "SEMUA_KELAS" || clean.toLowerCase() === "semua kelas") {
      expanded.push(...fromAvailable);
    } else {
      expanded.push(clean);
    }
  }

  if (expanded.length === 0 && exam.kelasRef) {
    const ref = cleanSingleLine(exam.kelasRef);
    if (ref.toUpperCase() === "SEMUA_KELAS" || ref.toLowerCase() === "semua kelas") {
      expanded.push(...fromAvailable);
    } else {
      ref
        .split(",")
        .map((s) => cleanSingleLine(s))
        .filter(Boolean)
        .forEach((c) => expanded.push(c));
    }
  }

  if (expanded.length === 0) {
    expanded.push(...fromAvailable);
  }

  return Array.from(new Set(expanded));
}

export function generateDistinctClassTokens(classes: string[], seedToken?: string): Record<string, string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const prefixBase = cleanSingleLine(seedToken || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 3);

  const used = new Set<string>();
  const result: Record<string, string> = {};

  classes.forEach((cls) => {
    const clsCode = cleanSingleLine(cls)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(-2);

    let candidate = "";
    let attempts = 0;
    while (!candidate || used.has(candidate)) {
      let randPart = "";
      for (let i = 0; i < 4; i++) {
        randPart += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
      }
      const head = prefixBase || clsCode || "GF";
      candidate = `${head.slice(0, 2)}${clsCode ? clsCode : ""}${randPart}`.slice(0, 7);
      attempts++;
      if (attempts > 30) {
        candidate = `${randPart}${Math.floor(10 + Math.random() * 89)}`;
      }
    }
    used.add(candidate);
    result[cls] = candidate;
  });

  return result;
}

function buildUniqueChoiceOptions(
  rawOptions: string[],
  correctIndex: number
): {
  options: Array<{ value: string }>;
  correctValue: string;
} {
  const baseList =
    Array.isArray(rawOptions) && rawOptions.length > 0
      ? rawOptions
      : ["Opsi A", "Opsi B", "Opsi C", "Opsi D", "Opsi E"];

  const used = new Set<string>();
  const normalizedValues: string[] = [];

  baseList.forEach((raw, idx) => {
    const letter = String.fromCharCode(65 + idx);
    let candidate = cleanSingleLine(raw) || `Pilihan ${letter}`;
    if (used.has(candidate.toLowerCase())) {
      candidate = `${candidate} (${letter})`;
    }
    let counter = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${candidate} #${counter++}`;
    }
    used.add(candidate.toLowerCase());
    normalizedValues.push(candidate);
  });

  const safeCorrectIdx =
    typeof correctIndex === "number" && correctIndex >= 0 && correctIndex < normalizedValues.length
      ? correctIndex
      : 0;

  return {
    options: normalizedValues.map((value) => ({ value })),
    correctValue: normalizedValues[safeCorrectIdx],
  };
}

function buildUniqueStudentOptions(rawNames: string[]): Array<{ value: string }> {
  const used = new Set<string>();
  const out: Array<{ value: string }> = [];
  rawNames.forEach((name) => {
    const clean = cleanSingleLine(name);
    if (!clean) return;
    let candidate = clean;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${clean} (${n++})`;
    }
    used.add(candidate.toLowerCase());
    out.push({ value: candidate });
  });
  return out;
}

export async function exportExamToGoogleForm({
  exam,
  accessToken,
  availableClasses = [],
  targetClasses,
  classTokens = {},
  studentsByClass = {},
  includeFeedbackInQuiz = true,
  customFormTitle,
  schoolName,
  semester,
  academicYear,
  teacherName,
}: ExportExamToGoogleFormParams): Promise<ExportExamToGoogleFormResult> {
  if (!accessToken || !accessToken.trim()) {
    throw new Error("Token akses Google Forms tidak tersedia. Silakan login Google terlebih dahulu.");
  }

  const questions = Array.isArray(exam.questions) ? exam.questions : [];
  if (questions.length === 0) {
    throw new Error("Ujian ini belum memiliki butir soal untuk diekspor ke Google Form.");
  }

  const subjectName = cleanSingleLine(exam.subject || "Informatika");
  const resolvedSchool = cleanSingleLine(schoolName || "SMA Negeri 1 Cililin");
  const resolvedSemester = cleanSingleLine(semester || "Ganjil");
  const resolvedAcademicYear = cleanSingleLine(academicYear || "2026/2027");
  const resolvedTeacher = cleanSingleLine(teacherName || "");
  const formTitle =
    cleanSingleLine(customFormTitle || "") ||
    buildDefaultGoogleFormTitle(exam, {
      subjectName,
      schoolName: resolvedSchool,
      semester: resolvedSemester,
      academicYear: resolvedAcademicYear,
    });
  const baseExamTitle = cleanSingleLine(exam.title || "Ujian Pembelajaran") || "Ujian Pembelajaran";
  const durationMinutes = Math.max(1, Math.round((Number(exam.duration) || 1800) / 60));
  const kkm = Number(exam.kkm) || 75;

  const identityClasses =
    Array.isArray(targetClasses) && targetClasses.length > 0
      ? Array.from(new Set(targetClasses.map((c) => cleanSingleLine(c)).filter(Boolean)))
      : resolveExamTargetClasses(exam, availableClasses);

  // Ensure every class has a distinct non-empty token
  const generatedFallback = generateDistinctClassTokens(identityClasses, exam.token);
  const resolvedClassTokens: Record<string, string> = {};
  identityClasses.forEach((cls) => {
    const provided = cleanSingleLine(classTokens[cls] || "").toUpperCase();
    resolvedClassTokens[cls] = provided || generatedFallback[cls];
  });

  // 1. Create empty Google Form
  const createRes = await fetch("https://forms.googleapis.com/v1/forms", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      info: {
        title: formTitle,
        documentTitle: `${baseExamTitle} - ${subjectName} (${resolvedSemester} ${resolvedAcademicYear})`,
      },
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    if (createRes.status === 401 || createRes.status === 403) {
      throw new Error(
        `Izin Google Forms belum aktif atau sesi kedaluwarsa (${createRes.status}). Silakan hubungkan ulang akun Google dengan izin Google Forms.`
      );
    }
    throw new Error(`Gagal membuat Google Form baru (${createRes.status}): ${errText}`);
  }

  const createdForm = await createRes.json();
  const rawFormId = String(createdForm?.formId || "").trim();
  if (!rawFormId) {
    throw new Error("Google Forms API tidak mengembalikan formId yang valid.");
  }

  const safeFormId = encodeURIComponent(rawFormId);

  const descriptionLines = [
    `Mata Pelajaran : ${subjectName}`,
    `Sekolah : ${resolvedSchool}`,
    `Semester : ${resolvedSemester}`,
    `Tahun Pelajaran : ${resolvedAcademicYear}`,
    resolvedTeacher ? `Guru Mapel : ${resolvedTeacher}` : "",
    exam.bab ? `Bab / Materi : ${cleanSingleLine(exam.bab)}` : "",
    `Durasi Acuan : ${durationMinutes} Menit | KKM: ${kkm} | Jumlah Soal: ${questions.length}`,
    exam.description ? `\nPetunjuk: ${cleanSingleLine(exam.description)}` : "",
    "\nAlur Pengisian: (1) Pilih Kelas terlebih dahulu, (2) Pilih Nama Siswa yang terdaftar di SiPinter, (3) Masukkan Token Masuk khusus kelas Anda, lalu kerjakan soal ujian.",
  ].filter(Boolean);

  // 2. Step A: Enable Quiz, update description, and create all PageBreakItem sections so Google returns real itemIds
  const sectionCreateRequests: any[] = [
    {
      updateSettings: {
        settings: {
          quizSettings: {
            isQuiz: true,
            // Disable immediate grade release so score is not shown upon submit
            releaseGradesType: "MANUAL",
          },
        },
        updateMask: "quizSettings.isQuiz,quizSettings.releaseGradesType",
      },
    },
    {
      updateFormInfo: {
        info: {
          description: descriptionLines.join("\n"),
        },
        updateMask: "description",
      },
    },
  ];

  if (identityClasses.length > 0) {
    identityClasses.forEach((cls, idx) => {
      sectionCreateRequests.push({
        createItem: {
          item: {
            title: `Identitas & Token Masuk — Kelas ${cls}`,
            description: `Pilih nama Anda yang terdaftar di SiPinter untuk Kelas ${cls}, lalu masukkan token masuk khusus Kelas ${cls}.`,
            pageBreakItem: {},
          },
          location: { index: idx },
        },
      });
    });
    sectionCreateRequests.push({
      createItem: {
        item: {
          title: "Bagian Soal Ujian",
          description: "Jawablah seluruh pertanyaan di bawah ini dengan jujur dan teliti.",
          pageBreakItem: {},
        },
        location: { index: identityClasses.length },
      },
    });
  } else {
    sectionCreateRequests.push({
      createItem: {
        item: {
          title: "Bagian Soal Ujian",
          description: "Jawablah seluruh pertanyaan di bawah ini dengan jujur dan teliti.",
          pageBreakItem: {},
        },
        location: { index: 0 },
      },
    });
  }

  const sectionBatchRes = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}:batchUpdate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      includeFormInResponse: false,
      requests: sectionCreateRequests,
    }),
  });

  if (!sectionBatchRes.ok) {
    const errDetail = await sectionBatchRes.text();
    throw new Error(`Gagal membuat bagian (section) kelas pada Google Form (${sectionBatchRes.status}): ${errDetail}`);
  }

  const sectionBatchData = await sectionBatchRes.json();
  const replies: any[] = Array.isArray(sectionBatchData?.replies) ? sectionBatchData.replies : [];

  const classSectionIds: Record<string, string> = {};
  const classStudentCounts: Record<string, number> = {};
  let examSectionId = "";

  if (identityClasses.length > 0) {
    identityClasses.forEach((cls, idx) => {
      const itemId = replies[2 + idx]?.createItem?.itemId;
      if (itemId) {
        classSectionIds[cls] = itemId;
      }
    });
    examSectionId = replies[2 + identityClasses.length]?.createItem?.itemId || "";
  } else {
    examSectionId = replies[2]?.createItem?.itemId || "";
  }

  // 3. Step B: Insert questions with exact indices & conditional goToSectionId branching
  const itemRequests: any[] = [];
  let offset = 0;

  if (identityClasses.length > 0) {
    // Question 0 (First Page): Pilih Kelas Dulu (routes directly to that class's section)
    itemRequests.push({
      createItem: {
        item: {
          title: "Pilih Kelas Anda",
          description: "Pilih kelas terlebih dahulu untuk menampilkan daftar nama siswa SiPinter dan kolom token masuk kelas Anda.",
          questionItem: {
            question: {
              required: true,
              choiceQuestion: {
                type: "DROP_DOWN",
                options: identityClasses.map((cls) => ({
                  value: cls,
                  ...(classSectionIds[cls] ? { goToSectionId: classSectionIds[cls] } : {}),
                })),
                shuffle: false,
              },
            },
          },
        },
        location: { index: 0 },
      },
    });
    offset += 1;

    // For each class section, insert: (1) Pilih Nama Siswa (SiPinter), (2) Token Masuk Kelas, (3) Routing choice if C > 1
    identityClasses.forEach((cls, cIdx) => {
      const baseInsertIndex = cIdx + offset + 1;
      const rawStudents = Array.isArray(studentsByClass[cls]) ? studentsByClass[cls] : [];
      const studentOptions = buildUniqueStudentOptions(rawStudents);
      classStudentCounts[cls] = studentOptions.length;

      // 1) Pilih Nama Siswa yang terdaftar di SiPinter
      itemRequests.push({
        createItem: {
          item: {
            title: `Nama Lengkap Siswa (Kelas ${cls})`,
            description:
              studentOptions.length > 0
                ? `Pilih nama Anda yang sudah terdaftar di aplikasi SiPinter (${studentOptions.length} siswa).`
                : `Belum ada data siswa terdaftar di SiPinter untuk Kelas ${cls}. Silakan ketik nama lengkap Anda.`,
            questionItem: {
              question: {
                required: true,
                ...(studentOptions.length > 0
                  ? {
                      choiceQuestion: {
                        type: "DROP_DOWN",
                        options: studentOptions,
                        shuffle: false,
                      },
                    }
                  : {
                      textQuestion: {
                        paragraph: false,
                      },
                    }),
              },
            },
          },
          location: { index: baseInsertIndex },
        },
      });
      offset += 1;

      // 2) Masukkan Token Masuk khusus kelas ini
      const clsToken = resolvedClassTokens[cls];
      const tokenVariants = Array.from(new Set([clsToken, clsToken.toUpperCase(), clsToken.toLowerCase()].filter(Boolean)));
      itemRequests.push({
        createItem: {
          item: {
            title: `Token Masuk Ujian — Kelas ${cls}`,
            description: `Masukkan token masuk khusus untuk Kelas ${cls} yang dibagikan guru (berbeda tiap kelas).`,
            questionItem: {
              question: {
                required: true,
                grading: {
                  pointValue: 0,
                  correctAnswers: {
                    answers: tokenVariants.map((value) => ({ value })),
                  },
                },
                textQuestion: {
                  paragraph: false,
                },
              },
            },
          },
          location: { index: baseInsertIndex + 1 },
        },
      });
      offset += 1;

      // 3) Routing choice when there are 2+ classes so Google Forms jumps straight to ExamSection instead of the next class
      if (identityClasses.length > 1 && examSectionId) {
        itemRequests.push({
          createItem: {
            item: {
              title: `Konfirmasi Masuk Ujian (Kelas ${cls})`,
              description: "Pilih konfirmasi di bawah ini lalu klik Berikutnya untuk langsung membuka soal ujian.",
              questionItem: {
                question: {
                  required: true,
                  choiceQuestion: {
                    type: "RADIO",
                    options: [
                      {
                        value: `Saya siswa Kelas ${cls}, lanjut ke Soal Ujian`,
                        goToSectionId: examSectionId,
                      },
                    ],
                    shuffle: false,
                  },
                },
              },
            },
            location: { index: baseInsertIndex + 2 },
          },
        });
        offset += 1;
      }
    });
  } else {
    // Fallback if no class list exists at all
    const fallbackToken = cleanSingleLine(exam.token || "UJIAN1").toUpperCase();
    itemRequests.push({
      createItem: {
        item: {
          title: "Kelas",
          questionItem: {
            question: {
              required: true,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 0 },
      },
    });
    itemRequests.push({
      createItem: {
        item: {
          title: "Nama Lengkap Siswa",
          questionItem: {
            question: {
              required: true,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 1 },
      },
    });
    itemRequests.push({
      createItem: {
        item: {
          title: "Token Masuk Ujian",
          questionItem: {
            question: {
              required: true,
              grading: {
                pointValue: 0,
                correctAnswers: {
                  answers: Array.from(new Set([fallbackToken, fallbackToken.toLowerCase()])).map((value) => ({ value })),
                },
              },
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 2 },
      },
    });
    offset += 3;
  }

  // Insert exam questions right after ExamSection
  const sectionCount = identityClasses.length > 0 ? identityClasses.length + 1 : 1;
  const examStartInsertIndex = sectionCount + offset;
  const pointsPerQuestion = Math.max(1, Math.round(100 / questions.length));

  questions.forEach((q, qIdx) => {
    const itemLocationIndex = examStartInsertIndex + qIdx;
    const qType = q.type || (Array.isArray(q.options) && q.options.length > 0 ? "multiple_choice" : "essay");
    const qTitle = `${qIdx + 1}. ${cleanSingleLine(q.text || `Pertanyaan Nomor ${qIdx + 1}`)}`;
    const rawExplanation = cleanSingleLine(q.explanation || q.pembahasan || "");

    if (qType === "multiple_choice") {
      const { options, correctValue } = buildUniqueChoiceOptions(
        q.options || [],
        typeof q.correctIndex === "number" ? q.correctIndex : 0
      );

      const grading: any = {
        pointValue: pointsPerQuestion,
        correctAnswers: {
          answers: [{ value: correctValue }],
        },
      };

      if (includeFeedbackInQuiz && rawExplanation) {
        grading.whenRight = { text: `Tepat! ${rawExplanation}` };
        grading.whenWrong = { text: `Jawaban benar: ${correctValue}. Pembahasan: ${rawExplanation}` };
      }

      itemRequests.push({
        createItem: {
          item: {
            title: qTitle,
            questionItem: {
              question: {
                required: true,
                grading,
                choiceQuestion: {
                  type: "RADIO",
                  options,
                  shuffle: false,
                },
              },
            },
          },
          location: { index: itemLocationIndex },
        },
      });
    } else if (qType === "short_answer") {
      const answerVariants = String(q.correctAnswerText || "")
        .split("|")
        .map((v) => cleanSingleLine(v))
        .filter(Boolean)
        .slice(0, 10);

      const grading: any = {
        pointValue: pointsPerQuestion,
        ...(answerVariants.length > 0
          ? { correctAnswers: { answers: answerVariants.map((value) => ({ value })) } }
          : {}),
        ...(includeFeedbackInQuiz && rawExplanation
          ? { generalFeedback: { text: rawExplanation } }
          : {}),
      };

      itemRequests.push({
        createItem: {
          item: {
            title: qTitle,
            questionItem: {
              question: {
                required: true,
                grading,
                textQuestion: {
                  paragraph: false,
                },
              },
            },
          },
          location: { index: itemLocationIndex },
        },
      });
    } else {
      const rubricHint = cleanSingleLine(q.correctAnswerText || "");
      const feedbackCombined = [rawExplanation, rubricHint ? `Acuan jawaban: ${rubricHint}` : ""]
        .filter(Boolean)
        .join(" | ");

      const grading: any = {
        pointValue: pointsPerQuestion,
        ...(includeFeedbackInQuiz && feedbackCombined
          ? { generalFeedback: { text: feedbackCombined } }
          : {}),
      };

      itemRequests.push({
        createItem: {
          item: {
            title: qTitle,
            questionItem: {
              question: {
                required: true,
                grading,
                textQuestion: {
                  paragraph: true,
                },
              },
            },
          },
          location: { index: itemLocationIndex },
        },
      });
    }
  });

  const batchRes = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}:batchUpdate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      includeFormInResponse: true,
      requests: itemRequests,
    }),
  });

  if (!batchRes.ok) {
    const errDetail = await batchRes.text();
    throw new Error(`Form berhasil dibuat, namun gagal mengisi alur kelas/siswa/token/soal (${batchRes.status}): ${errDetail}`);
  }

  const batchData = await batchRes.json();
  const responderUri =
    batchData?.form?.responderUri ||
    createdForm?.responderUri ||
    `https://docs.google.com/forms/d/${safeFormId}/viewform`;
  const editUrl = `https://docs.google.com/forms/d/${safeFormId}/edit`;

  return {
    formId: rawFormId,
    title: formTitle,
    responderUri,
    editUrl,
    totalQuestions: questions.length,
    identityClasses,
    classTokens: resolvedClassTokens,
    classStudentCounts,
  };
}
