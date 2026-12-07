import React, { useEffect, useRef, useState } from "react";
import { Calendar, Lock, Timer } from "lucide-react";
import {
  DEADLINE_EXPIRED_MESSAGE,
  SubmissionDeadlineConfig,
  formatIndonesianDeadline,
  getCountdownParts,
} from "../lib/deadlineUtils";

interface DeadlineCountdownWidgetProps {
  config: SubmissionDeadlineConfig | null;
  variant: "student-hero" | "teacher-preview" | "teacher-status-badge";
  onExpire?: () => void;
}

export const DeadlineCountdownWidget: React.FC<DeadlineCountdownWidgetProps> = React.memo(
  ({ config, variant, onExpire }) => {
    const targetTs = Number(config?.deadlineTimestamp || 0);
    const isEnabled = Boolean(config?.enabled && targetTs > 0);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
    const expiredNotifiedRef = useRef<number>(0);

    useEffect(() => {
      setNowMs(Date.now());
      if (!targetTs) return;
      if (Date.now() >= targetTs) {
        if (isEnabled && expiredNotifiedRef.current !== targetTs) {
          expiredNotifiedRef.current = targetTs;
          onExpire?.();
        }
        return;
      }

      const intervalId = window.setInterval(() => {
        const current = Date.now();
        setNowMs(current);
        if (current >= targetTs) {
          window.clearInterval(intervalId);
          if (isEnabled && expiredNotifiedRef.current !== targetTs) {
            expiredNotifiedRef.current = targetTs;
            onExpire?.();
          }
        }
      }, 1000);

      return () => window.clearInterval(intervalId);
    }, [targetTs, isEnabled, onExpire]);

    if (variant === "teacher-status-badge") {
      if (!isEnabled) {
        return (
          <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-black uppercase tracking-wider">
            Nonaktif
          </span>
        );
      }
      if (nowMs >= targetTs) {
        return (
          <span className="px-2.5 py-0.5 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-black uppercase tracking-wider">
            Waktu Habis • Terkunci
          </span>
        );
      }
      return (
        <span className="px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-black uppercase tracking-wider">
          Hitung Mundur Aktif
        </span>
      );
    }

    if (!config || !targetTs) return null;

    const parts = getCountdownParts(targetTs, nowMs);
    const formattedTarget = formatIndonesianDeadline(config);

    if (variant === "teacher-preview") {
      return (
        <div
          className={`p-4 sm:p-5 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-4 ${
            isEnabled && parts.isExpired
              ? "bg-rose-50 border-rose-200"
              : isEnabled
              ? "bg-emerald-50/70 border-emerald-200"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="space-y-1">
            <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
              {isEnabled
                ? "Jadwal Batas Akhir Aktif (Tampil di Beranda Siswa)"
                : "Pratinjau Jadwal (Belum Diaktifkan)"}
            </p>
            <p className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{formattedTarget}</span>
            </p>
          </div>

          {isEnabled &&
            (parts.isExpired ? (
              <div className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-black uppercase tracking-wider text-center">
                Waktu Habis — Tugas &amp; Ujian Terkunci
              </div>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                {[
                  { label: "Hari", val: parts.days },
                  { label: "Jam", val: parts.hours },
                  { label: "Menit", val: parts.minutes },
                  { label: "Detik", val: parts.seconds },
                ].map((u) => (
                  <div
                    key={u.label}
                    className="min-w-[54px] px-2.5 py-2 rounded-xl bg-white border border-emerald-200 text-center shadow-2xs"
                  >
                    <div className="text-base font-mono font-black text-slate-900 leading-none tabular-nums">
                      {String(u.val).padStart(2, "0")}
                    </div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-1">
                      {u.label}
                    </div>
                  </div>
                ))}
              </div>
            ))}
        </div>
      );
    }

    // student-hero variant
    if (!isEnabled) return null;

    return (
      <div className="w-full mb-5">
        {parts.isExpired ? (
          <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border-2 border-rose-300 shadow-md shadow-rose-100/60 text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider">
              <Lock className="w-3 h-3" />
              <span>Batas Waktu Berakhir</span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-rose-800 leading-relaxed">
              {DEADLINE_EXPIRED_MESSAGE}
            </p>
            <p className="text-[11px] font-semibold text-rose-600/90">
              Batas Akhir: {formattedTarget}
            </p>
          </div>
        ) : (
          <div
            className={`p-4 rounded-2xl border-2 shadow-md text-center space-y-2.5 ${
              parts.days === 0
                ? "bg-amber-50/90 border-amber-300 shadow-amber-100/60"
                : "bg-white border-emerald-200 shadow-emerald-100/50"
            }`}
          >
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 text-[#85cc00] text-[10px] font-black uppercase tracking-wider">
              <Timer className="w-3.5 h-3.5" />
              <span>Hitung Mundur Tugas &amp; Ujian</span>
            </div>
            <div className="grid grid-cols-4 gap-2 max-w-[300px] mx-auto">
              {[
                { label: "Hari", val: parts.days },
                { label: "Jam", val: parts.hours },
                { label: "Menit", val: parts.minutes },
                { label: "Detik", val: parts.seconds },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-slate-900 text-white rounded-xl py-2 px-1 shadow-xs"
                >
                  <div className="text-lg sm:text-xl font-mono font-black leading-none text-[#85cc00] tabular-nums">
                    {String(item.val).padStart(2, "0")}
                  </div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-300 mt-1">
                    {item.label}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[11px] font-bold text-slate-600">
              Batas Akhir: {formattedTarget}
            </p>
          </div>
        )}
      </div>
    );
  }
);
