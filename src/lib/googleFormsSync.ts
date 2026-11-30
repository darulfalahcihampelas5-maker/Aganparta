import { doesStudentClassMatch, extractStudentDisplayName } from "./googleFormsExport";

export interface ExtractedFormIdResult {
  formId: string | null;
  isPublishedResponderUrl: boolean;
}

export interface GoogleFormSyncCandidate {
  key: string;
  responseId: string;
  submittedAt: string;
  respondentEmail: string;
  responseClass: string;
  responseName: string;
  tokenEntered: string;
  rawScore: number;
  maxPossiblePoints: number;
  normalizedScore: number;
  selectedScore: number;
  matchedNisn: string;
  matchedStudentName: string;
  matchedKelas: string;
  matchConfidence: "exact" | "email" | "name_only" | "manual" | "unmatched";
  existingGradeValue: number | null;
  selected: boolean;
  submissionCount: number;
}

export interface FetchGoogleFormResponsesResult {
  formId: string;
  formTitle: string;
  maxPossiblePoints: number;
  examQuestionCount: number;
  totalRawResponses: number;
  candidates: GoogleFormSyncCandidate[];
}

function normalizePersonName(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripDuplicateOptionSuffix(name: string): string {
  return String(name || "").replace(/\s*\(\d+\)\s*$/, "").trim();
}

function normalizeEmail(raw: string): string {
  return String(raw || "").trim().toLowerCase();
}

export function extractGoogleFormId(rawInput: string): ExtractedFormIdResult {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) {
    return { formId: null, isPublishedResponderUrl: false };
  }

  // Published responder URLs look like: https://docs.google.com/forms/d/e/1FAIpQLSc.../viewform
  // Note: the /d/e/<publishedId> is NOT the Google Forms API formId.
  if (/\/forms\/d\/e\/[a-zA-Z0-9_-]+/i.test(trimmed)) {
    return { formId: null, isPublishedResponderUrl: true };
  }

  // Standard editor or internal URL: https://docs.google.com/forms/d/<formId>/edit or /viewform
  const urlMatch = trimmed.match(/\/forms\/d\/([a-zA-Z0-9_-]{10,})/i);
  if (urlMatch && urlMatch[1] && urlMatch[1].toLowerCase() !== "e") {
    return { formId: urlMatch[1], isPublishedResponderUrl: false };
  }

  // Raw form ID pasted directly
  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed) && !trimmed.startsWith("http")) {
    if (trimmed.startsWith("1FAIpQL")) {
      return { formId: null, isPublishedResponderUrl: true };
    }
    return { formId: trimmed, isPublishedResponderUrl: false };
  }

  return { formId: null, isPublishedResponderUrl: false };
}

export function resolveExamGoogleFormId(exam: any): ExtractedFormIdResult {
  if (!exam) return { formId: null, isPublishedResponderUrl: false };
  const directId = String(exam.googleFormId || "").trim();
  if (directId) {
    return { formId: directId, isPublishedResponderUrl: false };
  }

  const fromEdit = extractGoogleFormId(String(exam.googleFormEditUrl || ""));
  if (fromEdit.formId) return fromEdit;

  const fromResponder = extractGoogleFormId(String(exam.googleFormUrl || ""));
  return fromResponder;
}

function getAnswerTextValues(answerObj: any): string[] {
  const list = answerObj?.textAnswers?.answers;
  if (!Array.isArray(list)) return [];
  return list
    .map((a: any) => String(a?.value || "").trim())
    .filter(Boolean);
}

function isClassQuestionTitle(title: string): boolean {
  const t = normalizePersonName(title);
  if (!t) return false;
  if (t.includes("nama") || t.includes("token") || t.includes("konfirmasi")) return false;
  return t === "kelas" || t === "pilih kelas" || t === "pilih kelas anda" || t.startsWith("pilih kelas");
}

function isNameQuestionTitle(title: string): boolean {
  const t = normalizePersonName(title);
  if (!t) return false;
  return (
    t.includes("nama lengkap siswa") ||
    t.includes("nama siswa") ||
    t === "nama" ||
    t === "nama lengkap"
  );
}

