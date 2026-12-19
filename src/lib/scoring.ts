import * as XLSX from "xlsx";
import type { Country } from "./supabase";

export const JURY_SCALE = [12, 10, 8, 7, 6, 4, 2, 1] as const;
export const POINTS_PER_COUNTRY = 50;

export type RankedRow = Country & {
  tvRaw: number;
  tvVoters: number;
  tvPercent: number;
  televotePoints: number;
  juryPoints: number;
  totalPoints: number;
};

/**
 * Распределяет общий банк телеголосования (50 × число голосующих стран)
 * пропорционально голосам методом наибольших остатков.
 * В финале votingCountriesCount = общее число всех участвующих стран (прошедших и выбывших).
 */
export function distributeTelevotePool(
  countries: Country[],
  rawMap: Map<string, { raw: number; voters: number }>,
  juryMap: Map<string, number>,
  votingCountriesCount?: number,
): { rows: RankedRow[]; pool: number; totalRaw: number } {
  const votersCount =
    votingCountriesCount && votingCountriesCount > 0 ? votingCountriesCount : countries.length;
  const pool = votersCount * POINTS_PER_COUNTRY;
  const totalRaw = countries.reduce((s, c) => s + (rawMap.get(c.id)?.raw ?? 0), 0);

  const exactList = countries.map((c) => {
    const share = rawMap.get(c.id)?.raw ?? 0;
    const exact = totalRaw > 0 ? (share / totalRaw) * pool : 0;
    return { id: c.id, exact, floor: Math.floor(exact) };
  });

  const assigned = new Map<string, number>(exactList.map((r) => [r.id, r.floor]));
  let remaining = pool - exactList.reduce((s, r) => s + r.floor, 0);

  if (totalRaw > 0) {
    const byRemainder = [...exactList].sort(
      (a, b) => b.exact - b.floor - (a.exact - a.floor),
    );
    for (const item of byRemainder) {
      if (remaining <= 0) break;
      assigned.set(item.id, (assigned.get(item.id) ?? 0) + 1);
      remaining -= 1;
    }
  } else {
    for (const item of exactList) assigned.set(item.id, 0);
  }

  const rows: RankedRow[] = countries
    .map((c) => {
      const tvRaw = rawMap.get(c.id)?.raw ?? 0;
      const tvVoters = rawMap.get(c.id)?.voters ?? 0;
      const televotePoints = assigned.get(c.id) ?? 0;
      const juryPoints = juryMap.get(c.id) ?? 0;
      return {
        ...c,
        tvRaw,
        tvVoters,
        tvPercent: totalRaw > 0 ? Math.round((tvRaw / totalRaw) * 1000) / 10 : 0,
        televotePoints,
        juryPoints,
        totalPoints: televotePoints + juryPoints,
      };
    })
    .sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.televotePoints - a.televotePoints ||
        b.juryPoints - a.juryPoints ||
        a.position - b.position,
    );

  return { rows, pool, totalRaw };
}

/**
 * Автоматически раскладывает целевые баллы телеголосования по странам (R × C),
 * где R — число финалистов, C — число всех голосующих стран (включая выбывшие).
 * selfRowForCol[j] = индекс строки финалиста для столбца j, либо -1 если страна выбыла.
 */
