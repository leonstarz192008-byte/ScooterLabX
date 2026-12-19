import React, { useEffect, useRef } from 'react';
import { EngineCurvePoint } from '../types/scooter';

interface DynoChartProps {
  referenceCurve: EngineCurvePoint[];
  liveSamples: EngineCurvePoint[];
  currentRpm: number;
  revLimitRpm: number;
  peakPs: number;
  peakNm: number;
  isActive: boolean;
}

export const DynoChart: React.FC<DynoChartProps> = ({
  referenceCurve,
  liveSamples,
  currentRpm,
  revLimitRpm,
  peakPs,
  peakNm,
  isActive,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(260, rect.width || 560);
    const h = Math.max(140, rect.height || 180);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, w, h);

    const padL = 38;
    const padR = 38;
    const padT = 14;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const minRpm = 2500;
    const maxRpm = Math.max(10000, Math.ceil(revLimitRpm / 1000) * 1000);
    const maxPs = Math.max(8, Math.ceil(peakPs * 1.18 / 5) * 5);
    const maxNm = Math.max(6, Math.ceil(peakNm * 1.25 / 5) * 5);

    const xOf = (rpm: number) => padL + ((rpm - minRpm) / (maxRpm - minRpm)) * plotW;
    const yPs = (ps: number) => padT + plotH - (ps / maxPs) * plotH;
    const yNm = (nm: number) => padT + plotH - (nm / maxNm) * plotH;

    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(148,163,184,0.85)';

    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();

      const psVal = ((maxPs * (4 - i)) / 4).toFixed(0);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(249,115,22,0.85)';
      ctx.fillText(psVal, padL - 6, y + 3);

      const nmVal = ((maxNm * (4 - i)) / 4).toFixed(0);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(56,189,248,0.85)';
      ctx.fillText(nmVal, w - padR + 6, y + 3);
    }

    // RPM ticks
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(148,163,184,0.78)';
    const rpmStep = maxRpm > 13000 ? 3000 : 2000;
    for (let rpm = 3000; rpm <= maxRpm; rpm += rpmStep) {
      const x = xOf(rpm);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.stroke();
      ctx.fillText(`${rpm / 1000}k`, x, h - 8);
    }

    // Axis labels
    ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f97316';
    ctx.fillText('PS', 4, 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('Nm', w - 4, 10);

    const drawCurve = (
      pts: EngineCurvePoint[],
      getVal: (p: EngineCurvePoint) => number,
      mapY: (v: number) => number,
      color: string,
      width: number,
      dashed = false
    ) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = xOf(p.rpm);
        const y = mapY(getVal(p));
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    // Faint reference theoretical curves
    drawCurve(referenceCurve, (p) => p.ps, yPs, 'rgba(249,115,22,0.28)', 1.5, true);
    drawCurve(referenceCurve, (p) => p.nm, yNm, 'rgba(56,189,248,0.28)', 1.5, true);

    // Live measured curve (grows smoothly during dyno sweep!)
    const activePts = liveSamples.length >= 2 ? liveSamples : referenceCurve;
    drawCurve(activePts, (p) => p.ps, yPs, '#f97316', 2.6);
    drawCurve(activePts, (p) => p.nm, yNm, '#38bdf8', 2.2);

    // Live sweep cursor dot
    if (isActive && currentRpm >= minRpm) {
      const cx = xOf(Math.min(maxRpm, currentRpm));
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();
    }
  }, [referenceCurve, liveSamples, currentRpm, revLimitRpm, peakPs, peakNm, isActive]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block"
      aria-label="Simulierte Leistungs- und Drehmomentkurve"
    />
  );
};
