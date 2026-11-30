import type { Coin, GlobalExchange } from "./listings";
import type { CoinMetric } from "./metrics";

export const GLOBALS: { key: GlobalExchange; label: string }[] = [
  { key: "binance", label: "바이낸스" },
  { key: "bybit", label: "바이비트" },
  { key: "okx", label: "OKX" },
];

export type Row = Coin & {
  /** 3개 거래소 OI 합계 (USD) */
  oi: number;
  /** OI가 가장 큰 거래소와 그 비중 (0~1) */
  oiTop: { exchange: GlobalExchange; share: number } | null;
  perpVol: number;
  spotVol: number;
  /** 8시간 기준으로 환산한 펀딩비 중 절댓값이 가장 큰 것 */
  funding: {
    exchange: GlobalExchange;
    rate8h: number;
    /** 가장 짧은 펀딩 주기 (시간) */
    minHours: number | null;
    /** 거래소별 원본 값 설명 */
    detail: string;
  } | null;
};

export function toRow(coin: Coin, metric: CoinMetric = {}): Row {
  let oi = 0;
  let perpVol = 0;
  let spotVol = 0;
  let oiTop: Row["oiTop"] = null;
  let funding: Row["funding"] = null;
  let minHours: number | null = null;
  const detail: string[] = [];

  for (const { key, label } of GLOBALS) {
    const m = metric[key];
    if (!m) continue;
    oi += m.oi;
    perpVol += m.perpVol;
    spotVol += m.spotVol;
    if (m.oi > 0 && (!oiTop || m.oi > oiTop.share)) {
      oiTop = { exchange: key, share: m.oi }; // 일단 금액으로 두고 아래에서 비중으로 바꾼다
    }
    if (m.funding !== null) {
      const hours = m.fundingHours ?? 8;
      const rate8h = (m.funding * 8) / hours;
      detail.push(`${label} ${(m.funding * 100).toFixed(4)}% / ${hours}시간`);
      if (minHours === null || hours < minHours) minHours = hours;
      if (!funding || Math.abs(rate8h) > Math.abs(funding.rate8h)) {
        funding = { exchange: key, rate8h, minHours: null, detail: "" };
      }
    }
  }
  if (oiTop) oiTop.share = oiTop.share / oi;
  if (funding) {
    funding.minHours = minHours;
    funding.detail = detail.join("\n");
  }
  return { ...coin, oi, oiTop, perpVol, spotVol, funding };
}