export function decomposeTelevoteByCountries(
  targets: number[],
  selfRowForCol?: number[],
): {
  matrix: number[][];
  rowSums: number[];
} {
  const numRows = targets.length;
  const selfRows = selfRowForCol ?? Array.from({ length: numRows }, (_, i) => i);
  const numCols = selfRows.length;

  if (numRows <= 1 || numCols === 0) {
    return {
      matrix: Array.from({ length: numRows }, () => Array(numCols).fill(0)),
      rowSums: Array(numRows).fill(0),
    };
  }

  const totalTarget = targets.reduce((s, v) => s + v, 0);
  if (totalTarget === 0) {
    return {
      matrix: Array.from({ length: numRows }, () => Array(numCols).fill(0)),
      rowSums: Array(numRows).fill(0),
    };
  }

  const M: number[][] = Array.from({ length: numRows }, () => Array(numCols).fill(0));
  const rem = [...targets];

  // 1. Жадная инициализация от 12 к 1
  for (let sIdx = 0; sIdx < JURY_SCALE.length; sIdx++) {
    const sVal = JURY_SCALE[sIdx]!;
    const cols = Array.from({ length: numCols }, (_, idx) => idx).sort((a, b) => {
      const ra = selfRows[a]!;
      const rb = selfRows[b]!;
      const remA = ra >= 0 ? (rem[ra] ?? 0) : -1;
      const remB = rb >= 0 ? (rem[rb] ?? 0) : -1;
      return remA - remB;
    });

    for (const j of cols) {
      const maxSlotsForCol = selfRows[j]! >= 0 ? numRows - 1 : numRows;
      if (sIdx >= maxSlotsForCol) continue;

      let bestI = -1;
      let bestScore = -1e9;
      for (let i = 0; i < numRows; i++) {
        if (i === selfRows[j] || M[i]![j] !== 0) continue;
        const score = rem[i]! * 100 - ((i * 7 + j * 13) % 17);
        if (score > bestScore) {
          bestScore = score;
          bestI = i;
        }
      }
      if (bestI !== -1) {
        M[bestI]![j] = sVal;
        rem[bestI] = (rem[bestI] ?? 0) - sVal;
      }
    }
  }

  const rowSums = M.map((row) => row.reduce((s, v) => s + v, 0));
  let bestM = M.map((row) => [...row]);
  let bestSums = [...rowSums];
  let bestErr = rowSums.reduce((s, v, i) => s + Math.abs(v - targets[i]!), 0);

  let seed = 123456;
  const rand = (k: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % k;
  };

  for (let outer = 0; outer < 120; outer++) {
    for (let iter = 0; iter < 100; iter++) {
      let improved = false;
      for (let j = 0; j < numCols; j++) {
        const selfRow = selfRows[j]!;
        for (let i1 = 0; i1 < numRows; i1++) {
          if (i1 === selfRow) continue;
          for (let i2 = i1 + 1; i2 < numRows; i2++) {
            if (i2 === selfRow) continue;
            const v1 = M[i1]![j]!;
            const v2 = M[i2]![j]!;
            if (v1 === v2) continue;
            const d = v2 - v1;
            const d1 = rowSums[i1]! - targets[i1]!;
            const d2 = rowSums[i2]! - targets[i2]!;
            if ((d1 + d) * (d1 + d) + (d2 - d) * (d2 - d) < d1 * d1 + d2 * d2) {
              M[i1]![j] = v2;
              M[i2]![j] = v1;
              rowSums[i1]! += d;
              rowSums[i2]! -= d;
              improved = true;
            }
          }
        }
      }
      if (!improved) break;
    }

    const curErr = rowSums.reduce((s, v, i) => s + Math.abs(v - targets[i]!), 0);
    if (curErr < bestErr) {
      bestErr = curErr;
      bestM = M.map((row) => [...row]);
      bestSums = [...rowSums];
    }
    if (bestErr === 0) break;

    const bad: number[] = [];
    for (let i = 0; i < numRows; i++) {
      if (rowSums[i] !== targets[i]) bad.push(i);
    }
    if (bad.length === 0) break;

    for (let t = 0; t < 12; t++) {
      const i1 = bad[rand(bad.length)]!;
      const j = rand(numCols);
      const selfRow = selfRows[j]!;
      if (selfRow === i1) continue;
      const i2 = rand(numRows);
      if (i2 === selfRow || i2 === i1) continue;
      const v1 = M[i1]![j]!;
      const v2 = M[i2]![j]!;
      if (v1 === v2) continue;
      const d = v2 - v1;
      const d1 = rowSums[i1]! - targets[i1]!;
      if ((d1 > 0 && d < 0) || (d1 < 0 && d > 0)) {
        M[i1]![j] = v2;
        M[i2]![j] = v1;
        rowSums[i1]! += d;
        rowSums[i2]! -= d;
        break;
      }
    }
  }

  return { matrix: bestM, rowSums: bestSums };
}

export type JurorBallotExport = {
  username: string;
  countryId: string | null;
  countryName: string | null;
  votes: { countryId: string; points: number }[];
};

/**
 * Экспортирует Excel 1-в-1 под шаблон Douze Points:
 * Строки — финалисты (rankedCountries),
 * Столбцы — ВСЕ голосующие страны (allVotingCountries: и прошедшие, и выбывшие).
 */
