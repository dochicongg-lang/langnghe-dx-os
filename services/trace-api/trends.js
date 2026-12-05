// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Thuật toán xác định Xu hướng & Thịnh hành thị trường làng nghề (giải thích được, không hộp đen):
 *   1. Bảo vệ riêng tư k-Anonymity: nhóm sản phẩm chỉ hiển thị chi tiết khi có >= k chủ thể đóng góp.
 *   2. Time-Decayed Trending Score: trọng số suy giảm theo hàm mũ e^(-lambda * dt), half-life 4 tuần,
 *      chuẩn hóa Z-score trong ngành kết hợp: Vận tốc bán + Tăng trưởng + Quan tâm QR/Danh bạ + Biên lợi nhuận.
 *   3. Phát hiện "Mới nổi" bằng Modified Z-Score (dựa trên Median & MAD) để không bị méo bởi 1 đơn hàng sỉ đột xuất.
 *   4. Khử nhiễu mùa vụ dựa trên hệ số tháng trong config/sectors.json.
 *   5. Phát hiện khoảng trống chuyển đổi (QR quét cao nhưng đơn bán chưa tương xứng) & kênh bán hiệu quả.
 */

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function weekStartIso(dateLike) {
  const d = new Date(dateLike);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day; // thứ Hai đầu tuần
  utc.setUTCDate(utc.getUTCDate() + diff);
  return utc.toISOString().slice(0, 10);
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mad(arr, med) {
  if (!arr.length) return 0;
  const devs = arr.map((x) => Math.abs(x - med));
  return median(devs);
}

function zScores(values) {
  if (values.length <= 1) return values.map(() => 0);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  if (std < 1e-9) return values.map(() => 0);
  return values.map((v) => (v - mean) / std);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function buildWeekAxis(now, windowWeeks) {
  const curWeek = weekStartIso(now);
  const curMs = Date.parse(`${curWeek}T00:00:00Z`);
  const weeks = [];
  for (let i = windowWeeks - 1; i >= 0; i--) {
    weeks.push(new Date(curMs - i * WEEK_MS).toISOString().slice(0, 10));
  }
  return weeks;
}

const STATUS_META = {
  hot: {
    label: "Đang thịnh hành",
    action: "Nhu cầu và tốc độ bán đều cao. Duy trì nguồn cung ổn định, ưu tiên chuẩn bị nguyên liệu và gắn đủ tem QR.",
  },
  emerging: {
    label: "Mới nổi",
    action: "Tín hiệu quan tâm và đơn hàng tăng đột biến gần đây. Nên thử lô mới quy mô vừa, chuẩn bị nguyên liệu sớm.",
  },
  stable: {
    label: "Chủ lực ổn định",
    action: "Dòng sản phẩm giữ nhịp đều. Tập trung tối ưu chi phí nhiên liệu/hao hụt để tăng biên lợi nhuận.",
  },
  cooling: {
    label: "Hạ nhiệt",
    action: "Sức mua giảm liên tiếp trong các tuần gần đây. Tránh sản xuất tồn kho lớn; cân nhắc làm mới mẫu mã hoặc ghép combo.",
  },
};

/**
 * Hàm thuần phân tích xu hướng thị trường làng nghề.
 * salesRows: [{ week_start, sector, product_category, channel, producer_count, producers_set?, units_sold, revenue_vnd, expense_vnd }]
 * qrRows: [{ week_start, sector, product_category, hits }]
 */
function analyzeMarketTrends({
  salesRows = [],
  qrRows = [],
  sectorsCfg,
  ledgerProfile,
  now = new Date(),
  windowWeeks = 12,
  sectorFilter = "",
  kMin = null,
} = {}) {
  const weeks = buildWeekAxis(now, clamp(Number(windowWeeks) || 12, 4, 52));
  const weekIdx = new Map(weeks.map((w, i) => [w, i]));
  const minProducers = Math.max(1, Number(kMin ?? ledgerProfile?.privacy?.trendMinProducers ?? 3));
  const lambda = Math.log(2) / 4; // half-life = 4 tuần
  const curMonthIdx = new Date(now).getUTCMonth(); // 0..11

  const sectorMap = new Map((sectorsCfg?.sectors ?? []).map((s) => [s.key, s]));
  const catBuckets = new Map();
  const channelMap = new Map();

  function ensureCat(sector, category) {
    const k = `${sector}::${category}`;
    let b = catBuckets.get(k);
    if (!b) {
      b = {
        sector,
        sector_label: sectorMap.get(sector)?.label ?? sector,
        category,
        producers: new Set(),
        maxProducerCount: 0,
        weeklyRevenue: new Array(weeks.length).fill(0),
        weeklyUnits: new Array(weeks.length).fill(0),
        weeklyExpense: new Array(weeks.length).fill(0),
        weeklyQr: new Array(weeks.length).fill(0),
        channelRevenue: new Map(),
        channelRows: [],
      };
      catBuckets.set(k, b);
    }
    return b;
  }

  for (const r of salesRows) {
    const sec = String(r.sector || sectorsCfg?.defaultSector || "gom");
    if (sectorFilter && sec !== sectorFilter) continue;
    const cat = String(r.product_category || "").trim() || "Sản phẩm chung";
    const wk = String(r.week_start ?? "").slice(0, 10);
    const idx = weekIdx.get(wk);
    if (idx === undefined) continue;

    const b = ensureCat(sec, cat);
    const rev = Number(r.revenue_vnd ?? 0);
    const exp = Number(r.expense_vnd ?? 0);
    const units = Number(r.units_sold ?? 0);
    b.weeklyRevenue[idx] += rev;
    b.weeklyUnits[idx] += units;
    b.weeklyExpense[idx] += exp;

    if (Array.isArray(r.producers)) {
      for (const p of r.producers) b.producers.add(p);
    }
    if (r.producer_count) b.maxProducerCount = Math.max(b.maxProducerCount, Number(r.producer_count));

    if (r.channel && rev > 0) {
      const producers = Array.isArray(r.producers) ? r.producers : [];
      const channel = b.channelRevenue.get(r.channel) ?? { revenue: 0, producers: new Set() };
      channel.revenue += rev;
      for (const producer of producers) channel.producers.add(producer);
      b.channelRevenue.set(r.channel, channel);
      b.channelRows.push({ channel: r.channel, rev, units, idx, producers });
    }
  }

  for (const q of qrRows) {
    const sec = String(q.sector || sectorsCfg?.defaultSector || "gom");
    if (sectorFilter && sec !== sectorFilter) continue;
    const cat = String(q.product_category || "").trim();
    if (!cat) continue;
    const wk = String(q.week_start ?? "").slice(0, 10);
    const idx = weekIdx.get(wk);
    if (idx === undefined) continue;
    const b = ensureCat(sec, cat);
    b.weeklyQr[idx] += Number(q.hits ?? 0);
  }

  const eligible = [];
  let suppressed = 0;

  for (const b of catBuckets.values()) {
    const distinctProducers = Math.max(b.producers.size, b.maxProducerCount);
    const totalRevenue = b.weeklyRevenue.reduce((a, x) => a + x, 0);
    const totalUnits = b.weeklyUnits.reduce((a, x) => a + x, 0);
    const totalQr = b.weeklyQr.reduce((a, x) => a + x, 0);
    if (totalRevenue === 0 && totalQr === 0) continue;

    if (distinctProducers < minProducers) {
      suppressed++;
      continue;
    }

    // 1. Time-Decayed Velocity
    let decayedSales = 0;
    let decayedQr = 0;
    for (let i = 0; i < weeks.length; i++) {
      const dt = weeks.length - 1 - i;
      const w = Math.exp(-lambda * dt);
      decayedSales += (b.weeklyUnits[i] + b.weeklyRevenue[i] / 500_000) * w;
      decayedQr += b.weeklyQr[i] * w;
    }

    // 2. Tăng trưởng 4 tuần gần nhất so với 4 tuần liền trước (Laplace smoothing)
    const half = Math.min(4, Math.floor(weeks.length / 2));
    const recentRev = b.weeklyRevenue.slice(-half).reduce((a, x) => a + x, 0);
    const prevRev = b.weeklyRevenue.slice(-half * 2, -half).reduce((a, x) => a + x, 0);
    const recentUnits = b.weeklyUnits.slice(-half).reduce((a, x) => a + x, 0);
    const prevUnits = b.weeklyUnits.slice(-half * 2, -half).reduce((a, x) => a + x, 0);
    const rawGrowth = (recentUnits + 1) / (prevUnits + 1) - 1;

    // 3. Khử nhiễu mùa vụ theo cấu hình ngành
    const secDef = sectorMap.get(b.sector);
    const seasonArr = Array.isArray(secDef?.seasonality) ? secDef.seasonality : null;
    const curSeason = seasonArr ? Number(seasonArr[curMonthIdx] ?? 1) : 1;
    const prevMonthIdx = (curMonthIdx + 11) % 12;
    const prevSeason = seasonArr ? Number(seasonArr[prevMonthIdx] ?? 1) : 1;
    const seasonRatio = prevSeason > 0 ? curSeason / prevSeason : 1;
    const deseasonalizedGrowth = ((recentUnits + 1) / Math.max(0.2, curSeason)) / ((prevUnits + 1) / Math.max(0.2, prevSeason)) - 1;

    let seasonalNote = "Nhu cầu ổn định theo chu kỳ tháng.";
    if (curSeason >= 1.15) {
      seasonalNote = `Đang vào cao điểm mùa vụ (hệ số ${curSeason.toFixed(2)}); tăng trưởng thực sau khử mùa vụ là ${deseasonalizedGrowth >= 0 ? "+" : ""}${Math.round(deseasonalizedGrowth * 100)}%.`;
    } else if (curSeason <= 0.88) {
      seasonalNote = `Đang giai đoạn thấp điểm mùa vụ (hệ số ${curSeason.toFixed(2)}); sau khử mùa vụ biến động thực là ${deseasonalizedGrowth >= 0 ? "+" : ""}${Math.round(deseasonalizedGrowth * 100)}%.`;
    }

    // 4. Modified Z-Score (MAD) trên chuỗi tín hiệu kết hợp (sản lượng + quét QR/10)
    const combinedSeries = b.weeklyUnits.map((u, i) => u + b.weeklyQr[i] / 10);
    const baselineSeries = combinedSeries.slice(0, Math.max(2, combinedSeries.length - 2));
    const recent2Avg = (combinedSeries[combinedSeries.length - 1] + (combinedSeries[combinedSeries.length - 2] ?? combinedSeries[combinedSeries.length - 1])) / 2;
    const med = median(baselineSeries);
    const mMad = mad(baselineSeries, med);
    let burstZ = 0;
    if (mMad > 1e-6) {
      burstZ = (0.6745 * (recent2Avg - med)) / mMad;
    } else if (recent2Avg > med) {
      burstZ = clamp((recent2Avg - med) / Math.max(1, med * 0.25), 0, 5);
    }

    const totalExp = b.weeklyExpense.reduce((a, x) => a + x, 0);
    const marginRatio = totalRevenue > 0 ? clamp((totalRevenue - totalExp) / totalRevenue, -0.5, 0.9) : 0.2;

    // Kiểm tra giảm liên tiếp 2 nửa kỳ gần nhất
    const last2 = b.weeklyUnits.slice(-2).reduce((a, x) => a + x, 0);
    const mid2 = b.weeklyUnits.slice(-4, -2).reduce((a, x) => a + x, 0);
    const early2 = b.weeklyUnits.slice(-6, -4).reduce((a, x) => a + x, 0);
    const consecutiveCooling = last2 < mid2 && mid2 <= early2 && rawGrowth < -0.15;

    let topChannel = null;
    let topChVal = -1;
    for (const [chKey, ch] of b.channelRevenue.entries()) {
      if (ch.producers.size >= minProducers && ch.revenue > topChVal) {
        topChVal = ch.revenue;
        topChannel = chKey;
      }
    }

    eligible.push({
      b,
      distinctProducers,
      totalRevenue,
      totalUnits,
      totalQr,
      recentUnits,
      recentRev,
      prevRev,
      decayedSales,
      decayedQr,
      rawGrowth,
      deseasonalizedGrowth,
      seasonalNote,
      seasonFactor: curSeason,
      seasonRatio,
      burstZ,
      marginRatio,
      consecutiveCooling,
      topChannel,
    });
  }

  // Chuẩn hóa Z-score và tính TrendScore (0..100) + Breakdown giải thích được
  const sectorGroups = new Map();
  for (const item of eligible) {
    const peers = sectorGroups.get(item.b.sector) ?? [];
    peers.push(item);
    sectorGroups.set(item.b.sector, peers);
  }

  const scores = new Map();
  for (const peers of sectorGroups.values()) {
    const sales = zScores(peers.map((x) => x.decayedSales));
    const growth = zScores(peers.map((x) => x.deseasonalizedGrowth));
    const qr = zScores(peers.map((x) => x.decayedQr));
    const margin = zScores(peers.map((x) => x.marginRatio));
    const medianUnits = median(peers.map((x) => x.totalUnits));
    peers.forEach((item, i) => scores.set(item, {
      zSales: sales[i], zGrowth: growth[i], zQr: qr[i], zMargin: margin[i], medianUnits,
    }));
  }

  const ranked = eligible.map((x) => {
    const { zSales, zGrowth, zQr, zMargin, medianUnits } = scores.get(x);
    const cSales = 0.35 * zSales;
    const cGrowth = 0.30 * zGrowth;
    const cQr = 0.25 * zQr;
    const cMargin = 0.10 * zMargin;
    const rawComposite = cSales + cGrowth + cQr + cMargin;
    // Quy về thang 0..100 mượt bằng hàm logistic
    const trendScore = Math.round((100 / (1 + Math.exp(-rawComposite))) * 10) / 10;

    let status = "stable";
    if (x.burstZ >= 2.5 && (x.totalUnits <= medianUnits || x.deseasonalizedGrowth >= 0.6)) {
      status = "emerging";
    } else if (x.consecutiveCooling || x.deseasonalizedGrowth <= -0.25) {
      status = "cooling";
    } else if (x.totalUnits >= medianUnits && (x.deseasonalizedGrowth >= 0.08 || x.rawGrowth >= 0.12)) {
      status = "hot";
    } else if (x.burstZ >= 2.5) {
      status = "emerging";
    }

    // Phân rã đóng góp (%) để giải thích cho người dùng
    const posSales = Math.max(0.05, 1 + zSales);
    const posGrowth = Math.max(0.05, 1 + zGrowth);
    const posQr = Math.max(0.05, 1 + zQr);
    const posMargin = Math.max(0.05, 1 + zMargin);
    const sumPos = posSales + posGrowth + posQr + posMargin;

    return {
      sector: x.b.sector,
      sector_label: x.b.sector_label,
      category: x.b.category,
      producer_count: x.distinctProducers,
      trend_score: trendScore,
      status,
      status_label: STATUS_META[status].label,
      recommendation: STATUS_META[status].action,
      growth_pct: Math.round(x.rawGrowth * 1000) / 10,
      deseasonalized_growth_pct: Math.round(x.deseasonalizedGrowth * 1000) / 10,
      burst_z: Math.round(x.burstZ * 100) / 100,
      units_sold: x.totalUnits,
      revenue_vnd: x.totalRevenue,
      qr_hits: x.totalQr,
      top_channel: x.topChannel,
      seasonal_note: x.seasonalNote,
      breakdown: {
        sales_velocity_pct: Math.round((posSales / sumPos) * 100),
        growth_pct: Math.round((posGrowth / sumPos) * 100),
        qr_interest_pct: Math.round((posQr / sumPos) * 100),
        margin_pct: Math.round((posMargin / sumPos) * 100),
      },
    };
  });

  ranked.sort((a, b) => b.trend_score - a.trend_score || b.burst_z - a.burst_z);

  const channelWindow = Math.min(4, Math.floor(weeks.length / 2));
  for (const { b } of eligible) {
    for (const row of b.channelRows) {
      let channel = channelMap.get(row.channel);
      if (!channel) {
        channel = { channel: row.channel, revenue_vnd: 0, units_sold: 0, producers: new Set(),
          recent: { revenue: 0, producers: new Set() }, previous: { revenue: 0, producers: new Set() } };
        channelMap.set(row.channel, channel);
      }
      const period = row.idx >= weeks.length - channelWindow ? channel.recent
        : row.idx >= weeks.length - channelWindow * 2 ? channel.previous : null;
      channel.revenue_vnd += row.rev;
      channel.units_sold += row.units;
      if (period) period.revenue += row.rev;
      for (const producer of row.producers) {
        channel.producers.add(producer);
        period?.producers.add(producer);
      }
    }
  }
  const publicChannels = [...channelMap.values()].filter((channel) => channel.producers.size >= minProducers);
  const totalChannelRev = publicChannels.reduce((a, c) => a + c.revenue_vnd, 0);
  const channels = publicChannels
    .map((c) => ({
      channel: c.channel,
      label: ledgerProfile?.channels?.find((x) => x.key === c.channel)?.label ?? c.channel,
      revenue_vnd: c.revenue_vnd,
      units_sold: c.units_sold,
      share_pct: totalChannelRev > 0 ? Math.round((c.revenue_vnd / totalChannelRev) * 1000) / 10 : 0,
      growth_pct: c.previous.revenue > 0 && c.previous.producers.size >= minProducers && c.recent.producers.size >= minProducers
        ? Math.round((c.recent.revenue / c.previous.revenue - 1) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.revenue_vnd - a.revenue_vnd);

  const qrConversionGaps = ranked
    .filter((r) => r.qr_hits >= 20 && (r.units_sold === 0 || r.qr_hits / Math.max(1, r.units_sold) >= 4))
    .map((r) => ({
      sector: r.sector,
      category: r.category,
      qr_hits: r.qr_hits,
      units_sold: r.units_sold,
      ratio: Math.round((r.qr_hits / Math.max(1, r.units_sold)) * 10) / 10,
      note: `Lượt quan tâm QR cao (${r.qr_hits} lượt) nhưng mới chuyển thành ${r.units_sold} sản phẩm bán ra — nên rà soát giá bán, bao bì hoặc kênh đặt mua trực tiếp trên trang /verify.`,
    }));

  return {
    generated_at: new Date(now).toISOString(),
    window_weeks: weeks.length,
    k_anonymity_min: minProducers,
    suppressed_count: suppressed,
    items: ranked,
    channels,
    qr_conversion_gaps: qrConversionGaps,
    methodology: {
      name: "Time-Decayed Trend Score + Modified Z-Score (MAD)",
      half_life_weeks: 4,
      weights: { sales_velocity: 0.35, deseasonalized_growth: 0.3, qr_interest: 0.25, margin: 0.1 },
    },
  };
}

module.exports = {
  weekStartIso,
  median,
  mad,
  analyzeMarketTrends,
};