function isTokenQuestionTitle(title: string): boolean {
  const t = normalizePersonName(title);
  if (!t) return false;
  return t.startsWith("token masuk ujian") || t === "token" || t.startsWith("token ujian");
}

function isConfirmationQuestionTitle(title: string): boolean {
  const t = normalizePersonName(title);
  if (!t) return false;
  return t.startsWith("konfirmasi masuk ujian");
}

export async function fetchGoogleFormResponsesForSync(params: {
  formIdInput: string;
  accessToken: string;
  students: any[];
  existingExamGrades?: any[];
  duplicateStrategy?: "latest" | "highest";
  scaleTo100?: boolean;
}): Promise<FetchGoogleFormResponsesResult> {
  const {
    formIdInput,
    accessToken,
    students = [],
    existingExamGrades = [],
    duplicateStrategy = "latest",
    scaleTo100 = true,
  } = params;

  if (!accessToken || !accessToken.trim()) {
    throw new Error("Token akses Google Forms belum tersedia. Silakan login akun Google Anda.");
  }

  const extracted = extractGoogleFormId(formIdInput);
  if (!extracted.formId) {
    if (extracted.isPublishedResponderUrl) {
      throw new Error(
        "Link yang dimasukkan adalah tautan siswa (/forms/d/e/.../viewform). Untuk menarik nilai, tempelkan Link Editor Google Form (yang berakhiran /edit) atau Form ID-nya."
      );
    }
    throw new Error(
      "ID atau tautan Google Form tidak valid. Masukkan link Editor Google Form (contoh: https://docs.google.com/forms/d/.../edit)."
    );
  }

  const safeFormId = encodeURIComponent(extracted.formId.trim());

  // 1. Fetch Form schema to identify class, name, token, and exam questions with max points
  const formRes = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!formRes.ok) {
    const errText = await formRes.text();
    if (formRes.status === 401 || formRes.status === 403) {
      throw new Error(
        `Izin akses membaca Google Form ditolak atau kedaluwarsa (${formRes.status}). Silakan hubungkan ulang akun Google Anda dan setujui izin Google Forms.`
      );
    }
    if (formRes.status === 404) {
      throw new Error(
        "Google Form tidak ditemukan. Pastikan Form ID/link benar dan form tersebut dibuat menggunakan akun Google yang sedang login."
      );
    }
    throw new Error(`Gagal memuat struktur Google Form (${formRes.status}): ${errText}`);
  }

  const formDoc = await formRes.json();
  const formTitle = String(formDoc?.info?.title || "Google Form").trim();
  const items: any[] = Array.isArray(formDoc?.items) ? formDoc.items : [];

  const classQuestionIds = new Set<string>();
  const nameQuestionIds = new Set<string>();
  const tokenQuestionIds = new Set<string>();
  const examQuestions: Array<{ questionId: string; pointValue: number; title: string }> = [];

  for (const item of items) {
    const itemTitle = String(item?.title || "").trim();
    if (item?.questionItem?.question?.questionId) {
      const q = item.questionItem.question;
      const qId = String(q.questionId);
      const pts = Number(q?.grading?.pointValue || 0);

      if (isClassQuestionTitle(itemTitle)) {
        classQuestionIds.add(qId);
      } else if (isNameQuestionTitle(itemTitle)) {
        nameQuestionIds.add(qId);
      } else if (isTokenQuestionTitle(itemTitle)) {
        tokenQuestionIds.add(qId);
      } else if (isConfirmationQuestionTitle(itemTitle)) {
        // Ignore routing confirmation item
      } else {
        examQuestions.push({ questionId: qId, pointValue: pts, title: itemTitle });
      }
    } else if (Array.isArray(item?.questionGroupItem?.questions)) {
      for (const q of item.questionGroupItem.questions) {
        if (!q?.questionId) continue;
        const qId = String(q.questionId);
        const pts = Number(q?.grading?.pointValue || 0);
        examQuestions.push({ questionId: qId, pointValue: pts, title: itemTitle });
      }
    }
  }

  const maxPossiblePoints = examQuestions.reduce((acc, q) => acc + (Number.isFinite(q.pointValue) ? q.pointValue : 0), 0);

  // 2. Fetch all responses (handle pagination via nextPageToken)
  const rawResponses: any[] = [];
  let pageToken = "";
  let pageGuard = 0;

  do {
    const query = new URLSearchParams({ pageSize: "5000" });
    if (pageToken) query.set("pageToken", pageToken);

    const respRes = await fetch(
      `https://forms.googleapis.com/v1/forms/${safeFormId}/responses?${query.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (!respRes.ok) {
      const errText = await respRes.text();
      if (respRes.status === 401 || respRes.status === 403) {
        throw new Error(
          `Izin membaca jawaban Google Form belum aktif atau kedaluwarsa (${respRes.status}). Silakan login ulang Google dan berikan izin lihat respons Google Forms.`
        );
      }
      throw new Error(`Gagal mengambil jawaban dari Google Form (${respRes.status}): ${errText}`);
    }

    const respData = await respRes.json();
    if (Array.isArray(respData?.responses)) {
      rawResponses.push(...respData.responses);
    }
    pageToken = String(respData?.nextPageToken || "").trim();
    pageGuard++;
  } while (pageToken && pageGuard < 20);

  // Build existing grade lookup by NISN
  const existingGradeMap = new Map<string, number>();
  (existingExamGrades || []).forEach((g: any) => {
    const nisn = String(g?.nisn || "").trim();
    const score = g?.nilai ?? g?.score;
    if (nisn && score !== undefined && score !== null && score !== "" && !Number.isNaN(Number(score))) {
      existingGradeMap.set(nisn, Number(score));
    }
  });

  // Build student lookup index
  const indexedStudents = (students || [])
    .filter((s) => s && String(s.nisn || s.nis || "").trim())
    .map((s) => {
      const nisn = String(s.nisn || s.nis || "").trim();
      const displayName = extractStudentDisplayName(s);
      return {
        raw: s,
        nisn,
        displayName,
        normName: normalizePersonName(displayName),
        kelas: String(s.kelas || "").trim(),
        email: normalizeEmail(s.email || ""),
      };
    });

  const matchStudentForResponse = (
    responseClass: string,
    responseName: string,
    respondentEmail: string
  ): {
    student: (typeof indexedStudents)[number] | null;
    confidence: GoogleFormSyncCandidate["matchConfidence"];
  } => {
    const normRespName = normalizePersonName(responseName);
    const normRespNameNoSuffix = normalizePersonName(stripDuplicateOptionSuffix(responseName));
    const normEmail = normalizeEmail(respondentEmail);

    if (normRespName) {
      // 1. Exact name + matching class
      if (responseClass) {
        const exactClassMatch = indexedStudents.find(
          (s) =>
            (s.normName === normRespName || s.normName === normRespNameNoSuffix) &&
            doesStudentClassMatch(s.kelas, responseClass)
        );
        if (exactClassMatch) {
          return { student: exactClassMatch, confidence: "exact" };
        }
      }
    }

    // 2. Email match
    if (normEmail) {
      const emailMatch = indexedStudents.find((s) => s.email && s.email === normEmail);
      if (emailMatch) {
        return { student: emailMatch, confidence: "email" };
      }
    }

    // 3. Unique name match across classes
    if (normRespName) {
      const nameMatches = indexedStudents.filter(
        (s) => s.normName === normRespName || s.normName === normRespNameNoSuffix
      );
      if (nameMatches.length === 1) {
        return { student: nameMatches[0], confidence: "name_only" };
      }
    }

    return { student: null, confidence: "unmatched" };
  };

  // 3. Parse responses and deduplicate by matched student NISN
  const dedupedByKey = new Map<string, GoogleFormSyncCandidate>();

  for (const resp of rawResponses) {
    const responseId = String(resp?.responseId || `GF-${Math.random().toString(36).slice(2)}`).trim();
    const submittedAt = String(resp?.lastSubmittedTime || resp?.createTime || new Date().toISOString());
    const respondentEmail = String(resp?.respondentEmail || "").trim();
    const answers = resp?.answers || {};

    let responseClass = "";
    for (const qId of classQuestionIds) {
      const vals = getAnswerTextValues(answers[qId]);
      if (vals.length > 0) {
        responseClass = vals[0];
        break;
      }
    }

    let responseName = "";
    for (const qId of nameQuestionIds) {
      const vals = getAnswerTextValues(answers[qId]);
      if (vals.length > 0) {
        responseName = vals[0];
        break;
      }
    }

    let tokenEntered = "";
    for (const qId of tokenQuestionIds) {
      const vals = getAnswerTextValues(answers[qId]);
      if (vals.length > 0) {
        tokenEntered = vals[0];
        break;
      }
    }

    let sumExamPoints = 0;
    for (const q of examQuestions) {
      const ans = answers[q.questionId];
      const earned = Number(ans?.grade?.score || 0);
      if (Number.isFinite(earned)) {
        sumExamPoints += earned;
      }
    }

    const rawScore =
      examQuestions.length > 0
        ? sumExamPoints > 0 || typeof resp?.totalScore !== "number"
          ? sumExamPoints
          : Number(resp.totalScore || 0)
        : Number(resp?.totalScore || 0);

    const normalizedScore =
      maxPossiblePoints > 0
        ? Math.min(100, Math.max(0, Math.round((rawScore / maxPossiblePoints) * 100)))
        : Math.min(100, Math.max(0, Math.round(rawScore)));

    const selectedScore = scaleTo100 ? normalizedScore : Math.min(100, Math.max(0, Math.round(rawScore)));

    const { student, confidence } = matchStudentForResponse(responseClass, responseName, respondentEmail);
    const key = student ? student.nisn : `unmatched:${responseId}`;
    const existingGradeValue = student && existingGradeMap.has(student.nisn) ? existingGradeMap.get(student.nisn)! : null;

    const candidate: GoogleFormSyncCandidate = {
      key,
      responseId,
      submittedAt,
      respondentEmail,
      responseClass,
      responseName,
      tokenEntered,
      rawScore,
      maxPossiblePoints,
      normalizedScore,
      selectedScore,
      matchedNisn: student?.nisn || "",
      matchedStudentName: student?.displayName || "",
      matchedKelas: student?.kelas || "",
      matchConfidence: confidence,
      existingGradeValue,
      selected: Boolean(student),
      submissionCount: 1,
    };

    if (!student) {
      dedupedByKey.set(key, candidate);
      continue;
    }

    const prev = dedupedByKey.get(key);
    if (!prev) {
      dedupedByKey.set(key, candidate);
    } else {
      const nextCount = prev.submissionCount + 1;
      const prevTime = new Date(prev.submittedAt).getTime() || 0;
      const currTime = new Date(candidate.submittedAt).getTime() || 0;

      let keepCurrent = false;
      if (duplicateStrategy === "highest") {
        if (candidate.rawScore > prev.rawScore) {
          keepCurrent = true;
        } else if (candidate.rawScore === prev.rawScore && currTime >= prevTime) {
          keepCurrent = true;
        }
      } else {
        keepCurrent = currTime >= prevTime;
      }

      if (keepCurrent) {
        dedupedByKey.set(key, { ...candidate, submissionCount: nextCount });
      } else {
        dedupedByKey.set(key, { ...prev, submissionCount: nextCount });
      }
    }
  }

  const candidates = Array.from(dedupedByKey.values()).sort((a, b) => {
    // Sort matched by class then name; unmatched at top so teacher notices them immediately
    if (a.matchConfidence === "unmatched" && b.matchConfidence !== "unmatched") return -1;
    if (a.matchConfidence !== "unmatched" && b.matchConfidence === "unmatched") return 1;
    const clsCmp = (a.matchedKelas || a.responseClass).localeCompare(b.matchedKelas || b.responseClass, "id");
    if (clsCmp !== 0) return clsCmp;
    return (a.matchedStudentName || a.responseName).localeCompare(b.matchedStudentName || b.responseName, "id");
  });

  return {
    formId: extracted.formId,
    formTitle,
    maxPossiblePoints,
    examQuestionCount: examQuestions.length,
    totalRawResponses: rawResponses.length,
    candidates,
  };
}