export function exportDouzePointsExcel(
  rankedCountries: RankedRow[],
  jurors: JurorBallotExport[],
  fileName = "Luserfestival-Grand-Final-votes.xlsx",
  allVotingCountries?: Country[],
) {
  const finalistRows = [...rankedCountries].sort((a, b) => a.position - b.position);
  const rowIndexById = new Map(finalistRows.map((c, idx) => [c.id, idx]));

  const votingSource =
    allVotingCountries && allVotingCountries.length > 0 ? allVotingCountries : finalistRows;
  const votingCols = [...votingSource].sort((a, b) => a.position - b.position);
  const colIndexById = new Map(votingCols.map((c, idx) => [c.id, idx]));

  // Разложение телеголосования по ВСЕМ голосующим странам (50 баллов от каждой, включая выбывшие)
  const targetByRowOrder = finalistRows.map((c) => c.televotePoints);
  const selfRowForCol = votingCols.map((vc) => rowIndexById.get(vc.id) ?? -1);
  const { matrix: teleMatrix } = decomposeTelevoteByCountries(targetByRowOrder, selfRowForCol);

  // Привязываем членов жюри к их странам (включая выбывшие)
  const jurorByCountryId = new Map<string, JurorBallotExport>();
  const unassignedJurors: JurorBallotExport[] = [];
  for (const j of jurors) {
    if (j.votes.length === 0) continue;
    if (j.countryId && colIndexById.has(j.countryId) && !jurorByCountryId.has(j.countryId)) {
      jurorByCountryId.set(j.countryId, j);
    } else {
      unassignedJurors.push(j);
    }
  }

  const headerLabels =
    unassignedJurors.length === 0
      ? votingCols.map((c) => c.name)
      : [...votingCols.map((c) => c.name), ...unassignedJurors.map((u) => `@${u.username}`)];

  const getJuryCell = (targetCountryId: string, colIdx: number): number => {
    if (colIdx < votingCols.length) {
      const voterCountry = votingCols[colIdx]!;
      const juror = jurorByCountryId.get(voterCountry.id);
      if (!juror) return 0;
      return juror.votes.find((v) => v.countryId === targetCountryId)?.points ?? 0;
    }
    const extraJuror = unassignedJurors[colIdx - votingCols.length];
    return extraJuror?.votes.find((v) => v.countryId === targetCountryId)?.points ?? 0;
  };

  const getTeleCell = (targetCountryId: string, colIdx: number): number => {
    if (colIdx >= votingCols.length) return 0;
    const rowIdx = rowIndexById.get(targetCountryId);
    if (rowIdx === undefined) return 0;
    return teleMatrix[rowIdx]?.[colIdx] ?? 0;
  };

  const finalRows = rankedCountries
    .map((c) => {
      let jTot = 0;
      let tTot = 0;
      for (let colIdx = 0; colIdx < headerLabels.length; colIdx++) {
        jTot += getJuryCell(c.id, colIdx);
        tTot += getTeleCell(c.id, colIdx);
      }
      return {
        ...c,
        jTot,
        tTot,
        cTot: jTot + tTot,
      };
    })
    .sort((a, b) => b.cTot - a.cTot || b.tTot - a.tTot || b.jTot - a.jTot);

  const aoa: (string | null)[][] = [];

  aoa.push([null, "JURY Grand Final", "TOT", ...headerLabels]);
  finalRows.forEach((r, idx) => {
    aoa.push([
      String(idx + 1),
      r.name,
      String(r.jTot),
      ...headerLabels.map((_, colIdx) => {
        const val = getJuryCell(r.id, colIdx);
        return val > 0 ? String(val) : null;
      }),
    ]);
  });

  aoa.push([]);

  aoa.push([null, "TELEVOTE Grand Final", "TOT", ...headerLabels]);
  finalRows.forEach((r, idx) => {
    aoa.push([
      String(idx + 1),
      r.name,
      String(r.tTot),
      ...headerLabels.map((_, colIdx) => {
        const val = getTeleCell(r.id, colIdx);
        return val > 0 ? String(val) : null;
      }),
    ]);
  });

  aoa.push([]);

  aoa.push([null, "COMBINED Grand Final", "TOT", ...headerLabels]);
  finalRows.forEach((r, idx) => {
    aoa.push([
      String(idx + 1),
      r.name,
      String(r.cTot),
      ...headerLabels.map((_, colIdx) => {
        const val = getJuryCell(r.id, colIdx) + getTeleCell(r.id, colIdx);
        return val > 0 ? String(val) : null;
      }),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Results");
  XLSX.writeFile(wb, fileName);
}
